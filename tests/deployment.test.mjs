import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createIntegrations,IntegrationError} from '../src/server/integrations.ts';
import {buildApp} from '../src/server/app.ts';

test('production filesystem adapter stores private deterministic PDFs, reads, replaces, and deletes without a remote call',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'csi-filesystem-')),original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>{throw new Error('Filesystem storage must not call a remote service');};
    const adapter=createIntegrations({storageDriver:'filesystem',storageDirectory:root,emailDriver:'disabled'}),id=randomUUID();
    const first=await adapter.storePdf(id,'stable-folder',Buffer.from('%PDF-first'));
    const file={storage_driver:'filesystem',file_path:first.filePath,file_id:first.fileId};
    assert.equal(first.smbStatus,'not_applicable');assert.equal((await adapter.readPdf(file)).toString(),'%PDF-first');
    if(process.platform!=='win32')assert.equal((await stat(path.join(root,first.filePath))).mode&0o777,0o600);
    const next=await adapter.storePdf(id,'stable-folder',Buffer.from('%PDF-replacement'));assert.equal(next.filePath,first.filePath);assert.equal((await adapter.readPdf(file)).toString(),'%PDF-replacement');
    await assert.rejects(adapter.sendEmail(randomUUID(),{to:'pic@example.com',subject:'Test',text:'Never sent',purpose:'verification'}),error=>error instanceof IntegrationError&&error.code==='EMAIL_NOT_CONFIGURED');
    await adapter.deletePdf(file);await assert.rejects(readFile(path.join(root,first.filePath)),{code:'ENOENT'});
  }finally{globalThis.fetch=original;await rm(root,{recursive:true,force:true});}
});

test('production requires explicit private storage, HTTPS, encryption, and constrained proxy trust',()=>{
  const env={...process.env,NODE_ENV:'production',PUBLIC_BASE_URL:'https://apps.example/CSI/',BASE_PATH:'/CSI',DATABASE_URL:'postgresql://test@localhost/csi_test',APP_ENCRYPTION_KEY:randomBytes(32).toString('base64'),STORAGE_DRIVER:'filesystem',STORAGE_DIRECTORY:path.resolve('.local/test-files'),EMAIL_DRIVER:'disabled',TRUST_PROXY:'loopback'};
  const run=changes=>spawnSync(process.execPath,['--input-type=module','-e',"import {loadConfig} from './src/server/config.ts';try{const c=loadConfig();console.log(JSON.stringify({production:c.production,storage:c.storageDriver,email:c.emailDriver,proxy:c.trustProxy}));}catch{process.exitCode=1;}"],{cwd:process.cwd(),encoding:'utf8',env:{...env,...changes},windowsHide:true});
  const good=run({});assert.equal(good.status,0);assert.deepEqual(JSON.parse(good.stdout),{production:true,storage:'filesystem',email:'disabled',proxy:'loopback'});
  for(const changes of [{STORAGE_DRIVER:'local'},{EMAIL_DRIVER:'local'},{STORAGE_DIRECTORY:''},{STORAGE_DIRECTORY:'relative/files'},{PUBLIC_BASE_URL:'http://apps.example/CSI/'},{APP_ENCRYPTION_KEY:''},{TRUST_PROXY:'true'}])assert.notEqual(run(changes).status,0);
});

test('only a loopback proxy can set the client IP used by rate limits',async()=>{
  const database={query:async()=>({rows:[],rowCount:0})};
  const config={production:true,basePath:'/CSI',publicBaseUrl:'https://apps.example/CSI/',trustProxy:'loopback',emailDriver:'disabled',encryptionKey:randomBytes(32)};
  const {app}=await buildApp(config,{database,worker:false,quiet:true});
  app.get('/proxy-probe',request=>({ip:request.ip,protocol:request.protocol}));
  try{
    const local=await app.inject({url:'/proxy-probe',remoteAddress:'127.0.0.1',headers:{'x-forwarded-for':'203.0.113.10','x-forwarded-proto':'https'}});
    assert.equal(local.json().ip,'203.0.113.10');assert.equal(local.json().protocol,'https');
    const remote=await app.inject({url:'/proxy-probe',remoteAddress:'198.51.100.10',headers:{'x-forwarded-for':'203.0.113.10'}});assert.equal(remote.json().ip,'198.51.100.10');
  }finally{await app.close();}
});

test('HTML shell responses enforce no-store while hashed assets remain immutable',async()=>{
  const staticRoot=await mkdtemp(path.join(os.tmpdir(),'csi-static-'));
  const database={query:async()=>({rows:[],rowCount:0})};
  const config={production:true,basePath:'/CSI',publicBaseUrl:'https://apps.example/CSI/',trustProxy:'loopback',emailDriver:'disabled',encryptionKey:randomBytes(32)};
  await mkdir(path.join(staticRoot,'assets'),{recursive:true});
  await writeFile(path.join(staticRoot,'index.html'),'<!doctype html><title>CSI</title>');
  await writeFile(path.join(staticRoot,'assets','index-hash.js'),'console.log(1);');
  const {app}=await buildApp(config,{database,worker:false,quiet:true,staticRoot});
  try{
    const rootHtml=await app.inject({url:'/CSI/',headers:{accept:'text/html'}});
    assert.equal(rootHtml.statusCode,200);assert.equal(rootHtml.headers['cache-control'],'no-store');
    const fallbackHtml=await app.inject({url:'/CSI/invite',headers:{accept:'text/html'}});
    assert.equal(fallbackHtml.statusCode,200);assert.equal(fallbackHtml.headers['cache-control'],'no-store');
    const asset=await app.inject({url:'/CSI/assets/index-hash.js'});
    assert.equal(asset.statusCode,200);assert.equal(asset.headers['cache-control'],'public, max-age=31536000, immutable');
  }finally{await app.close();await rm(staticRoot,{recursive:true,force:true});}
});
