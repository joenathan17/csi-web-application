import { randomBytes,randomUUID } from 'node:crypto';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { z } from 'zod';
import { hashPassword } from '../src/server/security.ts';
import { usernameSchema } from '../src/server/usernames.ts';
import { PASSWORD_MIN_LENGTH,PASSWORD_MAX_LENGTH } from '../src/shared/access.ts';

const args=process.argv.slice(2);
const argument=name=>args[args.indexOf(name)+1];
const bootstrap=!args.includes('--username')&&!args.includes('--email');
if(!bootstrap&&(!args.includes('--username')||!args.includes('--email')))throw new Error('Supply both --username and --email for a new staff account');
const username=usernameSchema.parse(args.includes('--username')?argument('--username'):'admin');
const email=z.email().parse(args.includes('--email')?argument('--email'):'admin@csi.local').toLowerCase();
const displayName=args.includes('--name')?argument('--name'):'CSI Administrator';
const role=z.enum(['admin','logistics','approver','viewer']).parse(args.includes('--role')?argument('--role'):'admin');
const output=args.includes('--credentials-file')?path.resolve(argument('--credentials-file')):null;
if(output && !output.startsWith(path.resolve('.local')+path.sep))throw new Error('Credentials files must stay inside ignored .local storage');
const password=process.env.CSI_NEW_USER_PASSWORD??(output?randomBytes(18).toString('base64url'):null);
if(!password || password.length<PASSWORD_MIN_LENGTH || password.length>PASSWORD_MAX_LENGTH)throw new Error(`Supply an ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} character CSI_NEW_USER_PASSWORD or provide --credentials-file under .local`);
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try{
  const existing=(await pool.query('SELECT username,email FROM staff_users WHERE username=$1 OR email=$2',[username,email])).rows;
  if(existing.length){
    const account=existing.find(account=>account.email===email);
    if(existing.length!==1||!account||(!bootstrap&&account.username!==username))throw new Error('The username or email already belongs to a different staff account');
    if(output){
      let saved;try{saved=await readFile(output,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
      if(saved?.split(/\r?\n/).includes(`Email: ${account.email}`)){
        const updated=/^Username: .*$/m.test(saved)?saved.replace(/^Username: .*$/m,`Username: ${account.username}`):saved.replace(/^Email: /m,`Username: ${account.username}\nEmail: `);
        if(updated!==saved)await writeFile(output,updated,{mode:0o600});
      }
    }
    console.log('Staff account already exists; its password was preserved.');
  }
  else{
    const hash=await hashPassword(password);
    if(output){await mkdir(path.dirname(output),{recursive:true});await writeFile(output,`CSI staff login\n\nURL: ${process.env.PUBLIC_BASE_URL??'http://127.0.0.1:3000/CSI/'}\nUsername: ${username}\nEmail: ${email}\nPassword: ${password}\n\nChange the password through your account menu after signing in.\n`,{mode:0o600,flag:'wx'});}
    await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),username,email,displayName,hash,role]);
    console.log(output?'Staff account created. Credentials were saved privately; no password was printed.':'Staff account created using the supplied password.');
  }
}finally{await pool.end();}
