import {createLoginThrottle,LOGIN_WINDOW_MS,MAX_ADDRESS_FAILURES,MAX_USERNAME_FAILURES} from '../src/server/login-throttle.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {hashPassword,verifyPassword,encrypt,decrypt,AppError,MAX_CONCURRENT_SCRYPT,MAX_QUEUED_SCRYPT} from '../src/server/security.ts';
import {csvCell,exportRows} from '../src/server/reports.ts';
import {createIntegrations,scopedPath,IntegrationError} from '../src/server/integrations.ts';
import ExcelJS from 'exceljs';
import {usernameSchema} from '../src/server/usernames.ts';
import {USERNAME_PATTERN} from '../src/shared/access.ts';

test('usernames normalize case and whitespace with matching browser validation',()=>{
  assert.equal(usernameSchema.parse('  Logistics.Team_01  '),'logistics.team_01');
  assert.equal(new RegExp(`^${USERNAME_PATTERN}$`,'v').test('Logistics-Team_01'),true);
  for(const value of ['ab','a b','@admin','admin@example.com',"admin' OR '1'='1",'üser','x'.repeat(33)])assert.equal(usernameSchema.safeParse(value).success,false);
});

test('password hashing and encrypted outbox payloads protect stored credentials',async()=>{
  const password='Synthetic test password 123!';const hash=await hashPassword(password);
  assert.notEqual(hash,await hashPassword(password));assert.equal(await verifyPassword(password,hash),true);assert.equal(await verifyPassword('incorrect',hash),false);
  const key=randomBytes(32),encrypted=encrypt({code:'123456'},key);
  assert.ok(!encrypted.includes('123456'));assert.deepEqual(decrypt(encrypted,key),{code:'123456'});
  assert.throws(()=>decrypt(encrypted,randomBytes(32)));
  const burst=await Promise.allSettled(Array.from({length:MAX_CONCURRENT_SCRYPT+MAX_QUEUED_SCRYPT+2},()=>verifyPassword('incorrect',hash)));
  assert.equal(burst.filter(item=>item.status==='fulfilled').length,MAX_CONCURRENT_SCRYPT+MAX_QUEUED_SCRYPT);
  assert.ok(burst.some(item=>item.status==='rejected'&&item.reason instanceof AppError&&item.reason.statusCode===503));
});
test('exports quote multiline data and neutralize spreadsheet formulas',async()=>{
  assert.equal(csvCell('  =2+3'),'"\'  =2+3"');assert.equal(csvCell('a,"b"\nc'),'"a,""b""\nc"');
  const file=await exportRows('xlsx',[{key:'value',label:'Value'}],[{value:'=HYPERLINK("unsafe")'}]);
  const book=new ExcelJS.Workbook();await book.xlsx.load(file);assert.equal(typeof book.worksheets[0].getCell('A2').value,'string');
});
test('storage paths reject traversal and absolute paths',()=>{
  for(const value of ['../secret','/secret','csi/../secret','csi\\secret','csi//secret'])assert.throws(()=>scopedPath('.local/files',value),IntegrationError);
});
test('IOD adapter follows documented request DTOs and treats ambiguous writes as uncertain',async()=>{
  const original=globalThis.fetch;const calls=[];const id=randomUUID();
  const config={emailDriver:'iod',storageDriver:'iod',iodBaseUrl:'https://provider.example',iodAppCode:'test',iodAppSecret:'fake',iodBridgeToken:'fake',iodNestedPaths:true,iodUploadIdPath:'data.fileId'};
  try{
    globalThis.fetch=async(url,options)=>{calls.push({url,options});return Response.json({success:true,data:{fileId:id}});};
    const adapter=createIntegrations(config);
    await adapter.sendEmail(randomUUID(),{to:'pic@example.com',subject:'Test',text:'Test message',purpose:'invitation'});
    assert.deepEqual(JSON.parse(calls[0].options.body),{to:['pic@example.com'],subject:'Test',body:'Test message',isHtml:false});
    const result=await adapter.storePdf(randomUUID(),'safe-folder',Buffer.from('%PDF-test'));
    assert.equal(result.fileId,id);assert.equal(result.smbStatus,'unknown');assert.equal(new URL(calls[1].url).searchParams.get('subDir'),'csi/safe-folder');
    assert.deepEqual([...calls[1].options.body.keys()],['file']);
    assert.equal(calls.length,2,'An accepted upload must not trigger SMB sync or another upload');
    globalThis.fetch=async()=>Response.json({success:false,data:{fileId:id}});
    await assert.rejects(adapter.storePdf(randomUUID(),'safe',Buffer.from('%PDF-test')),error=>error.code==='IOD_UPLOAD_NOT_ACCEPTED'&&error.uncertain);
    globalThis.fetch=async()=>Response.json({success:true,data:{unconfirmedId:id}});
    await assert.rejects(adapter.storePdf(randomUUID(),'safe',Buffer.from('%PDF-test')),error=>error.code==='IOD_FILE_ID_UNCONFIRMED'&&error.uncertain);
    globalThis.fetch=async()=>Response.json({success:true,data:{fileId:'-'.repeat(36)}});
    await assert.rejects(adapter.storePdf(randomUUID(),'safe',Buffer.from('%PDF-test')),error=>error.code==='IOD_FILE_ID_UNCONFIRMED'&&error.uncertain);
    globalThis.fetch=async()=>{throw new Error('timeout');};
    await assert.rejects(adapter.sendEmail(randomUUID(),{to:'pic@example.com',subject:'Test',text:'Test',purpose:'verification'}),error=>error.uncertain);
    globalThis.fetch=async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:Object.assign(new Error('refused'),{code:'ECONNREFUSED'})});};
    await assert.rejects(adapter.storePdf(randomUUID(),'safe',Buffer.from('%PDF-test')),error=>error.code==='IOD_UNREACHABLE'&&!error.uncertain);
    globalThis.fetch=async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:new AggregateError([Object.assign(new Error('v4'),{code:'ECONNREFUSED'}),Object.assign(new Error('v6'),{code:'ENETUNREACH'})])});};
    await assert.rejects(adapter.sendEmail(randomUUID(),{to:'pic@example.com',subject:'Test',text:'Test',purpose:'verification'}),error=>error.code==='IOD_UNREACHABLE'&&!error.uncertain);
    globalThis.fetch=async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:Object.assign(new Error('reset'),{code:'ECONNRESET'})});};
    await assert.rejects(adapter.storePdf(randomUUID(),'safe',Buffer.from('%PDF-test')),error=>error.code==='IOD_OUTCOME_UNKNOWN'&&error.uncertain);
    globalThis.fetch=async()=>new Response(null,{status:404});
    await adapter.deletePdf({storage_driver:'iod',file_path:null,file_id:id});
    globalThis.fetch=async()=>Response.json({success:true,data:'deleted'});
    await adapter.deletePdf({storage_driver:'iod',file_path:null,file_id:id});
    for(const answer of [()=>Response.json({success:false,error:'busy'}),()=>Response.json(null),()=>new Response('<html>proxy page</html>')]){
      globalThis.fetch=async()=>answer();
      await assert.rejects(adapter.deletePdf({storage_driver:'iod',file_path:null,file_id:id}),error=>error.code==='IOD_DELETE_UNCONFIRMED'&&error.uncertain);
    }
  }finally{globalThis.fetch=original;}
});

