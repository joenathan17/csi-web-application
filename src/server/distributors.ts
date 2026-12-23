import { randomUUID,randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { Database } from './database.ts';
import { transaction } from './database.ts';
import type { AppConfig } from './config.ts';
import { recordAudit } from './audit.ts';
import { queueEmail } from './jobs.ts';
import { allocateDistributorCode } from './numbering.ts';
import { AppError,secret,digest,otpDigest,invalidLink,sessionEnded } from './security.ts';
import {ROLE_PERMISSIONS,formForVersion,FORM_VERSION,FREIGHT_SHIPMENT_VERSION,ADVANCE_SHIPMENT_VERSION,PREVIOUS_SHIPMENT_VERSION,ROUTING_SHIPMENT_VERSION,type StaffUser} from '../shared/form.ts';
import {saveShipmentDetails} from './shipment-data.ts';

const teamContact=z.object({
  name:z.string().trim().max(150),
  email:z.union([z.email().max(254),z.literal('')]).transform(value=>value.toLowerCase()),
}).strict().refine(contact=>Boolean(contact.name)===Boolean(contact.email),'Enter both the name and email, or leave both blank');

export const distributorSchema=z.object({
  name:z.string().trim().min(2).max(180),country:z.string().trim().min(2).max(100),externalCode:z.string().trim().max(100).optional(),
  address:z.string().trim().max(1000).default(''),picName:z.string().trim().min(2).max(150),
  picEmail:z.email().max(254).transform(value=>value.toLowerCase()),picPhone:z.string().trim().max(50).default(''),
  regionalManager:teamContact.optional(),analyst:teamContact.optional(),
  picVerified:z.boolean(),status:z.enum(['active','inactive']).default('active'),reason:z.string().trim().min(3).max(500).optional(),
}).strict();
export async function lockDistributor(client:PoolClient,id:string,allowDeleted=false) {
  const row=(await client.query('SELECT * FROM distributors WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!row || (!allowDeleted && row.deleted_at)) throw new AppError(404,'DISTRIBUTOR_NOT_FOUND','Distributor not found.');
  return row;
}
export async function revokeInvitations(client:PoolClient,distributorId:string):Promise<void> {
  await client.query(`UPDATE invitations SET state='revoked',otp_hash=NULL WHERE distributor_id=$1 AND state='active'`,[distributorId]);
  await client.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE distributor_id=$1 AND kind='email' AND status='queued'`,[distributorId]);
}
export async function issueCode(client:PoolClient,config:AppConfig,invitation:Record<string,any>,force=false):Promise<void> {
  if(config.emailDriver==='disabled')throw new AppError(503,'EMAIL_NOT_CONFIGURED','Email delivery is not configured. Please contact Logistics.');
  if(!force && invitation.otp_sent_at && Date.now()-new Date(invitation.otp_sent_at).getTime()<60000) throw new AppError(429,'CODE_COOLDOWN','Please wait one minute before requesting another code.');
  if(invitation.otp_requests>=20) throw new AppError(429,'CODE_LIMIT','Please ask Logistics for a new invitation.');
  const code=String(randomInt(0,1_000_000)).padStart(6,'0');
  await client.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE source_id=$1 AND kind='email' AND status='queued'`,[invitation.id]);
  await client.query(`UPDATE invitations SET otp_hash=$2,otp_expires_at=now()+interval '10 minutes',otp_attempts=0,otp_sent_at=now(),otp_requests=otp_requests+1 WHERE id=$1`,[invitation.id,otpDigest(invitation.id,code,config.encryptionKey)]);
  await queueEmail(client,config,invitation.id,invitation.distributor_id,{to:invitation.email,subject:'Your CSI verification code',purpose:'verification',text:`Your CSI verification code is ${code}.\n\nIt expires in 10 minutes and allows five attempts. A replacement code invalidates this code. This verifies access to your mailbox.`});
}
const MAX_PENDING_SESSIONS=5;

export function createDistributorServices(database:Database,config:AppConfig) {
  return {
    async save(input:unknown,user:StaffUser,id?:string) {
      const body=distributorSchema.parse(input);
      return transaction(database,async client=>{
        const previous=id?await lockDistributor(client,id):null;
        // A supplied number moves the shared counter, which cannot be lowered again.
        if(!previous?.external_code && /^\d+$/.test(body.externalCode??'') && !ROLE_PERMISSIONS[user.role].includes('settings')) throw new AppError(403,'PERMISSION_DENIED','Only an administrator can choose a distributor number. Leave it blank to assign the next one.');
        if(previous && (previous.status!==body.status || previous.pic_email!==body.picEmail || (previous.pic_verified_at && !body.picVerified)) && !body.reason) throw new AppError(400,'REASON_REQUIRED','Provide a reason for status or contact changes.');
        const distributorId=id??randomUUID();
        if(previous?.external_code && body.externalCode!==undefined && body.externalCode!==previous.external_code)throw new AppError(409,'DISTRIBUTOR_CODE_IMMUTABLE','An assigned distributor code cannot be changed.');
        const externalCode=previous?.external_code??(previous&&!body.externalCode?null:await allocateDistributorCode(client,distributorId,body.externalCode));
        if(previous) {
          if(previous.status!==body.status || previous.pic_email!==body.picEmail || !body.picVerified) await revokeInvitations(client,distributorId);
          await client.query(`UPDATE distributors SET name=$2,country=$3,external_code=$4,address=$5,pic_name=$6,pic_email=$7,pic_phone=$8,
            pic_verified_at=CASE WHEN $9 THEN COALESCE(CASE WHEN pic_email=$7 THEN pic_verified_at END,now()) END,status=$10,updated_at=now() WHERE id=$1`,[distributorId,body.name,body.country,externalCode,body.address,body.picName,body.picEmail,body.picPhone,body.picVerified,body.status]);
        } else {
          const sanitized=body.name.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'distributor';
          await client.query(`INSERT INTO distributors(id,name,country,external_code,address,pic_name,pic_email,pic_phone,pic_verified_at,status,storage_folder)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9 THEN now() END,$10,$11)`,[distributorId,body.name,body.country,externalCode,body.address,body.picName,body.picEmail,body.picPhone,body.picVerified,body.status,`${distributorId}-${sanitized}`]);
        }
        if(body.regionalManager||body.analyst){
          await client.query(`UPDATE distributors SET
            regional_manager_name=COALESCE($2,regional_manager_name),regional_manager_email=COALESCE($3,regional_manager_email),
            analyst_name=COALESCE($4,analyst_name),analyst_email=COALESCE($5,analyst_email)
            WHERE id=$1`,[distributorId,body.regionalManager?.name,body.regionalManager?.email,body.analyst?.name,body.analyst?.email]);
        }
        await recordAudit(client,{actorKind:'staff',actorId:user.id,action:previous?'distributor.updated':'distributor.created',entityType:'distributor',entityId:distributorId,context:{newStatus:body.status,...(previous?{previousStatus:previous.status}:{}),...(body.reason?{reasonCode:'STAFF_PROVIDED_REASON'}:{})}});
        if(body.reason) await client.query(`INSERT INTO distributor_change_reasons(id,distributor_id,actor_id,reason) VALUES($1,$2,$3,$4)`,[randomUUID(),distributorId,user.id,body.reason]);
        return {id:distributorId,externalCode};
      });
    },
    async invite(id:string,input:unknown,user:StaffUser) {
      if(config.emailDriver==='disabled')throw new AppError(503,'EMAIL_NOT_CONFIGURED','Email delivery must be configured before distributor invitations can be created.');
      const body=z.object({days:z.union([z.literal(1),z.literal(3),z.literal(7),z.literal(14),z.literal(30)]).default(7),method:z.enum(['email','manual']).default('email')}).strict().parse(input);
      return transaction(database,async client=>{
        const distributor=await lockDistributor(client,id);
        if(distributor.status!=='active' || !distributor.pic_verified_at) throw new AppError(409,'CONTACT_NOT_READY','An active distributor and a verified PIC email are required.');
        await revokeInvitations(client,id);
        const token=secret(),invitationId=randomUUID();
        const expiresAt=new Date(Date.now()+body.days*86400000);
        await client.query(`INSERT INTO invitations(id,distributor_id,token_hash,email,expires_at,created_by,delivery_method,form_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[invitationId,id,digest(token),distributor.pic_email,expiresAt,user.id,body.method,FORM_VERSION]);
        const url=`${config.publicBaseUrl}invite#${token}`;
        if(body.method==='email') await queueEmail(client,config,invitationId,id,{to:distributor.pic_email,subject:'Please update your Customer Shipping Information',purpose:'invitation',text:`Dear ${distributor.pic_name},\n\nPlease complete your Customer Shipping Information using this one-time invitation:\n${url}\n\nThe invitation expires ${expiresAt.toISOString()} (UTC). A verification code will be sent to this mailbox when you open it.\n\nLogistics Department`},`invitation:${invitationId}`);
        await recordAudit(client,{actorKind:'staff',actorId:user.id,action:'invitation.created',entityType:'invitation',entityId:invitationId,context:{deliveryMethod:body.method}});
        return {id:invitationId,url,expiresAt,deliveryMethod:body.method};
      });
    },
    async open(token:string,currentSession='') {
      return transaction(database,async client=>{
        const initial=(await client.query('SELECT distributor_id FROM invitations WHERE token_hash=$1',[digest(token)])).rows[0];
        if(!initial) throw invalidLink();
        const distributor=await lockDistributor(client,initial.distributor_id,true);
        const invitation=(await client.query('SELECT * FROM invitations WHERE token_hash=$1 FOR UPDATE',[digest(token)])).rows[0];
        if(!invitation || invitation.state!=='active' || new Date(invitation.expires_at)<=new Date() || distributor.status!=='active' || distributor.deleted_at) throw invalidLink();
        if(!formForVersion(invitation.form_version)) throw new AppError(409,'FORM_VERSION_UNAVAILABLE','Please ask Logistics to replace this invitation for the current form.');
        const expiry=new Date(Math.min(Date.now()+30*60000,new Date(invitation.expires_at).getTime()));
        // Tabs of one browser share a cookie: a new session would invalidate the tab already open.
        const existing=currentSession?(await client.query('SELECT id,csrf_token,verified_at,expires_at FROM public_sessions WHERE secret_hash=$1 AND invitation_id=$2 AND expires_at>now()',[digest(currentSession),invitation.id])).rows[0]:undefined;
        const tokenValue=existing?currentSession:secret(),csrf:string=existing?existing.csrf_token:secret();
        // Other tabs or devices may still be waiting for their code; only bound how many can wait.
        if(existing){
          await client.query('UPDATE public_sessions SET expires_at=$2 WHERE id=$1 AND verified_at IS NULL',[existing.id,expiry]);
        }else{
          await client.query(`DELETE FROM public_sessions WHERE invitation_id=$1 AND (expires_at<=now() OR id IN (
            SELECT id FROM public_sessions WHERE invitation_id=$1 AND verified_at IS NULL ORDER BY created_at DESC OFFSET $2))`,[invitation.id,MAX_PENDING_SESSIONS-1]);
          await client.query(`INSERT INTO public_sessions(id,invitation_id,secret_hash,csrf_token,expires_at) VALUES($1,$2,$3,$4,$5)`,[randomUUID(),invitation.id,digest(tokenValue),csrf,expiry]);
        }
        if(!existing?.verified_at && (!invitation.otp_sent_at || Date.now()-new Date(invitation.otp_sent_at).getTime()>=60000)) await issueCode(client,config,invitation);
        await recordAudit(client,{actorKind:'public',action:'mailbox.verification_requested',entityType:'invitation',entityId:invitation.id});
        // A verified session keeps its own, longer expiry; its cookie must not be cut short by a second tab.
        const until=existing?.verified_at?new Date(existing.expires_at):expiry;
        return {token:tokenValue,csrf,seconds:Math.max(1,Math.floor((until.getTime()-Date.now())/1000))};
      });
    },
    async submit(publicSession:Record<string,any>,input:unknown) {
      return transaction(database,async client=>{
        const distributor=await lockDistributor(client,publicSession.distributor_id);
        const invitation=(await client.query('SELECT * FROM invitations WHERE id=$1 FOR UPDATE',[publicSession.invitation_id])).rows[0];
        const session=(await client.query('SELECT * FROM public_sessions WHERE id=$1 AND expires_at>now()',[publicSession.id])).rows[0];
        if(!session) throw sessionEnded();
        if(!session.verified_at || invitation?.state!=='active' || new Date(invitation.expires_at)<=new Date() || distributor.status!=='active') throw invalidLink();
        const form=formForVersion(invitation.form_version);
        if(!form)throw new AppError(409,'FORM_VERSION_UNAVAILABLE','Please ask Logistics for a new invitation.');
        const answers=form.schema.parse(input);
        if(answers.picEmail!==invitation.email) throw new AppError(400,'VERIFIED_EMAIL_MISMATCH','The verified email address cannot be changed through this form.');
        const version=Number((await client.query('SELECT COALESCE(max(version),0)+1 version FROM csi_submissions WHERE distributor_id=$1',[distributor.id])).rows[0].version);
        const id=randomUUID(),reference=`CSI-${id.replaceAll('-','').slice(0,12).toUpperCase()}`;
        const isShipment=invitation.form_version===FORM_VERSION||invitation.form_version===PREVIOUS_SHIPMENT_VERSION||invitation.form_version===ROUTING_SHIPMENT_VERSION||invitation.form_version===ADVANCE_SHIPMENT_VERSION||invitation.form_version===FREIGHT_SHIPMENT_VERSION;
        const snapshot=isShipment?{
          ...form.snapshot,layout:'shipment-instruction-2',
          teamContacts:[
            {role:'Regional Manager',name:distributor.regional_manager_name,email:distributor.regional_manager_email},
            {role:'Analyst',name:distributor.analyst_name,email:distributor.analyst_email},
          ].filter(contact=>contact.name&&contact.email),
        }:form.snapshot;
        await client.query(`INSERT INTO csi_submissions(id,reference,distributor_id,invitation_id,version,form_version,form_snapshot,answers,company_name,country,pic_name,pic_email,port_of_discharge)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[id,reference,distributor.id,invitation.id,version,invitation.form_version,JSON.stringify(snapshot),JSON.stringify(answers),answers.companyName,answers.country,answers.picName,answers.picEmail,answers.portOfDischarge??'']);
        if(isShipment)await saveShipmentDetails(client,id,answers,form.snapshot.fields);
        await client.query(`UPDATE invitations SET state='used',used_at=now(),otp_hash=NULL WHERE id=$1`,[invitation.id]);
        const address=isShipment?['consigneeBuildingStreet','consigneeDistrict','consigneeCityState','consigneePostalCountry'].map(key=>answers[key]).filter(Boolean).join('\n'):answers.address;
        await client.query(`UPDATE distributors SET name=$2,country=$3,address=$4,pic_name=$5,pic_phone=$6,updated_at=now() WHERE id=$1`,[distributor.id,answers.companyName,answers.country,address,answers.picName,answers.picPhone]);
        await client.query('INSERT INTO generated_documents(submission_id) VALUES($1)',[id]);
        await client.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key) VALUES($1,'pdf',$2,$3,$4)`,[randomUUID(),id,distributor.id,`pdf:${id}`]);
        await recordAudit(client,{actorKind:'public',action:'csi.submitted',entityType:'submission',entityId:id,context:{submissionVersion:version,outcome:'succeeded'}});
        return {reference,version,pdfStatus:'queued'};
      });
    },
  };
}
