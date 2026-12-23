import { randomUUID,timingSafeEqual } from 'node:crypto';
import { readdir,readFile,rm } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from './database.ts';
import { transaction } from './database.ts';
import type { AppConfig } from './config.ts';
import { createAccess,checkOrigin,setSessionCookie,cookieOptions,userView } from './access.ts';
import { secret,digest,hashPassword,verifyPassword,otpDigest,AppError,invalidLink,sessionEnded } from './security.ts';
import { recordAudit } from './audit.ts';
import { createDistributorServices,lockDistributor,revokeInvitations,issueCode } from './distributors.ts';
import {formForVersion,prefillForm,ROLES,ROLE_PERMISSIONS} from '../shared/form.ts';
import { createIntegrations,scopedPath,IntegrationError } from './integrations.ts';
import {exportRows,withFormAnswers,ACTIVE_COLUMNS,HISTORY_COLUMNS} from './reports.ts';
import { createHash } from 'node:crypto';
import { numberingStatus,initializeNumbering,MAX_DISTRIBUTOR_NUMBER } from './numbering.ts';
import { usernameSchema } from './usernames.ts';
import { PASSWORD_MIN_LENGTH,PASSWORD_MAX_LENGTH,VERIFIED_SESSION_HOURS } from '../shared/access.ts';
import { createLoginThrottle } from './login-throttle.ts';

const idSchema=z.string().uuid();
const idOf=(params:unknown)=>idSchema.parse((params as {id?:unknown}).id);
const PASSWORD=z.string().min(PASSWORD_MIN_LENGTH,`Use at least ${PASSWORD_MIN_LENGTH} characters`).max(PASSWORD_MAX_LENGTH);
const distributorSelect=`SELECT d.*,s.id submission_id,s.version,s.reference,s.submitted_at,s.port_of_discharge,p.status pdf_status,
  CASE WHEN s.id IS NULL THEN 'missing' WHEN st.review_interval_days IS NULL THEN 'not_configured'
    WHEN s.submitted_at+(st.review_interval_days*interval '1 day')<now() THEN 'due' ELSE 'current' END review_status
  FROM distributors d CROSS JOIN app_settings st
  LEFT JOIN LATERAL(SELECT id,version,reference,submitted_at,port_of_discharge FROM csi_submissions WHERE distributor_id=d.id ORDER BY version DESC LIMIT 1)s ON true
  LEFT JOIN generated_documents p ON p.submission_id=s.id`;