test('failed sign-ins lock one address, not the account, and distributed guessing stays bounded',()=>{
  let time=0;const throttle=createLoginThrottle(()=>time);
  throttle.succeeded('admin','office');
  for(let attempt=0;attempt<MAX_ADDRESS_FAILURES;attempt++){assert.equal(throttle.blocked('admin','attacker'),false);throttle.attempt('admin','attacker');}
  assert.equal(throttle.blocked('admin','attacker'),true);
  assert.equal(throttle.blocked('admin','elsewhere'),false);
  for(let attempt=MAX_ADDRESS_FAILURES;attempt<MAX_USERNAME_FAILURES;attempt++)throttle.attempt('admin',`bot-${attempt}`);
  assert.equal(throttle.blocked('admin','new-bot'),true);
  assert.equal(throttle.blocked('admin','office'),false);
  assert.equal(throttle.blocked('other','new-bot'),false);
  // Flooding the counters with invented usernames must not reset a real one.
  for(let attempt=0;attempt<20000;attempt++)throttle.attempt(`junk-${attempt}`,`flood-${attempt}`);
  assert.equal(throttle.blocked('admin','new-bot'),true);
  time+=LOGIN_WINDOW_MS;
  assert.equal(throttle.blocked('admin','attacker'),false);
  assert.equal(throttle.blocked('admin','new-bot'),false);
  // Cancelled attempts, such as successful sign-ins, never add up to a block.
  for(let attempt=0;attempt<MAX_USERNAME_FAILURES*2;attempt++){const cancel=throttle.attempt('admin','busy-office');cancel();cancel();}
  assert.equal(throttle.blocked('admin','busy-office'),false);assert.equal(throttle.blocked('admin','new-bot'),false);
});
