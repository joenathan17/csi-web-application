import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readdir,readFile,mkdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import {createDatabase,transaction} from '../src/server/database.ts';
import {buildApp} from '../src/server/app.ts';
import {loadConfig} from '../src/server/config.ts';
import {hashPassword,decrypt} from '../src/server/security.ts';
import {createWorker} from '../src/server/jobs.ts';
import {createApplicationLogger} from '../src/server/logging.ts';
import {shipmentAnswers} from './fixtures/shipment.mjs';
import {FORM_VERSION} from '../src/shared/form.ts';

test('CSI application enforces access, immutable history, recoverable processing, and separate approval',async t=>{
  if(process.env.NODE_ENV==='production')throw new Error('Application fixtures require a development database');
  const schema=`csi_test_${randomUUID().replaceAll('-','')}`;
  const adminPool=new pg.Pool({connectionString:process.env.DATABASE_URL});
  const directory=path.resolve('.local/application-tests',schema);
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`,max:8});
  let instance;
  try{
    await adminPool.query(`CREATE SCHEMA "${schema}"`);
    // 011 is applied later, inside a subtest, to exercise its upgrade of an invitation that is already open.
    const migrations=(await readdir(new URL('../migrations/',import.meta.url))).filter(file=>file.endsWith('.sql')&&file!=='011_tt_payment_detail.sql').sort();
    for(const file of migrations)await pool.query(await readFile(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
    await mkdir(directory,{recursive:true});
    const config={...loadConfig(),encryptionKey:randomBytes(32),storageDriver:'local',emailDriver:'local',storageDirectory:path.join(directory,'files'),emailDirectory:path.join(directory,'mail')};
    instance=await buildApp(config,{database:pool,worker:false,quiet:true});
    const {app,worker}=instance;const prefix='/CSI/api';const password='Synthetic CSI test password 123!';const hash=await hashPassword(password);
    const users={};
    for(const role of ['admin','viewer','approver','logistics']){
      const id=randomUUID();await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[id,role,`${role}@example.com`,role,hash,role]);
      const response=await app.inject({method:'POST',url:`${prefix}/auth/login`,payload:{username:role,password}});assert.equal(response.statusCode,200);
      users[role]={id,cookie:response.headers['set-cookie'].split(';')[0],csrf:response.json().csrf};
    }
    let loginAddress=10;
    async function request(route,method='GET',payload=undefined,actor=users.admin,extra={}){
      return app.inject({method,url:`${prefix}${route}`,...(route==='/auth/login'?{remoteAddress:`192.0.2.${loginAddress++}`}:{ }),headers:{...(actor?{cookie:actor.cookie,'x-csrf-token':actor.csrf}:{}),...extra},...(payload===undefined?{}:{payload})});
    }
    async function ok(route,method='GET',payload=undefined,actor=users.admin){const response=await request(route,method,payload,actor);assert.equal(response.statusCode,200,`${method} ${route}: ${response.body}`);return response.json();}
    const profile={name:'Test Trading',country:'Singapore',externalCode:'007',address:'123 Example Street',picName:'Test Contact',picEmail:'pic@example.com',picPhone:'+65 12345678',picVerified:true,status:'active'};
    const distributor=(await ok('/distributors','POST',profile)).id;
    let publicUser,invitation,receipt,submissionId,interruptedFile;
    async function inviteAndOpen(formVersion='sample-1'){
      const invite=await ok(`/distributors/${distributor}/invitations`,'POST',{days:7,method:'manual'});
      // Simulate an invitation issued before the template update.
      await pool.query('UPDATE invitations SET form_version=$2 WHERE id=$1',[invite.id,formVersion]);
      const parsedUrl=new URL(invite.url);assert.equal(parsedUrl.pathname,'/CSI/invite');
      const open=await request('/public/open','POST',{token:parsedUrl.hash.slice(1)},null);assert.equal(open.statusCode,200);
      const actor={cookie:open.headers['set-cookie'].split(';')[0],csrf:open.json().csrf};
      const job=(await pool.query(`SELECT encrypted_payload FROM outbox_jobs WHERE source_id=$1 AND kind='email' ORDER BY created_at DESC LIMIT 1`,[invite.id])).rows[0];
      const code=decrypt(job.encrypted_payload,config.encryptionKey).text.match(/\b\d{6}\b/)[0];
      return{invite,actor,code};
    }
    await t.test('database login, least privilege, CSRF, and cookie protection',async()=>{
      assert.equal((await request('/users','GET',undefined,users.viewer)).statusCode,403);
      assert.equal((await request('/distributors','POST',profile,users.viewer)).statusCode,403);
      assert.equal((await request('/distributors','POST',profile,users.admin,{'x-csrf-token':'wrong'})).statusCode,403);
      assert.equal((await request('/distributors','POST',profile,users.admin,{origin:'https://untrusted.example'})).statusCode,403);
      assert.equal((await request('/auth/login','POST',{username:'admin',password},null,{'sec-fetch-site':'cross-site'})).statusCode,403);
      assert.equal((await request('/public/open','POST',{token:'a'.repeat(43)},null,{'sec-fetch-site':'cross-site'})).statusCode,403);
      assert.equal((await request('/auth/login','POST',{username:'admin',password},null,{referer:'https://untrusted.example/page'})).statusCode,403);
      assert.equal((await request('/dashboard','GET',undefined,null)).statusCode,401);
      const invalid=await request('/auth/login','POST',{username:'unknown',password:'wrong'},null);assert.equal(invalid.statusCode,401);
      assert.equal((await request('/development/mail','GET',undefined,users.viewer)).statusCode,403);
    });
    await t.test('disabled production mail exposes no previews and cannot create invitations or verification jobs',async()=>{
      const off=await buildApp({...config,production:true,emailDriver:'disabled',storageDriver:'filesystem'},{database:pool,worker:false,quiet:true});
      const headers={cookie:users.admin.cookie,'x-csrf-token':users.admin.csrf};
      const before=(await pool.query('SELECT count(*)::int n FROM outbox_jobs')).rows[0].n;
      try{
        const session=await off.app.inject({url:prefix+'/auth/me',headers});assert.equal(session.json().emailAvailable,false);assert.equal(session.json().development,false);
        const blocked=await off.app.inject({method:'POST',url:`${prefix}/distributors/${distributor}/invitations`,headers,payload:{days:7,method:'manual'}});assert.equal(blocked.statusCode,503);assert.equal(blocked.json().code,'EMAIL_NOT_CONFIGURED');
        assert.equal((await off.app.inject({url:prefix+'/development/mail',headers})).statusCode,404);
        assert.equal((await pool.query('SELECT count(*)::int n FROM outbox_jobs')).rows[0].n,before);assert.equal((await pool.query('SELECT count(*)::int n FROM invitations')).rows[0].n,0);
      }finally{await off.app.close();}
    });
    await t.test('username login, case-insensitive uniqueness, account rename, and disabled-account rejection',async()=>{
      const normalized=await ok('/auth/login','POST',{username:'  ADMIN  ',password},null);assert.equal(normalized.user.username,'admin');
      const wrong=await request('/auth/login','POST',{username:'admin',password:'wrong'},null);
      const unknown=await request('/auth/login','POST',{username:'no_such_staff',password:'wrong'},null);assert.equal(wrong.statusCode,401);assert.deepEqual(wrong.json(),unknown.json());
      assert.equal((await request('/auth/login','POST',{email:'admin@example.com',password},null)).statusCode,400);
      assert.equal((await request('/auth/login','POST',{username:'admin@example.com',password},null)).statusCode,400);
      const body={username:'  Logistics.Test  ',email:'username-fixture@example.com',displayName:'Username Fixture',password,role:'viewer'};
      const created=await ok('/users','POST',body);const listed=(await ok('/users')).users.find(user=>user.id===created.id);assert.equal(listed.username,'logistics.test');
      assert.equal((await request('/users','POST',{...body,email:'another@example.com',username:'LOGISTICS.TEST'})).statusCode,409);
      assert.equal((await request('/users','POST',{...body,username:'bad name'})).statusCode,400);
      assert.equal((await request('/users','POST',{...body,username:'another.user'},users.viewer)).statusCode,403);
      await assert.rejects(pool.query('UPDATE staff_users SET username=$2 WHERE id=$1',[created.id,'MixedCase']),{code:'23514'});
      const login=await request('/auth/login','POST',{username:'LOGISTICS.TEST',password},null);assert.equal(login.statusCode,200);
      assert.ok(login.headers['set-cookie'].includes('HttpOnly')&&login.headers['set-cookie'].includes('SameSite=Lax'));
      const actor={cookie:login.headers['set-cookie'].split(';')[0],csrf:login.json().csrf};
      await ok(`/users/${created.id}`,'PUT',{username:'renamed.staff',role:'viewer',active:true});
      assert.equal((await request('/dashboard','GET',undefined,actor)).statusCode,401);
      assert.equal((await request('/auth/login','POST',{username:'logistics.test',password},null)).statusCode,401);
      assert.equal((await request('/auth/login','POST',{username:'renamed.staff',password},null)).statusCode,200);
      await ok(`/users/${created.id}`,'PUT',{role:'viewer',active:false});
      assert.equal((await request('/auth/login','POST',{username:'renamed.staff',password},null)).statusCode,401);
    });
    await t.test('staff creation and password changes accept eight characters and reject shorter passwords',async()=>{
      const initial='Test123!',replacement='Next123!';
      const body={username:'password.fixture',email:'password-fixture@example.com',displayName:'Password Fixture',role:'viewer'};
      for(const invalid of ['1234567','x'.repeat(129)])assert.equal((await request('/users','POST',{...body,password:invalid})).statusCode,400);
      const created=await ok('/users','POST',{...body,password:initial});
      async function signIn(value){return request('/auth/login','POST',{username:body.username,password:value},null);}
      const first=await signIn(initial),second=await signIn(initial);assert.equal(first.statusCode,200);assert.equal(second.statusCode,200);
      const actor={cookie:first.headers['set-cookie'].split(';')[0],csrf:first.json().csrf};
      const other={cookie:second.headers['set-cookie'].split(';')[0],csrf:second.json().csrf};
      for(const invalid of ['1234567','x'.repeat(129)])assert.equal((await request('/auth/password','POST',{currentPassword:initial,newPassword:invalid},actor)).statusCode,400);
      assert.equal((await request('/auth/password','POST',{currentPassword:'incorrect',newPassword:replacement},actor)).statusCode,400);
      await ok('/auth/password','POST',{currentPassword:initial,newPassword:replacement},actor);
      assert.equal((await signIn(initial)).statusCode,401);assert.equal((await signIn(replacement)).statusCode,200);
      assert.equal((await request('/auth/me','GET',undefined,actor)).statusCode,200);
      assert.equal((await request('/auth/me','GET',undefined,other)).statusCode,401);
      const row=(await pool.query('SELECT password_hash FROM staff_users WHERE id=$1',[created.id])).rows[0];
      assert.notEqual(row.password_hash,replacement);assert.ok(row.password_hash.startsWith('scrypt$'));
    });
    await t.test('username login retains its per-address and distributed per-username rate limits',async()=>{
      for(let attempt=0;attempt<9;attempt++){
        const response=await app.inject({method:'POST',url:`${prefix}/auth/login`,remoteAddress:'192.0.2.250',payload:{username:'address_limit_staff',password:'wrong'}});
        assert.equal(response.statusCode,attempt<8?401:429);
      }
      for(let attempt=0;attempt<51;attempt++){
        const response=await app.inject({method:'POST',url:`${prefix}/auth/login`,remoteAddress:`198.51.100.${10+attempt}`,payload:{username:'distributed.target',password:'wrong'}});
        assert.equal(response.statusCode,attempt<50?401:429);
      }
      const guess=address=>app.inject({method:'POST',url:`${prefix}/auth/login`,remoteAddress:address,payload:{username:'simultaneous.target',password:'wrong'}});
      for(let attempt=0;attempt<45;attempt++)assert.equal((await guess(`198.18.0.${attempt+1}`)).statusCode,401);
      const burst=await Promise.all(Array.from({length:15},(_,attempt)=>guess(`198.18.1.${attempt+1}`)));
      assert.equal(burst.filter(response=>response.statusCode===401).length,5,'Simultaneous guesses must not exceed the limit');
      assert.equal(burst.filter(response=>response.statusCode===429).length,10);
      for(let attempt=0;attempt<11;attempt++)await app.inject({method:'POST',url:`${prefix}/auth/login`,remoteAddress:`203.0.113.${10+attempt}`,payload:{username:'viewer',password:'wrong'}});
      assert.equal((await request('/auth/login','POST',{username:'viewer',password},null)).statusCode,200);
    });
    await t.test('numbering requires administrator initialization and allocates unique numbers concurrently',async()=>{
      const initial=await ok('/settings/distributor-numbering');assert.equal(initial.configured,false);assert.equal(initial.minimumLastNumber,7);
      assert.equal((await request('/distributors','POST',{...profile,externalCode:''})).statusCode,409);
      assert.equal((await request('/settings/distributor-numbering','POST',{lastNumber:7},users.logistics)).statusCode,403);
      assert.equal((await request('/settings/distributor-numbering','POST',{lastNumber:6})).statusCode,409);
      assert.equal((await request('/settings/distributor-numbering','POST',{lastNumber:-1})).statusCode,400);
      assert.equal((await ok('/settings/distributor-numbering','POST',{lastNumber:7})).nextCode,'008');
      assert.equal((await ok('/settings/distributor-numbering','POST',{lastNumber:7})).nextCode,'008');
      const created=await Promise.all([ok('/distributors','POST',{...profile,name:'Numbering A',externalCode:''}),ok('/distributors','POST',{...profile,name:'Numbering B',externalCode:''})]);
      assert.deepEqual(created.map(row=>row.externalCode).sort(),['008','009']);
      assert.equal((await request('/distributors','POST',{...profile,externalCode:'8'})).statusCode,409);
      assert.equal((await request(`/distributors/${distributor}`,'PUT',{...profile,externalCode:'099'})).statusCode,409);
      assert.equal((await ok('/settings/distributor-numbering')).nextCode,'010');
    });
    await t.test('failed distributor creation rolls back its number reservation',async()=>{
      await pool.query(`CREATE FUNCTION reject_numbering_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.name='Deliberate insert failure' THEN RAISE EXCEPTION 'fixture rejection' USING ERRCODE='23514'; END IF; RETURN NEW; END; $$; CREATE TRIGGER reject_numbering_fixture BEFORE INSERT ON distributors FOR EACH ROW EXECUTE FUNCTION reject_numbering_fixture()`);
      try{
        assert.equal((await request('/distributors','POST',{...profile,name:'Deliberate insert failure',externalCode:''})).statusCode,500);
        assert.equal((await ok('/settings/distributor-numbering')).nextCode,'010');
        assert.equal((await pool.query('SELECT 1 FROM distributor_number_reservations WHERE number=10')).rowCount,0);
      }finally{await pool.query('DROP TRIGGER reject_numbering_fixture ON distributors; DROP FUNCTION reject_numbering_fixture()');}
    });
    await t.test('only verified active PICs can be invited; replacement and deactivation revoke old links',async()=>{
      const unverified=await ok('/distributors','POST',{...profile,name:'Unverified',externalCode:'UNVERIFIED-TEST',picVerified:false});
      assert.equal((await request(`/distributors/${unverified.id}/invitations`,'POST',{})).statusCode,409);
      const first=await ok(`/distributors/${distributor}/invitations`,'POST',{});
      const second=await ok(`/distributors/${distributor}/invitations`,'POST',{method:'manual'});
      assert.equal(new URL(second.url).pathname,'/CSI/invite');
      assert.equal((await request('/public/open','POST',{token:new URL(first.url).hash.slice(1)},null)).statusCode,410);
      await ok(`/distributors/${distributor}`,'PUT',{...profile,status:'inactive',reason:'Temporarily inactive'});
      await ok(`/distributors/${distributor}`,'PUT',{...profile,reason:'Restored active status'});
      assert.equal((await request('/public/open','POST',{token:new URL(second.url).hash.slice(1)},null)).statusCode,410);
      const expired=await ok(`/distributors/${distributor}/invitations`,'POST',{method:'manual'});
      await pool.query(`UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1`,[expired.id]);
      assert.equal((await request('/public/open','POST',{token:new URL(expired.url).hash.slice(1)},null)).statusCode,410);
      assert.equal((await request(`/invitations/${first.id}/revoke`,'POST',{})).statusCode,409);
      const revocable=await ok(`/distributors/${distributor}/invitations`,'POST',{method:'manual'});
      await ok(`/invitations/${revocable.id}/revoke`,'POST',{});
      assert.equal((await request(`/invitations/${revocable.id}/revoke`,'POST',{})).statusCode,409);
    });
    await t.test('OTP limits commit across failures; replacement codes invalidate earlier credentials',async()=>{
      const opened=await inviteAndOpen();invitation=opened.invite;
      const reopened=await request('/public/open','POST',{token:new URL(invitation.url).hash.slice(1)},null);assert.equal(reopened.statusCode,200);
      publicUser={cookie:reopened.headers['set-cookie'].split(';')[0],csrf:reopened.json().csrf};
      const pending=async()=>(await pool.query('SELECT count(*)::int n FROM public_sessions WHERE invitation_id=$1 AND verified_at IS NULL',[invitation.id])).rows[0].n;
      assert.equal(await pending(),2);
      assert.equal((await ok('/public/session','GET',undefined,opened.actor)).stage,'verification');
      // Another tab of the same browser sends the same cookie and must get the same session back.
      const sameBrowser=await request('/public/open','POST',{token:new URL(invitation.url).hash.slice(1)},null,{cookie:opened.actor.cookie});
      assert.equal(sameBrowser.json().csrf,opened.actor.csrf);assert.equal(sameBrowser.headers['set-cookie'].split(';')[0],opened.actor.cookie);assert.equal(await pending(),2);
      for(let attempt=0;attempt<5;attempt++)assert.equal((await app.inject({method:'POST',url:`${prefix}/public/open`,remoteAddress:'203.0.113.200',payload:{token:new URL(invitation.url).hash.slice(1)}})).statusCode,200);
      assert.equal(await pending(),5);
      assert.equal((await request('/public/session','GET',undefined,opened.actor)).statusCode,410,'the oldest pending session is dropped at the cap');
      const latestOpen=await request('/public/open','POST',{token:new URL(invitation.url).hash.slice(1)},null);
      publicUser={cookie:latestOpen.headers['set-cookie'].split(';')[0],csrf:latestOpen.json().csrf};
      assert.equal((await request('/public/submit','POST',{},publicUser)).statusCode,403);
      const wrong=opened.code==='000000'?'000001':'000000';
      for(let i=0;i<5;i++)assert.equal((await request('/public/code/verify','POST',{code:wrong},publicUser)).statusCode,400);
      assert.equal((await request('/public/code/verify','POST',{code:opened.code},publicUser)).statusCode,400);
      assert.equal((await pool.query('SELECT otp_attempts FROM invitations WHERE id=$1',[invitation.id])).rows[0].otp_attempts,5);
      await pool.query(`UPDATE invitations SET otp_sent_at=now()-interval '61 seconds' WHERE id=$1`,[invitation.id]);
      await ok('/public/code/resend','POST',{},publicUser);
      const latest=(await pool.query(`SELECT encrypted_payload FROM outbox_jobs WHERE source_id=$1 AND kind='email' ORDER BY created_at DESC LIMIT 1`,[invitation.id])).rows[0];
      const replacement=decrypt(latest.encrypted_payload,config.encryptionKey).text.match(/\b\d{6}\b/)[0];
      if(replacement!==opened.code)assert.equal((await request('/public/code/verify','POST',{code:opened.code},publicUser)).statusCode,400);
      await ok('/public/code/verify','POST',{code:replacement},publicUser);
      const form=await ok('/public/session','GET',undefined,publicUser);assert.equal(form.stage,'form');assert.equal(form.answers.picEmail,profile.picEmail);
      assert.equal((await request('/dashboard','GET',undefined,publicUser)).statusCode,401);
    });
    const answers={companyName:'Updated Trading',country:'Singapore',address:'123 Example Street',picName:'Test Contact',picEmail:'pic@example.com',picPhone:'+65 12345678',portOfDischarge:'Singapore',incoterm:'FOB',shippingInstructions:'Handle carefully',confirmed:true};
    await t.test('validation leaves the link usable and simultaneous submits accept one immutable version',async()=>{
      assert.equal((await request('/public/submit','POST',{...answers,confirmed:false},publicUser)).statusCode,400);
      assert.equal((await request('/public/submit','POST',{...answers,picEmail:'other@example.com'},publicUser)).statusCode,400);
      const opening=await request('/public/open','POST',{token:new URL(invitation.url).hash.slice(1)},null);
      const bystander={cookie:opening.headers['set-cookie'].split(';')[0],csrf:opening.json().csrf};
      const responses=await Promise.all([request('/public/submit','POST',answers,publicUser),request('/public/submit','POST',answers,publicUser)]);
      assert.deepEqual(responses.map(r=>r.statusCode).sort(),[200,410]);receipt=responses.find(r=>r.statusCode===200).json();assert.equal(receipt.version,1);
      const rows=(await pool.query('SELECT * FROM csi_submissions WHERE distributor_id=$1',[distributor])).rows;assert.equal(rows.length,1);submissionId=rows[0].id;
      assert.equal(rows[0].form_snapshot.version,'sample-1');assert.equal(rows[0].answers.shippingInstructions,'Handle carefully');
      await assert.rejects(pool.query(`UPDATE csi_submissions SET company_name='Tampered' WHERE id=$1`,[submissionId]),{code:'23514'});
      assert.equal((await ok('/public/session','GET',undefined,publicUser)).stage,'complete');
      assert.equal((await request('/public/session','GET',undefined,bystander)).statusCode,410,'an unverified holder of the link sees no receipt');
      assert.equal((await pool.query('SELECT state FROM invitations WHERE id=$1',[invitation.id])).rows[0].state,'used');
    });
    await t.test('local PDF failures preserve acceptance and durable retry produces an authorized PDF',async()=>{
      await pool.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE kind='email'`);
      const blocked=path.join(directory,'not-a-directory');await writeFile(blocked,'test');
      const logger=createApplicationLogger();logger.level='silent';const broken=createWorker(pool,{...config,storageDirectory:blocked},logger);
      await broken.runOnce();let job=(await pool.query(`SELECT * FROM outbox_jobs WHERE source_id=$1 AND kind='pdf'`,[submissionId])).rows[0];
      assert.equal(job.status,'queued');assert.equal(job.attempts,1);
      assert.equal((await pool.query('SELECT count(*)::int n FROM csi_submissions WHERE id=$1',[submissionId])).rows[0].n,1);
      assert.equal((await request('/public/submit','POST',answers,publicUser)).statusCode,410);
      await pool.query('UPDATE outbox_jobs SET next_attempt_at=now() WHERE id=$1',[job.id]);await worker.runOnce();
      const pdf=await request(`/submissions/${submissionId}/pdf`);assert.equal(pdf.statusCode,200);assert.equal(pdf.rawPayload.subarray(0,5).toString(),'%PDF-');
      assert.equal((await request(`/submissions/${submissionId}/pdf`,'GET',undefined,null)).statusCode,401);
      job=(await pool.query('SELECT status FROM outbox_jobs WHERE id=$1',[job.id])).rows[0];assert.equal(job.status,'completed');
    });
    await t.test('interrupted remote uploads remain uncertain rather than creating duplicate writes',async()=>{
      const id=randomUUID();
      await pool.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key,status,started_at,attempts) VALUES($1,'pdf',$2,$3,$4,'processing',now()-interval '6 minutes',1)`,[id,submissionId,distributor,`interrupted:${id}`]);
      await pool.query(`UPDATE generated_documents SET status='processing' WHERE submission_id=$1`,[submissionId]);
      const logger=createApplicationLogger();logger.level='silent';
      const remote=createWorker(pool,{...config,storageDriver:'iod',iodBaseUrl:'https://provider.example'},logger);
      assert.equal(await remote.runOnce(),false);
      assert.equal((await pool.query('SELECT status FROM outbox_jobs WHERE id=$1',[id])).rows[0].status,'uncertain');
      assert.equal((await pool.query('SELECT status FROM generated_documents WHERE submission_id=$1',[submissionId])).rows[0].status,'uncertain');
      assert.equal(await remote.runOnce(),false);
      await pool.query(`UPDATE outbox_jobs SET status='cancelled' WHERE id=$1`,[id]);
      await pool.query(`UPDATE generated_documents SET status='stored',error_code=NULL WHERE submission_id=$1`,[submissionId]);
    });
    await t.test('failing jobs get five attempts with doubling delays, and stale document statuses are repaired',async()=>{
      const id=randomUUID();
      await pool.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key) VALUES($1,'pdf',$2,$3,$4)`,[id,submissionId,distributor,`attempts:${id}`]);
      const logger=createApplicationLogger();logger.level='silent';
      const broken={...config,storageDirectory:path.join(directory,'not-a-directory')};
      const worker=createWorker(pool,broken,logger);
      for(let attempt=1;attempt<=5;attempt++){
        await pool.query('UPDATE outbox_jobs SET next_attempt_at=now() WHERE id=$1',[id]);
        assert.equal(await worker.runOnce(),true);
        const job=(await pool.query('SELECT status,attempts,extract(epoch FROM next_attempt_at-now())::float delay FROM outbox_jobs WHERE id=$1',[id])).rows[0];
        assert.equal(job.attempts,attempt);assert.equal(job.status,attempt<5?'queued':'failed');
        if(attempt<5)assert.ok(Math.abs(job.delay-15*2**(attempt-1))<5,`attempt ${attempt} waits ${job.delay}s`);
      }
      // The document status write was lost; a later pass with nothing to recover must still repair it.
      await pool.query(`UPDATE generated_documents SET status='processing' WHERE submission_id=$1`,[submissionId]);
      assert.equal(await createWorker(pool,broken,logger).runOnce(),false);
      assert.equal((await pool.query('SELECT status FROM generated_documents WHERE submission_id=$1',[submissionId])).rows[0].status,'failed');
      await pool.query(`UPDATE outbox_jobs SET status='cancelled' WHERE id=$1`,[id]);
      await pool.query(`UPDATE generated_documents SET status='stored',error_code=NULL WHERE submission_id=$1`,[submissionId]);
    });
    await t.test('new invitations create versions without changing prior snapshots; reports include missing CSI',async()=>{
      const regionalManager={name:'Regional Manager Test',email:'manager@example.com'};
      const analyst={name:'Analyst Test',email:'analyst@example.com'};
      assert.equal((await request(`/distributors/${distributor}`,'PUT',{...profile,regionalManager:{name:'Incomplete',email:''}})).statusCode,400);
      await ok(`/distributors/${distributor}`,'PUT',{...profile,regionalManager,analyst});
      await ok(`/distributors/${distributor}`,'PUT',profile);
      const next=await inviteAndOpen('csi-excel-4');await ok('/public/code/verify','POST',{code:next.code},next.actor);
      await pool.query(await readFile(new URL('../migrations/011_tt_payment_detail.sql',import.meta.url),'utf8'));
      assert.equal((await pool.query('SELECT form_version FROM invitations WHERE id=$1',[invitation.id])).rows[0].form_version,'sample-1');
      const currentForm=await ok('/public/session','GET',undefined,next.actor);assert.equal(currentForm.form.version,FORM_VERSION);assert.equal('shippingInstructions' in currentForm.answers,false);
      const currentAnswers=shipmentAnswers({companyName:'Second version company',oceanFreight:'Collect',ttAdvanced:true,ttAdvancePercentage:30.25,usePaymentDetail:true,paymentDays:null,paymentDetail:'Balance against shipping documents',routingMode:'Tolling',tollingDestination:'Plant A\nReceiving dock'});
      // Typed-data failure must roll back the snapshot, invitation consumption, and queued PDF.
      await pool.query('ALTER TABLE csi_shipment_details ADD CONSTRAINT reject_fixture CHECK(false)');
      assert.equal((await request('/public/submit','POST',currentAnswers,next.actor)).statusCode,500);
      assert.equal((await pool.query('SELECT state FROM invitations WHERE id=$1',[next.invite.id])).rows[0].state,'active');
      assert.equal((await pool.query('SELECT count(*)::int n FROM csi_submissions WHERE distributor_id=$1',[distributor])).rows[0].n,1);
      await pool.query('ALTER TABLE csi_shipment_details DROP CONSTRAINT reject_fixture');
      const responses=await Promise.all([request('/public/submit','POST',currentAnswers,next.actor),request('/public/submit','POST',currentAnswers,next.actor)]);
      assert.deepEqual(responses.map(response=>response.statusCode).sort(),[200,410]);assert.equal(responses.find(response=>response.statusCode===200).json().version,2);
      await ok(`/distributors/${distributor}`,'PUT',{...profile,regionalManager:{name:'Replacement',email:'replacement@example.com'}});
      const history=await ok(`/distributors/${distributor}`);assert.equal(history.history.length,2);
      assert.equal(history.distributor.analyst_email,analyst.email);
      assert.equal(history.history[0].form_snapshot.layout,'shipment-instruction-2');
      assert.deepEqual(history.history[0].form_snapshot.teamContacts,[{role:'Regional Manager',...regionalManager},{role:'Analyst',...analyst}]);
      assert.equal(history.history[1].form_snapshot.teamContacts,undefined);
      assert.equal(history.history[1].company_name,'Updated Trading');
      assert.equal(history.history[1].form_version,'sample-1');assert.equal(history.history[1].answers.shippingInstructions,'Handle carefully');assert.equal(history.history[0].form_version,FORM_VERSION);
      const stored=(await pool.query('SELECT * FROM csi_shipment_details WHERE submission_id=$1',[history.history[0].id])).rows[0];
      assert.equal(stored.port_of_loading,null);assert.equal(stored.routing_mode,'Tolling');assert.equal(stored.port_of_discharge,null);assert.equal(stored.final_destination2,null);assert.equal(stored.tolling_destination,currentAnswers.tollingDestination);
      assert.equal(stored.tt_advance_percentage,'30.25');assert.equal(stored.payment_days,null);assert.equal(stored.payment_detail,currentAnswers.paymentDetail);assert.equal(stored.pricing_term,'CNF');assert.equal(stored.ocean_freight,'Prepaid');assert.equal(stored.recipient_email,'documents@example.com');assert.deepEqual(stored.shipping_documents,currentAnswers.shippingDocuments);
      await assert.rejects(pool.query("UPDATE csi_shipment_details SET payment_days=60 WHERE submission_id=$1",[stored.submission_id]),{code:'23514'});
      // Simulate a local write completed just before a crash prevented metadata persistence.
      const folder=path.join(config.storageDirectory,'csi',history.distributor.storage_folder);await mkdir(folder,{recursive:true});interruptedFile=path.join(folder,`${history.history[0].id}.pdf`);await writeFile(interruptedFile,'%PDF-synthetic interrupted write');
      const report=await ok('/reports/active');assert.equal(report.rows.find(row=>row.id===distributor).external_code,'007');assert.ok(report.rows.some(row=>row.review_status==='missing'));assert.equal(report.rows.find(row=>row.id===distributor).review_status,'not_configured');
      await ok('/settings','PUT',{reviewIntervalDays:30,approverRoles:['admin','approver']});
      assert.equal((await ok('/reports/active')).rows.find(row=>row.id===distributor).review_status,'current');
      assert.equal((await request('/settings','PUT',{reviewIntervalDays:30,approverRoles:[]})).statusCode,400);
      const csv=await request('/reports/active/export?format=csv');assert.equal(csv.statusCode,200);assert.match(csv.body,/Second version company/);
      const dashboard=await ok('/dashboard');
      const present=await ok('/distributors?csi=present'),missing=await ok('/reports/active?csi=missing'),active=await ok('/distributors?status=active');
      assert.equal(present.total,dashboard.withCsi);assert.equal(missing.total,dashboard.missing);assert.equal(active.total,dashboard.active);
      assert.ok(present.rows.every(row=>row.submission_id));assert.ok(missing.rows.every(row=>!row.submission_id&&row.status==='active'));
      const missingExport=await request('/reports/active/export?format=csv&csi=missing');assert.equal(missingExport.statusCode,200);assert.ok(!missingExport.body.includes('Second version company'));
      const presentExport=await request('/reports/active/export?format=csv&csi=present');assert.equal(presentExport.statusCode,200);assert.match(presentExport.body,/Second version company/);
      assert.equal((await request('/distributors?csi=invalid')).statusCode,400);
      assert.equal((await ok('/distributors?q=%25')).total,0);
      assert.equal((await ok('/distributors?q=_')).total,0);
      assert.ok((await ok('/reports/active?country=%20singapore%20')).rows.some(row=>row.id===distributor));
      const attention=await ok('/jobs?status=attention');assert.equal(attention.jobs.length,dashboard.jobs.failed);assert.ok(attention.jobs.every(job=>['failed','uncertain'].includes(job.status)));
      assert.equal((await request('/jobs?status=invalid')).statusCode,400);
      const xlsx=await request(`/distributors/${distributor}/history/export?format=xlsx`);assert.equal(xlsx.statusCode,200);assert.equal(xlsx.rawPayload.subarray(0,2).toString(),'PK');
      const fullHistory=await request(`/distributors/${distributor}/history/export?format=csv`);assert.match(fullHistory.body,/Handle carefully/);assert.match(fullHistory.body,/documents@example.com/);assert.match(fullHistory.body,/Certificate of Origin/);
    });
    await t.test('archive and restore keep history; hard deletion requires a separate eligible approver',async()=>{
      await ok(`/distributors/${distributor}/archive`,'POST',{reason:'Archive for test'});
      assert.ok(!(await ok('/reports/active')).rows.some(row=>row.id===distributor));
      await ok(`/distributors/${distributor}/restore`,'POST',{});
      assert.equal((await ok(`/distributors/${distributor}`)).distributor.status,'inactive');
      await ok(`/distributors/${distributor}/archive`,'POST',{reason:'Final archive for test'});
      const deletion=await ok(`/distributors/${distributor}/deletion-request`,'POST',{reason:'Synthetic test cleanup'});
      assert.equal((await request(`/deletions/${deletion.id}/decision`,'POST',{decision:'approved'})).statusCode,403);
      assert.equal((await request(`/deletions/${deletion.id}/execute`,'POST',{confirmed:true})).statusCode,409);
      await ok(`/deletions/${deletion.id}/decision`,'POST',{decision:'approved'},users.approver);
      assert.equal((await request(`/distributors/${distributor}/restore`,'POST',{})).statusCode,409);
      assert.equal((await request(`/deletions/${deletion.id}/execute`,'POST',{confirmed:false})).statusCode,400);
      const executions=await Promise.all([request(`/deletions/${deletion.id}/execute`,'POST',{confirmed:true}),request(`/deletions/${deletion.id}/execute`,'POST',{confirmed:true})]);
      assert.deepEqual(executions.map(response=>response.statusCode).sort(),[200,409]);
      assert.equal((await pool.query('SELECT 1 FROM distributors WHERE id=$1',[distributor])).rowCount,0);
      assert.equal((await pool.query('SELECT 1 FROM csi_submissions WHERE distributor_id=$1',[distributor])).rowCount,0);
      assert.equal((await ok('/deletions')).requests[0].status,'completed');
      await assert.rejects(readFile(interruptedFile),{code:'ENOENT'});
      assert.equal((await request('/distributors','POST',profile)).statusCode,409,'A deleted distributor number must remain reserved');
    });
    await t.test('importing a higher existing number advances the counter without changing existing assignments',async()=>{
      const imported=await ok('/distributors','POST',{...profile,name:'Imported fixture',externalCode:'25'});assert.equal(imported.externalCode,'025');
      assert.equal((await ok('/settings/distributor-numbering')).nextCode,'026');
      assert.equal((await request('/distributors','POST',{...profile,externalCode:'025'})).statusCode,409);
      // A supplied number moves the shared counter, so it needs the same role as Settings.
      for(const externalCode of ['9007199254740991','27'])assert.equal((await request('/distributors','POST',{...profile,externalCode},users.logistics)).statusCode,403);
      assert.equal((await ok('/settings/distributor-numbering')).nextCode,'026');
      const assigned=await ok('/distributors','POST',{...profile,name:'Assigned by logistics',externalCode:undefined},users.logistics);assert.equal(assigned.externalCode,'026');
      await ok(`/distributors/${assigned.id}`,'PUT',{...profile,name:'Edited by logistics',externalCode:'026'},users.logistics);
    });
    await t.test('three digits is a minimum display width, so 999 is followed by 1000',async()=>{
      const endpoint='/settings/distributor-numbering';
      const first=await ok(endpoint,'POST',{lastNumber:100});
      assert.equal(first.nextCode,'101');
      assert.equal(first.minimumLastNumber,100);
      assert.equal((await request(endpoint,'POST',{lastNumber:90})).statusCode,409);
      assert.equal((await request(endpoint,'POST',{lastNumber:999},users.logistics)).statusCode,403);
      const second=await ok(endpoint,'POST',{lastNumber:999});
      assert.equal(second.nextCode,'1000');
      assert.equal(second.initializedAt,first.initializedAt);
      const audit=(await pool.query("SELECT context FROM audit_events WHERE action='distributor.numbering_advanced' ORDER BY occurred_at DESC LIMIT 1")).rows[0];
      assert.deepEqual(audit.context,{previousLastNumber:100,newLastNumber:999});
      const next=await ok('/distributors','POST',{...profile,name:'Rollover fixture',externalCode:''});assert.equal(next.externalCode,'1000');
      assert.equal((await ok('/settings/distributor-numbering')).nextCode,'1001');
      await pool.query('UPDATE distributor_numbering SET last_issued=$1 WHERE singleton',[Number.MAX_SAFE_INTEGER]);
      assert.equal((await request('/distributors','POST',{...profile,externalCode:''})).statusCode,409);
    });
    await t.test('a dropped database connection fails one request without ending the process',async()=>{
      const lost=[],database=createDatabase(process.env.DATABASE_URL,error=>lost.push(error.code));
      const drop=async pid=>{await adminPool.query('SELECT pg_terminate_backend($1)',[pid]);await new Promise(resolve=>setTimeout(resolve,200));};
      const pidOf=async client=>(await client.query('SELECT pg_backend_pid() pid')).rows[0].pid;
      try{
        await drop(await pidOf(database));assert.equal(lost.length,1);
        let first;
        await assert.rejects(transaction(database,async client=>{first=await pidOf(client);await drop(first);await client.query('SELECT 1');}));
        assert.notEqual(await transaction(database,pidOf),first,'the broken connection is not reused');
        await assert.rejects(transaction(database,async()=>{throw new Error('business rule');}),/business rule/);
        assert.equal(database.idleCount,1,'a healthy connection is kept after a rolled back transaction');
      }finally{await database.end();}
    });
    await t.test('text PostgreSQL cannot store is rejected as a validation error',async()=>{
      for(const name of ['Bad\u0000name','Bad\ud800name']){
        const response=await request('/distributors','POST',{...profile,name,externalCode:'BAD'});
        assert.equal(response.statusCode,400);assert.ok(response.json().fields.name);
      }
      const nested=await request('/distributors','POST',{...profile,externalCode:'BAD',analyst:{name:'\u0000',email:'a@example.com'}});
      assert.equal(nested.statusCode,400);assert.ok(nested.json().fields['analyst.name']);
      assert.equal((await request('/distributors?q=%00')).statusCode,400);
      await ok('/distributors','POST',{...profile,name:'Emoji 🚢 株式会社',externalCode:'GOOD-TEXT'});
    });
    // Separate addresses keep these flows clear of the per-address limits exercised above.
    let customerAddress=1;
    async function openFor(target){
      const invite=await ok(`/distributors/${target}/invitations`,'POST',{method:'manual'}),remoteAddress=`100.64.0.${customerAddress++}`;
      const call=(route,method,payload,actor)=>app.inject({method,url:`${prefix}${route}`,remoteAddress,headers:actor?{cookie:actor.cookie,'x-csrf-token':actor.csrf}:{},...(payload?{payload}:{})});
      const token=new URL(invite.url).hash.slice(1),opened=await call('/public/open','POST',{token});assert.equal(opened.statusCode,200);
      const emails=async()=>(await pool.query(`SELECT * FROM outbox_jobs WHERE source_id=$1 AND kind='email' ORDER BY created_at`,[invite.id])).rows;
      const codeOf=job=>decrypt(job.encrypted_payload,config.encryptionKey).text.match(/\b\d{6}\b/)[0];
      return{invite,token,call,emails,codeOf,actor:{cookie:opened.headers['set-cookie'].split(';')[0],csrf:opened.json().csrf}};
    }
    const maxAge=response=>Number(/Max-Age=(\d+)/.exec(response.headers['set-cookie'])[1]);
    const secondsLeft=async id=>(await pool.query('SELECT extract(epoch FROM expires_at-now())::float s FROM public_sessions WHERE invitation_id=$1',[id])).rows[0].s;
    await t.test('a verified customer gets hours, not minutes, to finish and is told how to continue afterwards',async()=>{
      const target=(await ok('/distributors','POST',{...profile,name:'Slow customer',externalCode:'SLOW'})).id;
      const flow=await openFor(target);assert.ok(await secondsLeft(flow.invite.id)<=1800);
      const verified=await flow.call('/public/code/verify','POST',{code:flow.codeOf((await flow.emails())[0])},flow.actor);
      assert.equal(verified.statusCode,200);assert.equal(verified.headers['set-cookie'].split(';')[0],flow.actor.cookie);
      const left=await secondsLeft(flow.invite.id);assert.ok(left>4*3600-60&&left<=4*3600);assert.ok(Math.abs(maxAge(verified)-left)<60);
      const secondTab=await flow.call('/public/open','POST',{token:flow.token},{...flow.actor});
      assert.ok(maxAge(secondTab)>4*3600-60,'a second tab must not shorten the cookie');
      await pool.query(`UPDATE public_sessions SET expires_at=now()-interval '1 second' WHERE invitation_id=$1`,[flow.invite.id]);
      const late=await flow.call('/public/submit','POST',answers,flow.actor);assert.equal(late.statusCode,410);assert.equal(late.json().code,'SESSION_ENDED');
      // The session never outlives the invitation.
      const short=await openFor(target);await pool.query(`UPDATE invitations SET expires_at=now()+interval '10 minutes' WHERE id=$1`,[short.invite.id]);
      const soon=await short.call('/public/code/verify','POST',{code:short.codeOf((await short.emails())[0])},short.actor);
      assert.equal(soon.statusCode,200);assert.ok(maxAge(soon)<=600);assert.ok(await secondsLeft(short.invite.id)<=600);
    });
    await t.test('retrying a code email never sends a replaced or expired code',async()=>{
      const target=(await ok('/distributors','POST',{...profile,name:'Stale code',externalCode:'STALE'})).id;
      await pool.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE status='queued'`);
      const flow=await openFor(target),[first]=await flow.emails();
      const run=async id=>{await ok(`/jobs/${id}/retry`,'POST',{});await worker.runOnce();return(await pool.query('SELECT status FROM outbox_jobs WHERE id=$1',[id])).rows[0].status;};
      const fail=id=>pool.query(`UPDATE outbox_jobs SET status='failed' WHERE id=$1`,[id]);
      await fail(first.id);await pool.query(`UPDATE invitations SET otp_sent_at=now()-interval '2 minutes' WHERE id=$1`,[flow.invite.id]);
      assert.equal((await flow.call('/public/code/resend','POST',undefined,flow.actor)).statusCode,200);
      const second=(await flow.emails())[1];await fail(second.id);
      assert.equal(await run(first.id),'cancelled');
      await pool.query(`UPDATE invitations SET otp_expires_at=now()-interval '1 second' WHERE id=$1`,[flow.invite.id]);
      assert.equal(await run(second.id),'cancelled');
      await pool.query(`UPDATE invitations SET otp_sent_at=now()-interval '2 minutes' WHERE id=$1`,[flow.invite.id]);
      assert.equal((await flow.call('/public/code/resend','POST',undefined,flow.actor)).statusCode,200);
      const third=(await flow.emails())[2];await fail(third.id);assert.equal(await run(third.id),'completed','a current code can still be retried');
    });
    await t.test('uncertain jobs can be resolved, and accepted remote work is never repeated blindly',async()=>{
      const target=(await ok('/distributors','POST',{...profile,name:'Uncertain work',externalCode:'UNCERTAIN'})).id;
      await pool.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE status='queued'`);
      const flow=await openFor(target);const status=async id=>(await pool.query('SELECT * FROM outbox_jobs WHERE id=$1',[id])).rows[0];
      const [email]=await flow.emails();
      assert.equal((await flow.call('/public/code/verify','POST',{code:flow.codeOf(email)},flow.actor)).statusCode,200);
      await pool.query(`UPDATE outbox_jobs SET status='uncertain' WHERE id=$1`,[email.id]);
      assert.equal((await request(`/jobs/${email.id}/resolve`,'POST',{outcome:'delivered'},users.approver)).statusCode,403);
      assert.equal((await request(`/jobs/${email.id}/resolve`,'POST',{outcome:'not_stored'})).statusCode,409);
      await ok(`/jobs/${email.id}/resolve`,'POST',{outcome:'delivered'},users.logistics);
      const closed=await status(email.id);assert.equal(closed.status,'completed');assert.ok(closed.completed_at);assert.equal(closed.encrypted_payload,null);
      assert.equal((await request(`/jobs/${email.id}/resolve`,'POST',{outcome:'delivered'})).statusCode,409);
      await pool.query(`UPDATE outbox_jobs SET status='uncertain' WHERE id=$1`,[email.id]);
      await ok(`/jobs/${email.id}/resolve`,'POST',{outcome:'not_delivered'});assert.equal((await status(email.id)).status,'cancelled');
      assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_events WHERE action='job.resolved'`)).rows[0].n,2);
      await pool.query('UPDATE invitations SET form_version=$2 WHERE id=$1',[flow.invite.id,'sample-1']);
      assert.equal((await flow.call('/public/submit','POST',answers,flow.actor)).statusCode,200);
      const pdf=(await pool.query(`SELECT * FROM outbox_jobs WHERE distributor_id=$1 AND kind='pdf'`,[target])).rows[0];
      const document=async()=>(await pool.query('SELECT * FROM generated_documents WHERE submission_id=$1',[pdf.source_id])).rows[0];
      const logger=createApplicationLogger();logger.level='silent';const original=globalThis.fetch;let uploads=0;
      const remote=createWorker(pool,{...config,storageDriver:'iod',iodBaseUrl:'https://provider.example',iodNestedPaths:true,iodUploadIdPath:'data.fileId'},logger);
      await pool.query(`CREATE FUNCTION reject_stored_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='stored' THEN RAISE EXCEPTION 'fixture rejection'; END IF; RETURN NEW; END; $$; CREATE TRIGGER reject_stored_fixture BEFORE UPDATE ON generated_documents FOR EACH ROW EXECUTE FUNCTION reject_stored_fixture()`);
      globalThis.fetch=async()=>{uploads++;return Response.json({success:true,data:{fileId:randomUUID()}});};
      try{
        await remote.runOnce();assert.equal(uploads,1);
        assert.equal((await status(pdf.id)).status,'uncertain');assert.equal((await status(pdf.id)).error_code,'RESULT_NOT_RECORDED');assert.equal((await document()).status,'uncertain');
        assert.equal((await request(`/jobs/${pdf.id}/retry`,'POST',{})).statusCode,409);
        await pool.query('DROP TRIGGER reject_stored_fixture ON generated_documents; DROP FUNCTION reject_stored_fixture()');
        assert.equal((await request(`/jobs/${pdf.id}/resolve`,'POST',{outcome:'not_stored'},users.logistics)).statusCode,403);
        await ok(`/jobs/${pdf.id}/resolve`,'POST',{outcome:'not_stored'});assert.equal((await document()).status,'queued');
        await remote.runOnce();assert.equal(uploads,2);assert.equal((await status(pdf.id)).status,'completed');assert.equal((await document()).status,'stored');
      }finally{globalThis.fetch=original;}
    });
    await t.test('an approved deletion can be cancelled until it starts removing files',async()=>{
      const target=(await ok('/distributors','POST',{...profile,name:'Cancelled deletion',externalCode:'CANCEL'})).id;
      await ok(`/distributors/${target}/archive`,'POST',{reason:'Archive for test'});
      const approve=async()=>{const {id}=await ok(`/distributors/${target}/deletion-request`,'POST',{reason:'Synthetic test cleanup'});
        assert.equal((await request(`/deletions/${id}/cancel`,'POST',{})).statusCode,409,'a pending request is rejected, not cancelled');
        await ok(`/deletions/${id}/decision`,'POST',{decision:'approved'},users.approver);return id;};
      const first=await approve();
      await ok(`/deletions/${first}/cancel`,'POST',{},users.approver);
      assert.equal((await request(`/deletions/${first}/execute`,'POST',{confirmed:true})).statusCode,409);
      await ok(`/distributors/${target}/restore`,'POST',{});await ok(`/distributors/${target}/archive`,'POST',{reason:'Archive for test'});
      const second=await approve();
      await pool.query(`CREATE FUNCTION reject_delete_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END; $$; CREATE TRIGGER reject_delete_fixture BEFORE DELETE ON distributors FOR EACH ROW EXECUTE FUNCTION reject_delete_fixture()`);
      assert.equal((await request(`/deletions/${second}/execute`,'POST',{confirmed:true})).statusCode,500);
      await pool.query('DROP TRIGGER reject_delete_fixture ON distributors; DROP FUNCTION reject_delete_fixture()');
      assert.equal((await request(`/deletions/${second}/cancel`,'POST',{})).statusCode,409,'files may already be gone');
      await ok(`/deletions/${second}/execute`,'POST',{confirmed:true});
    });
    await t.test('disabling a staff account immediately invalidates its sessions',async()=>{
      await ok(`/users/${users.viewer.id}`,'PUT',{active:false,role:'viewer'});
      assert.equal((await request('/dashboard','GET',undefined,users.viewer)).statusCode,401);
      assert.equal((await request(`/users/${users.admin.id}`,'PUT',{active:false,role:'admin'})).statusCode,409);
    });
  }finally{
    if(instance)await instance.app.close();await pool.end();
    if(!/^csi_test_[a-f0-9]{32}$/.test(schema))throw new Error('Unsafe test schema');
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await adminPool.end();
    const testRoot=path.resolve('.local/application-tests')+path.sep;
    if(!directory.startsWith(testRoot)||path.basename(directory)!==schema)throw new Error('Unsafe test directory');
    await rm(directory,{recursive:true,force:true});
  }
});