export async function registerRoutes(app:FastifyInstance,database:Database,config:AppConfig):Promise<void> {
  const p=`${config.basePath}/api`;
  const access=createAccess(database,config),services=createDistributorServices(database,config),integrations=createIntegrations(config);
  const dummyHash=await hashPassword(secret());
  const loginThrottle=createLoginThrottle();
  app.get(`${p}/health`,async()=>{await database.query('SELECT 1');return{status:'ok'};});
  app.post(`${p}/auth/login`,{config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    checkOrigin(request,config);
    const body=z.object({username:usernameSchema,password:z.string().min(1).max(128)}).strict().parse(request.body);
    if(loginThrottle.blocked(body.username,request.ip))throw new AppError(429,'RATE_LIMITED','Too many sign-in attempts. Please wait before trying again.');
    const cancelAttempt=loginThrottle.attempt(body.username,request.ip);
    let row,valid:boolean;
    try{
      row=(await database.query('SELECT * FROM staff_users WHERE username=$1',[body.username])).rows[0];
      valid=await verifyPassword(body.password,row?.password_hash??dummyHash);
    }catch(error){cancelAttempt();throw error;}
    if(!valid || !row?.active) {request.log.warn({event:'staff.sign_in_rejected'},'Staff sign-in rejected');throw new AppError(401,'INVALID_CREDENTIALS','The username or password is incorrect.');}
    cancelAttempt();loginThrottle.succeeded(body.username,request.ip);
    const token=secret(),csrf=secret();
    await transaction(database,async client=>{
      await client.query(`INSERT INTO staff_sessions(id,user_id,secret_hash,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '8 hours')`,[randomUUID(),row.id,digest(token),csrf]);
      await client.query('UPDATE staff_users SET last_login_at=now() WHERE id=$1',[row.id]);
      await recordAudit(client,{actorKind:'staff',actorId:row.id,action:'staff.signed_in',entityType:'staff_user',entityId:row.id});
    });
    setSessionCookie(reply,config,'csi_staff',token,8*3600);
    return{user:userView(row),csrf,development:!config.production,localEmail:config.emailDriver==='local',emailAvailable:config.emailDriver!=='disabled'};
  });
  app.get(`${p}/auth/me`,async request=>{
    const session=await access.staff(request);
    return{...session,development:!config.production,localEmail:config.emailDriver==='local',emailAvailable:config.emailDriver!=='disabled'};
  });
  app.post(`${p}/auth/logout`,async(request,reply)=>{
    const session=await access.staff(request);
    await database.query('DELETE FROM staff_sessions WHERE id=$1',[session.sessionId]);
    reply.clearCookie('csi_staff',cookieOptions(config));return{ok:true};
  });
  app.post(`${p}/auth/password`,{config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async request=>{
    const {user,sessionId}=await access.staff(request);
    const body=z.object({currentPassword:z.string().max(128),newPassword:PASSWORD}).strict().parse(request.body);
    const row=(await database.query('SELECT password_hash FROM staff_users WHERE id=$1',[user.id])).rows[0];
    if(!await verifyPassword(body.currentPassword,row.password_hash))throw new AppError(400,'PASSWORD_INCORRECT','Current password is incorrect.');
    const hash=await hashPassword(body.newPassword);
    await transaction(database,async client=>{
      await client.query('UPDATE staff_users SET password_hash=$2 WHERE id=$1',[user.id,hash]);
      await client.query('DELETE FROM staff_sessions WHERE user_id=$1 AND id<>$2',[user.id,sessionId]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'staff.password_changed',entityType:'staff_user',entityId:user.id});
    });return{ok:true};
  });
  app.get(`${p}/dashboard`,async request=>{
    await access.staff(request);
    const [countsResult,jobsResult,recentResult]=await Promise.all([
      database.query(`SELECT
        count(*)::int total,
        count(*) FILTER(WHERE status='active')::int active,
        count(*) FILTER(WHERE status='active' AND submission_id IS NULL)::int missing,
        count(*) FILTER(WHERE status='active' AND review_status='due')::int due,
        count(*) FILTER(WHERE submission_id IS NOT NULL)::int with_csi
        FROM(${distributorSelect})r WHERE deleted_at IS NULL`),
      database.query(`SELECT count(*) FILTER(WHERE status IN ('queued','processing'))::int pending,count(*) FILTER(WHERE status IN ('failed','uncertain'))::int failed FROM outbox_jobs`),
      database.query(`SELECT s.id,s.reference,s.version,s.submitted_at,s.company_name,s.country,p.status pdf_status FROM csi_submissions s JOIN distributors d ON d.id=s.distributor_id LEFT JOIN generated_documents p ON p.submission_id=s.id WHERE d.deleted_at IS NULL ORDER BY s.submitted_at DESC LIMIT 6`),
    ]);
    const counts=countsResult.rows[0];
    return{total:counts.total,active:counts.active,missing:counts.missing,due:counts.due,withCsi:counts.with_csi,jobs:jobsResult.rows[0],recent:recentResult.rows};
  });
  async function distributorList(query:Record<string,unknown>,all=false,activeReport=false) {
    const q=z.object({q:z.string().max(180).default(''),status:z.enum(['all','active','inactive','deleted']).default('all'),country:z.string().max(100).default(''),review:z.enum(['all','due','current','missing','not_configured']).default('all'),csi:z.enum(['all','present','missing']).default('all'),page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(query);
    const escapedSearch=q.q.trim().replace(/[\\%_]/g,'\\$&');
    const args:unknown[]=[`%${escapedSearch}%`,activeReport?'active':q.status,q.country.trim(),q.review,q.csi];
    const where=`WHERE (name ILIKE $1 ESCAPE '\\' OR id::text ILIKE $1 ESCAPE '\\' OR COALESCE(external_code,'') ILIKE $1 ESCAPE '\\')
      AND CASE WHEN $2='deleted' THEN deleted_at IS NOT NULL ELSE deleted_at IS NULL AND ($2='all' OR status=$2) END
      AND ($3='' OR lower(country)=lower($3)) AND ($4='all' OR review_status=$4)
      AND ($5='all' OR ($5='present' AND submission_id IS NOT NULL) OR ($5='missing' AND submission_id IS NULL))`;
    const rows=(await database.query(`SELECT r.*,count(*) OVER()::int total_count FROM(${distributorSelect})r ${where} ORDER BY lower(name)${all?'':' LIMIT 20 OFFSET $6'}`,all?args:[...args,(q.page-1)*20])).rows;
    return{rows,total:rows[0]?.total_count??0,page:q.page,pageSize:20};
  }
  app.get(`${p}/distributors`,async request=>{await access.staff(request);return distributorList(request.query as Record<string,unknown>);});
  app.post(`${p}/distributors`,async request=>{const{user}=await access.staff(request,'manage');return services.save(request.body,user);});
  app.put(`${p}/distributors/:id`,async request=>{const{user}=await access.staff(request,'manage');return services.save(request.body,user,idOf(request.params));});
  app.get(`${p}/distributors/:id`,async request=>{
    await access.staff(request);const id=idOf(request.params);
    const distributor=(await database.query(`SELECT * FROM(${distributorSelect})r WHERE id=$1`,[id])).rows[0];
    if(!distributor)throw new AppError(404,'DISTRIBUTOR_NOT_FOUND','Distributor not found.');
    const [history,invitations,reasons]=await Promise.all([
      database.query(`SELECT s.*,p.status pdf_status,p.smb_status,p.error_code FROM csi_submissions s LEFT JOIN generated_documents p ON p.submission_id=s.id WHERE s.distributor_id=$1 ORDER BY s.version DESC`,[id]),
      database.query(`SELECT id,CASE WHEN state='active' AND expires_at<=now() THEN 'expired' ELSE state END state,email,expires_at,created_at,delivery_method FROM invitations WHERE distributor_id=$1 ORDER BY created_at DESC LIMIT 10`,[id]),
      database.query(`SELECT r.reason,r.created_at,u.display_name actor FROM distributor_change_reasons r JOIN staff_users u ON u.id=r.actor_id WHERE distributor_id=$1 ORDER BY r.created_at DESC LIMIT 10`,[id]),
    ]);
    return{distributor,history:history.rows,invitations:invitations.rows,reasons:reasons.rows};
  });
  app.post(`${p}/distributors/:id/invitations`,async request=>{const{user}=await access.staff(request,'manage');return services.invite(idOf(request.params),request.body,user);});
  app.post(`${p}/invitations/:id/revoke`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);
    await transaction(database,async client=>{
      const inv=(await client.query('SELECT distributor_id FROM invitations WHERE id=$1',[id])).rows[0];if(!inv)throw new AppError(404,'INVITATION_NOT_FOUND','Invitation not found.');
      await lockDistributor(client,inv.distributor_id);
      const updated=await client.query(`UPDATE invitations SET state='revoked',otp_hash=NULL WHERE id=$1 AND state='active'`,[id]);
      if(!updated.rowCount)throw new AppError(409,'INVITATION_NOT_ACTIVE','Only an active invitation can be revoked.');
      await client.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE source_id=$1 AND kind='email' AND status='queued'`,[id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'invitation.revoked',entityType:'invitation',entityId:id,context:{newStatus:'revoked'}});
    });return{ok:true};
  });
  app.post(`${p}/distributors/:id/archive`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);
    const body=z.object({reason:z.string().trim().min(3).max(500)}).strict().parse(request.body);
    await transaction(database,async client=>{
      await lockDistributor(client,id);await revokeInvitations(client,id);
      await client.query(`UPDATE distributors SET deleted_at=now(),status='inactive',updated_at=now() WHERE id=$1`,[id]);
      await client.query('INSERT INTO distributor_change_reasons(id,distributor_id,actor_id,reason) VALUES($1,$2,$3,$4)',[randomUUID(),id,user.id,body.reason]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'distributor.archived',entityType:'distributor',entityId:id,context:{newStatus:'deleted',reasonCode:'STAFF_PROVIDED_REASON'}});
    });return{ok:true};
  });
  app.post(`${p}/distributors/:id/restore`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);
    await transaction(database,async client=>{
      const row=await lockDistributor(client,id,true);if(!row.deleted_at)throw new AppError(409,'NOT_ARCHIVED','This distributor is not archived.');
      if((await client.query(`SELECT 1 FROM deletion_requests WHERE target_id=$1 AND status IN ('approved','failed')`,[id])).rowCount)throw new AppError(409,'DELETION_APPROVED','Cancel the approved deletion before restoring this distributor. A deletion that has started must be completed.');
      await client.query(`UPDATE distributors SET deleted_at=NULL,status='inactive',updated_at=now() WHERE id=$1`,[id]);
      await client.query(`UPDATE deletion_requests SET status='rejected' WHERE target_id=$1 AND status='pending'`,[id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'distributor.restored',entityType:'distributor',entityId:id,context:{newStatus:'inactive'}});
    });return{ok:true};
  });
  app.get(`${p}/reports/active`,async request=>{await access.staff(request);return distributorList(request.query as Record<string,unknown>,false,true);});
  app.get(`${p}/reports/active/export`,async(request,reply)=>{
    await access.staff(request);const query=request.query as Record<string,unknown>;const format=z.enum(['csv','xlsx']).parse(query.format??'csv');
    const result=await distributorList(query,true,true);
    const snapshots=(await database.query('SELECT id,answers,form_snapshot FROM csi_submissions WHERE id=ANY($1::uuid[])',[result.rows.map(row=>row.submission_id).filter(Boolean)])).rows;
    const byId=new Map(snapshots.map(row=>[row.id,row]));
    const rows=result.rows.map(row=>({...row,...(byId.get(row.submission_id)??{}),id:row.id,submitted_at:row.submitted_at?new Date(row.submitted_at).toISOString():''}));
    const exported=withFormAnswers(ACTIVE_COLUMNS,rows);
    return reply.type(format==='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition',`attachment; filename="active-distributors.${format}"`).send(await exportRows(format,exported.columns,exported.rows));
  });
  app.get(`${p}/distributors/:id/history/export`,async(request,reply)=>{
    await access.staff(request);const id=idOf(request.params);const format=z.enum(['csv','xlsx']).parse((request.query as {format?:string}).format??'csv');
    const rows=(await database.query(`SELECT s.reference,s.version,s.submitted_at,s.pic_name,s.pic_email,s.form_snapshot,s.answers,p.status pdf_status FROM csi_submissions s LEFT JOIN generated_documents p ON p.submission_id=s.id WHERE s.distributor_id=$1 ORDER BY s.version`,[id])).rows.map(row=>({...row,submitted_at:new Date(row.submitted_at).toISOString()}));
    const exported=withFormAnswers(HISTORY_COLUMNS,rows);
    return reply.type(format==='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition',`attachment; filename="distributor-history.${format}"`).send(await exportRows(format,exported.columns,exported.rows));
  });
  app.get(`${p}/submissions/:id/pdf`,async(request,reply)=>{
    await access.staff(request);const id=idOf(request.params);
    const document=(await database.query('SELECT p.*,s.reference FROM generated_documents p JOIN csi_submissions s ON s.id=p.submission_id WHERE p.submission_id=$1',[id])).rows[0];
    if(!document || document.status!=='stored')throw new AppError(409,'PDF_NOT_READY','The PDF is still processing or needs support attention.');
    let bytes:Buffer;
    try{bytes=await integrations.readPdf(document);}catch{throw new AppError(503,'PDF_UNAVAILABLE','The stored PDF is unavailable. Please contact support.');}
    const safeFilename=String(document.reference??'csi-document').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,80)||'csi-document';
    return reply.type('application/pdf').header('Content-Disposition',`attachment; filename="${safeFilename}.pdf"`).send(bytes);
  });
  app.get(`${p}/settings/distributor-numbering`,async request=>{await access.staff(request);return numberingStatus(database);});
  app.post(`${p}/settings/distributor-numbering`,async request=>{
    const{user}=await access.staff(request,'settings');
    const body=z.object({lastNumber:z.number().int().min(0).max(MAX_DISTRIBUTOR_NUMBER-1)}).strict().parse(request.body);
    await transaction(database,client=>initializeNumbering(client,body.lastNumber,user));return numberingStatus(database);
  });
  app.get(`${p}/settings`,async request=>{await access.staff(request);return{...(await database.query('SELECT review_interval_days,approver_roles FROM app_settings')).rows[0],approvalStages:2};});
  app.put(`${p}/settings`,async request=>{
    const{user}=await access.staff(request,'settings');
    const body=z.object({reviewIntervalDays:z.number().int().min(1).max(3650).nullable(),approverRoles:z.array(z.enum(['admin','approver'])).min(1).max(2)}).strict().parse(request.body);
    await transaction(database,async client=>{
      await client.query('UPDATE app_settings SET review_interval_days=$1,approver_roles=$2',[body.reviewIntervalDays,[...new Set(body.approverRoles)]]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'settings.updated',entityType:'settings',entityId:'00000000-0000-4000-8000-000000000001'});
    });return{ok:true};
  });
  app.get(`${p}/users`,async request=>{await access.staff(request,'users');return{users:(await database.query('SELECT id,username,email,display_name,role,active,created_at,last_login_at FROM staff_users ORDER BY created_at')).rows};});
  app.post(`${p}/users`,{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async request=>{
    const{user}=await access.staff(request,'users');
    const body=z.object({username:usernameSchema,email:z.email().max(254).transform(value=>value.toLowerCase()),displayName:z.string().trim().min(2).max(150),password:PASSWORD,role:z.enum(ROLES)}).strict().parse(request.body);
    const hash=await hashPassword(body.password),id=randomUUID();
    await transaction(database,async client=>{
      await client.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[id,body.username,body.email,body.displayName,hash,body.role]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'staff.created',entityType:'staff_user',entityId:id});
    });return{id};
  });
  app.put(`${p}/users/:id`,async request=>{
    const{user}=await access.staff(request,'users');const id=idOf(request.params);
    const body=z.object({active:z.boolean(),role:z.enum(ROLES),username:usernameSchema.optional()}).strict().parse(request.body);
    if(id===user.id && (!body.active || body.role!=='admin'))throw new AppError(409,'SELF_ACCESS_CHANGE','You cannot remove your own administrator access.');
    await transaction(database,async client=>{
      // Serialize administrator changes to preserve at least one active administrator.
      const admins=(await client.query(`SELECT id FROM staff_users WHERE role='admin' AND active FOR UPDATE`)).rows;
      if(admins.some(row=>row.id===id) && admins.length===1 && (!body.active||body.role!=='admin'))throw new AppError(409,'LAST_ADMIN','At least one active administrator is required.');
      const result=await client.query('UPDATE staff_users SET active=$2,role=$3,username=COALESCE($4,username) WHERE id=$1',[id,body.active,body.role,body.username??null]);
      if(!result.rowCount)throw new AppError(404,'USER_NOT_FOUND','Staff user not found.');
      await client.query('DELETE FROM staff_sessions WHERE user_id=$1',[id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'staff.access_updated',entityType:'staff_user',entityId:id,context:{newStatus:body.active?'active':'inactive'}});
    });return{ok:true};
  });
  app.get(`${p}/jobs`,async request=>{
    await access.staff(request);const {status}=z.object({status:z.enum(['all','attention']).default('all')}).parse(request.query);
    return{jobs:(await database.query(`SELECT j.id,j.kind,j.source_id,j.status,j.attempts,j.next_attempt_at,j.created_at,j.error_code,d.name distributor_name FROM outbox_jobs j LEFT JOIN distributors d ON d.id=j.distributor_id WHERE ($1='all' OR j.status IN ('failed','uncertain')) ORDER BY j.created_at DESC LIMIT 100`,[status])).rows};
  });
  app.post(`${p}/jobs/:id/retry`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);
    await transaction(database,async client=>{
      const row=(await client.query('SELECT * FROM outbox_jobs WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!row||row.status!=='failed')throw new AppError(409,'RETRY_UNAVAILABLE','Only a failed job with a known outcome can be retried. Uncertain uploads require reconciliation.');
      await client.query(`UPDATE outbox_jobs SET status='queued',attempts=0,error_code=NULL,next_attempt_at=now() WHERE id=$1`,[id]);
      if(row.kind==='pdf')await client.query(`UPDATE generated_documents SET status='queued',error_code=NULL WHERE submission_id=$1`,[row.source_id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'job.retried',entityType:'job',entityId:id,context:{reasonCode:'MANUAL_RETRY'}});
    });return{ok:true};
  });
  // Staff close an uncertain job only after checking its real outcome with the recipient or provider.
  app.post(`${p}/jobs/:id/resolve`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);
    const {outcome}=z.object({outcome:z.enum(['delivered','not_delivered','not_stored'])}).strict().parse(request.body);
    await transaction(database,async client=>{
      const row=(await client.query('SELECT * FROM outbox_jobs WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!row||row.status!=='uncertain'||(row.kind==='pdf')!==(outcome==='not_stored'))throw new AppError(409,'RESOLUTION_UNAVAILABLE','This job cannot be resolved this way. Refresh the list and try again.');
      if(row.kind==='pdf'){
        if(!ROLE_PERMISSIONS[user.role].includes('settings'))throw new AppError(403,'PERMISSION_DENIED','Only an administrator can upload an uncertain PDF again.');
        await client.query(`UPDATE outbox_jobs SET status='queued',attempts=0,error_code=NULL,next_attempt_at=now() WHERE id=$1`,[id]);
        await client.query(`UPDATE generated_documents SET status='queued',error_code=NULL,updated_at=now() WHERE submission_id=$1`,[row.source_id]);
      }else await client.query(`UPDATE outbox_jobs SET status=$2,completed_at=CASE WHEN $2='completed' THEN now() END,error_code=NULL,encrypted_payload=NULL WHERE id=$1`,[id,outcome==='delivered'?'completed':'cancelled']);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'job.resolved',entityType:'job',entityId:id,context:{reasonCode:`STAFF_CONFIRMED_${outcome.toUpperCase()}`}});
    });return{ok:true};
  });
  app.post(`${p}/jobs/:id/reconcile`,async request=>{
    const{user}=await access.staff(request,'settings');const id=idOf(request.params);const body=z.object({fileId:z.string().uuid()}).strict().parse(request.body);
    const row=(await database.query(`SELECT j.*,p.sha256 FROM outbox_jobs j JOIN generated_documents p ON p.submission_id=j.source_id WHERE j.id=$1 AND j.kind='pdf' AND j.status='uncertain'`,[id])).rows[0];
    if(!row||config.storageDriver!=='iod')throw new AppError(409,'RECONCILIATION_UNAVAILABLE','This job cannot be reconciled with a remote file.');
    const bytes=await integrations.readPdf({storage_driver:'iod',file_path:null,file_id:body.fileId});
    if(createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw new AppError(409,'FILE_MISMATCH','This file does not match the submitted document.');
    await transaction(database,async client=>{
      const current=(await client.query('SELECT status FROM outbox_jobs WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(current?.status!=='uncertain')throw new AppError(409,'RECONCILIATION_UNAVAILABLE','This job cannot be reconciled with a remote file.');
      await client.query(`UPDATE generated_documents SET status='stored',storage_driver='iod',file_id=$2,error_code=NULL,smb_status='unknown',updated_at=now() WHERE submission_id=$1`,[row.source_id,body.fileId]);
      await client.query(`UPDATE outbox_jobs SET status='completed',completed_at=now(),error_code=NULL WHERE id=$1`,[id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'pdf.reconciled',entityType:'submission',entityId:row.source_id});
    });return{ok:true};
  });
  app.get(`${p}/audit`,async request=>{await access.staff(request,'settings');return{events:(await database.query(`SELECT a.*,u.display_name actor_name FROM audit_events a LEFT JOIN staff_users u ON u.id=a.actor_id ORDER BY a.occurred_at DESC LIMIT 100`)).rows};});
  app.get(`${p}/deletions`,async request=>{await access.staff(request);return{requests:(await database.query(`SELECT r.*,d.name distributor_name,u.display_name requester_name,a.display_name approver_name FROM deletion_requests r LEFT JOIN distributors d ON d.id=r.target_id JOIN staff_users u ON u.id=r.requester_id LEFT JOIN staff_users a ON a.id=r.approver_id ORDER BY requested_at DESC LIMIT 100`)).rows};});
  app.post(`${p}/distributors/:id/deletion-request`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);const body=z.object({reason:z.string().trim().min(5).max(500)}).strict().parse(request.body);
    const requestId=randomUUID();
    await transaction(database,async client=>{
      const row=await lockDistributor(client,id,true);if(!row.deleted_at)throw new AppError(409,'ARCHIVE_FIRST','Archive this distributor before requesting permanent deletion.');
      await client.query('INSERT INTO deletion_requests(id,target_id,requester_id,reason) VALUES($1,$2,$3,$4)',[requestId,id,user.id,body.reason]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'deletion.requested',entityType:'distributor',entityId:id,context:{newStatus:'pending'}});
    });return{id:requestId};
  });
  app.post(`${p}/deletions/:id/decision`,async request=>{
    const{user}=await access.staff(request,'approve');const id=idOf(request.params);const body=z.object({decision:z.enum(['approved','rejected'])}).strict().parse(request.body);
    await transaction(database,async client=>{
      const settings=(await client.query('SELECT approver_roles FROM app_settings')).rows[0];
      if(!settings.approver_roles.includes(user.role))throw new AppError(403,'APPROVER_INELIGIBLE','Your role is not an eligible approver.');
      const row=(await client.query('SELECT * FROM deletion_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!row||row.status!=='pending')throw new AppError(409,'REQUEST_NOT_PENDING','The request is no longer pending.');
      if(row.requester_id===user.id)throw new AppError(403,'SELF_APPROVAL_FORBIDDEN','Another authorized user must review your request.');
      await client.query('UPDATE deletion_requests SET status=$2,approver_id=$3,approved_at=now() WHERE id=$1',[id,body.decision,user.id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:`deletion.${body.decision}`,entityType:'distributor',entityId:row.target_id,context:{newStatus:body.decision}});
    });return{ok:true};
  });
  app.post(`${p}/deletions/:id/cancel`,async request=>{
    const{user}=await access.staff(request);const id=idOf(request.params);
    if(!ROLE_PERMISSIONS[user.role].some(permission=>permission==='manage'||permission==='approve'))throw new AppError(403,'PERMISSION_DENIED','Your role does not allow this action.');
    await transaction(database,async client=>{
      const row=(await client.query('SELECT * FROM deletion_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!row||row.status!=='approved')throw new AppError(409,'CANCELLATION_UNAVAILABLE','Only an approved deletion that has not started can be cancelled.');
      await client.query(`UPDATE deletion_requests SET status='rejected' WHERE id=$1`,[id]);
      await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'deletion.cancelled',entityType:'distributor',entityId:row.target_id,context:{previousStatus:'approved',newStatus:'rejected'}});
    });return{ok:true};
  });
  const executingDeletions=new Set<string>();
  app.post(`${p}/deletions/:id/execute`,async request=>{
    const{user}=await access.staff(request,'manage');const id=idOf(request.params);z.object({confirmed:z.literal(true)}).strict().parse(request.body);
    if(executingDeletions.has(id))throw new AppError(409,'DELETION_IN_PROGRESS','Permanent deletion is already running for this request.');
    executingDeletions.add(id);let started=false;
    try {
      const plan=await transaction(database,async client=>{
        const deletion=(await client.query('SELECT * FROM deletion_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
        if(!deletion||!['approved','failed'].includes(deletion.status)||!deletion.approver_id||deletion.approver_id===deletion.requester_id)throw new AppError(409,'APPROVAL_REQUIRED','A separate approval is required before permanent deletion.');
        const distributor=await lockDistributor(client,deletion.target_id,true);if(!distributor.deleted_at)throw new AppError(409,'ARCHIVE_FIRST','The distributor must remain archived.');
        const jobs=(await client.query(`SELECT id,kind,status FROM outbox_jobs WHERE distributor_id=$1 FOR UPDATE`,[distributor.id])).rows;
        if(jobs.some(job=>job.status==='processing'||(job.kind==='pdf'&&job.status==='uncertain')))throw new AppError(409,'PROCESSING_UNRESOLVED','Resolve processing or uncertain PDF work before permanent deletion.');
        await client.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE distributor_id=$1 AND status='queued'`,[distributor.id]);
        const files=(await client.query(`SELECT p.* FROM generated_documents p JOIN csi_submissions s ON s.id=p.submission_id WHERE s.distributor_id=$1`,[distributor.id])).rows;
        // Recorded before any file is removed: from here the deletion can only be completed, not cancelled.
        await client.query(`UPDATE deletion_requests SET status='failed',error_code='DELETE_INCOMPLETE' WHERE id=$1`,[id]);
        return{distributorId:distributor.id as string,storageFolder:distributor.storage_folder as string,files,emailJobIds:jobs.filter(job=>job.kind==='email').map(job=>job.id as string)};
      });
      started=true;
      for(const file of plan.files){
        if(file.file_id)await integrations.deletePdf(file);
        else if(config.storageDriver==='local'||config.storageDriver==='filesystem')await integrations.deletePdf({storage_driver:config.storageDriver,file_id:file.submission_id,file_path:`csi/${plan.storageFolder}/${file.submission_id}.pdf`});
      }
      if(config.emailDriver==='local')for(const jobId of plan.emailJobIds)await rm(scopedPath(config.emailDirectory,`${jobId}.json`),{force:true});
      await transaction(database,async client=>{
        const deletion=(await client.query('SELECT * FROM deletion_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
        if(!deletion||!['approved','failed'].includes(deletion.status))throw new AppError(409,'APPROVAL_REQUIRED','A separate approval is required before permanent deletion.');
        const distributor=await lockDistributor(client,plan.distributorId,true);if(!distributor.deleted_at)throw new AppError(409,'ARCHIVE_FIRST','The distributor must remain archived.');
        const jobs=(await client.query(`SELECT kind,status FROM outbox_jobs WHERE distributor_id=$1 FOR UPDATE`,[distributor.id])).rows;
        if(jobs.some(job=>job.status==='processing'||(job.kind==='pdf'&&job.status==='uncertain')))throw new AppError(409,'PROCESSING_UNRESOLVED','Resolve processing or uncertain PDF work before permanent deletion.');
        await client.query('DELETE FROM distributors WHERE id=$1',[distributor.id]);
        await client.query(`UPDATE deletion_requests SET status='completed',completed_at=now(),error_code=NULL WHERE id=$1`,[id]);
        await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'deletion.completed',entityType:'distributor',entityId:distributor.id,context:{newStatus:'deleted'}});
      });
    }catch(error){
      if(started&&!(error instanceof AppError))await database.query(`UPDATE deletion_requests SET status='failed',error_code='DELETE_FAILED' WHERE id=$1 AND status IN ('approved','failed')`,[id]);
      throw error;
    }finally{executingDeletions.delete(id);}
    return{ok:true};
  });
  if(!config.production && config.emailDriver==='local')app.get(`${p}/development/mail`,async request=>{
    await access.staff(request,'manage');let files:string[]=[];try{files=(await readdir(config.emailDirectory)).filter(file=>/^[a-f0-9-]{36}\.json$/.test(file));}catch{}
    const messages=await Promise.all(files.map(async file=>JSON.parse(await readFile(scopedPath(config.emailDirectory,file),'utf8')) as Record<string,unknown>));
    return{messages:messages.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,100)};
  });

  // Public endpoints deliberately use a separate cookie and never expose staff resources.
  app.post(`${p}/public/open`,{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async(request,reply)=>{
    checkOrigin(request,config);const body=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict().parse(request.body);
    const session=await services.open(body.token,request.cookies.csi_public);setSessionCookie(reply,config,'csi_public',session.token,session.seconds);
    return{csrf:session.csrf};
  });
  app.get(`${p}/public/session`,async request=>{
    const session=await access.publicSession(request);
    if(session.state==='used') {
      if(!session.verified_at)throw invalidLink();
      const row=(await database.query('SELECT reference,version FROM csi_submissions WHERE invitation_id=$1',[session.invitation_id])).rows[0];
      return{stage:'complete',receipt:row,csrf:session.csrf_token};
    }
    if(session.state!=='active')throw invalidLink();
    const [name,domain]=String(session.email).split('@');const maskedEmail=`${name!.slice(0,1)}***@${domain}`;
    if(!session.verified_at)return{stage:'verification',maskedEmail,csrf:session.csrf_token};
    const distributor=(await database.query('SELECT * FROM distributors WHERE id=$1',[session.distributor_id])).rows[0];
    const previous=(await database.query('SELECT answers FROM csi_submissions WHERE distributor_id=$1 ORDER BY version DESC LIMIT 1',[session.distributor_id])).rows[0];
    const form=formForVersion(session.form_version);
    if(!form)throw new AppError(409,'FORM_VERSION_UNAVAILABLE','Please ask Logistics for a new invitation.');
    const answers=prefillForm(session.form_version,distributor,previous?.answers,session.email);
    return{stage:'form',form:form.snapshot,answers,csrf:session.csrf_token,expiresAt:session.invitation_expires};
  });
  app.post(`${p}/public/code/resend`,{config:{rateLimit:{max:3,timeWindow:'10 minutes'}}},async request=>{
    const session=await access.publicSession(request);
    await transaction(database,async client=>{
      await lockDistributor(client,session.distributor_id);
      const invitation=(await client.query('SELECT * FROM invitations WHERE id=$1 FOR UPDATE',[session.invitation_id])).rows[0];
      if(invitation.state!=='active'||new Date(invitation.expires_at)<=new Date())throw invalidLink();
      await issueCode(client,config,invitation);
    });return{ok:true};
  });
  app.post(`${p}/public/code/verify`,{config:{rateLimit:{max:12,timeWindow:'10 minutes'}}},async(request,reply)=>{
    const session=await access.publicSession(request);const body=z.object({code:z.string().regex(/^\d{6}$/)}).strict().parse(request.body);
    const seconds=await transaction(database,async client=>{
      await lockDistributor(client,session.distributor_id);
      const invitation=(await client.query('SELECT * FROM invitations WHERE id=$1 FOR UPDATE',[session.invitation_id])).rows[0];
      if(invitation.state!=='active'||new Date(invitation.expires_at)<=new Date())throw invalidLink();
      if(!invitation.otp_hash||new Date(invitation.otp_expires_at)<=new Date()||invitation.otp_attempts>=5)return 0;
      const candidate=otpDigest(invitation.id,body.code,config.encryptionKey);
      const matches=timingSafeEqual(Buffer.from(candidate,'hex'),Buffer.from(invitation.otp_hash,'hex'));
      await client.query('UPDATE invitations SET otp_attempts=otp_attempts+1 WHERE id=$1',[invitation.id]);
      let remaining=0;
      if(matches){
        // The form is long: give a verified customer time to finish it, within the invitation's own expiry.
        const verified=(await client.query(`UPDATE public_sessions SET verified_at=now(),expires_at=LEAST(now()+$2*interval '1 hour',$3) WHERE id=$1
          RETURNING GREATEST(1,floor(extract(epoch FROM expires_at-now())))::int seconds`,[session.id,VERIFIED_SESSION_HOURS,invitation.expires_at])).rows[0];
        if(!verified)throw sessionEnded();
        remaining=verified.seconds;
        await client.query('UPDATE invitations SET otp_hash=NULL WHERE id=$1',[invitation.id]);
      }
      await recordAudit(client,{actorKind:'public',action:matches?'mailbox.verified':'mailbox.verification_rejected',entityType:'invitation',entityId:invitation.id,context:{outcome:matches?'succeeded':'rejected'}});
      return remaining;
    });
    if(!seconds)throw new AppError(400,'INVALID_CODE','The code is incorrect, expired, or has reached its attempt limit. Request a new code.');
    setSessionCookie(reply,config,'csi_public',request.cookies.csi_public!,seconds);
    return{ok:true};
  });
  app.post(`${p}/public/submit`,{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async request=>{
    const session=await access.publicSession(request,database,true);const receipt=await services.submit(session,request.body);
    request.log.info({event:'csi.accepted',reference:receipt.reference,submissionVersion:receipt.version},'CSI submission accepted');return receipt;
  });
}
