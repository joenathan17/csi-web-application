import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,mkdir,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import {hashPassword,verifyPassword,secret,digest} from '../src/server/security.ts';
import {buildApp} from '../src/server/app.ts';
import {loadConfig} from '../src/server/config.ts';

test('username migration resolves collisions, preserves credentials and sessions, and supports CLI provisioning',async()=>{
  if(process.env.NODE_ENV==='production')throw new Error('Username migration fixtures require a development database');
  const schema=`csi_username_${randomUUID().replaceAll('-','')}`,directory=path.resolve('.local/application-tests',schema);
  const owner=new pg.Pool({connectionString:process.env.DATABASE_URL}),pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`});
  let instance;
  try{
    await owner.query(`CREATE SCHEMA "${schema}"`);
    for(const file of ['001_audit_events.sql','002_application.sql','003_distributor_numbering.sql'])await pool.query(await readFile(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
    const password='Synthetic migration password 123!',hash=await hashPassword(password);
    const legacy=[['admin@csi.local','admin'],['alex@one.example','alex'],['alex@two.example','alex-2'],['alex-2@three.example','alex-2-2'],['a@example.com','a__'],['---@example.com','staff'],['a+b@example.com','a-b'],[`${'longstaffname'.repeat(4)}@example.com`,'longstaffnamelongstaffnamelongst']];
    const ids=[];
    for(const[email]of legacy){const id=randomUUID();ids.push(id);await pool.query('INSERT INTO staff_users(id,email,display_name,password_hash,role,active,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,email,'Migration Fixture',hash,ids.length===1?'admin':'viewer',ids.length!==3,new Date(Date.UTC(2026,0,1,0,0,ids.length))]);}
    const token=secret();await pool.query(`INSERT INTO staff_sessions(id,user_id,secret_hash,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')`,[randomUUID(),ids[0],digest(token),secret()]);
    await pool.query(await readFile(new URL('../migrations/004_staff_usernames.sql',import.meta.url),'utf8'));
    const rows=(await pool.query('SELECT id,username,password_hash,active FROM staff_users ORDER BY created_at,id')).rows;
    assert.deepEqual(rows.map(row=>row.username),legacy.map(([,username])=>username));
    assert.deepEqual(rows.map(row=>row.id),ids);assert.ok(rows.every(row=>row.password_hash===hash),'Migration must preserve password hashes');assert.equal(rows[2].active,false);
    await assert.rejects(pool.query('UPDATE staff_users SET username=$1 WHERE id=$2',['Bad Name',ids[0]]),{code:'23514'});
    instance=await buildApp(loadConfig(),{database:pool,worker:false,quiet:true});
    const me=await instance.app.inject({url:'/CSI/api/auth/me',headers:{cookie:`csi_staff=${token}`}});assert.equal(me.statusCode,200);assert.equal(me.json().user.username,'admin');
    const login=await instance.app.inject({method:'POST',url:'/CSI/api/auth/login',payload:{username:'ADMIN',password}});assert.equal(login.statusCode,200);
    const databaseUrl=new URL(process.env.DATABASE_URL);databaseUrl.searchParams.set('options',`-c search_path=${schema},public`);
    await mkdir(directory,{recursive:true});const credentials=path.join(directory,'cli-login.txt');
    const args=['scripts/create-user.mjs','--username','CLI.Staff','--email','cli@example.com','--name','CLI Fixture','--role','viewer','--credentials-file',credentials];
    const options={env:{...process.env,DATABASE_URL:databaseUrl.href},encoding:'utf8',windowsHide:true};
    execFileSync(process.execPath,args,options);const first=await readFile(credentials,'utf8');assert.ok(first.includes('Username: cli.staff'));
    const before=(await pool.query('SELECT password_hash FROM staff_users WHERE username=$1',['cli.staff'])).rows[0].password_hash;
    execFileSync(process.execPath,args,options);assert.ok((await readFile(credentials,'utf8'))===first,'Rerunning provisioning must preserve saved credentials');
    assert.ok((await pool.query('SELECT password_hash FROM staff_users WHERE username=$1',['cli.staff'])).rows[0].password_hash===before,'Rerunning provisioning must preserve the password hash');
    const shortArgs=['scripts/create-user.mjs','--username','cli.eight','--email','eight@example.com','--role','viewer'];
    const shortOptions={...options,env:{...options.env,CSI_NEW_USER_PASSWORD:'Test123!'}};
    for(const invalid of ['1234567','x'.repeat(129)]){
      assert.throws(()=>execFileSync(process.execPath,shortArgs,{...shortOptions,env:{...shortOptions.env,CSI_NEW_USER_PASSWORD:invalid},stdio:'pipe'}),error=>error.status!==0);
      assert.equal((await pool.query('SELECT id FROM staff_users WHERE username=$1',['cli.eight'])).rowCount,0);
    }
    execFileSync(process.execPath,shortArgs,shortOptions);
    const shortHash=(await pool.query('SELECT password_hash FROM staff_users WHERE username=$1',['cli.eight'])).rows[0].password_hash;
    assert.equal(await verifyPassword('Test123!',shortHash),true);
  }finally{
    if(instance)await instance.app.close();await pool.end();if(!/^csi_username_[a-f0-9]{32}$/.test(schema))throw new Error('Unsafe fixture schema');await owner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await owner.end();
    if(!directory.startsWith(path.resolve('.local/application-tests')+path.sep)||path.basename(directory)!==schema)throw new Error('Unsafe fixture directory');await rm(directory,{recursive:true,force:true});
  }
});
