#!/usr/bin/env python3
"""Provision CSI-specific accounts/config on the inspected Ubuntu VPS; no shared service changes."""
import argparse
import base64
import grp
import os
from pathlib import Path
import pwd
import secrets
import subprocess
from urllib.parse import quote, urlsplit

parser=argparse.ArgumentParser()
parser.add_argument('--public-url',required=True)
parser.add_argument('--email-driver',required=True,choices=['disabled'])
args=parser.parse_args()
url=urlsplit(args.public_url)
if os.geteuid()!=0 or url.scheme!='https' or url.path!='/CSI/' or url.username or url.query or url.fragment:
    raise SystemExit('Root and an HTTPS /CSI/ public URL are required')
root=Path('/opt/apps/csi');config=Path('/etc/apps/csi')
if (config/'app.env').exists():raise SystemExit('CSI is already provisioned; existing credentials were preserved')
def sql(statement,database='postgres'):
    result=subprocess.run(['runuser','-u','postgres','--','psql','-X','-q','-v','ON_ERROR_STOP=1','-d',database],input=statement,text=True,capture_output=True)
    if result.returncode:raise SystemExit('Database provisioning failed; inspect PostgreSQL diagnostics privately')
check=subprocess.run(['runuser','-u','postgres','--','psql','-X','-Atc',"SELECT datname FROM pg_database WHERE datname IN ('csi','csi_verify');"],text=True,capture_output=True,check=True)
if check.stdout.strip():raise SystemExit('A CSI database already exists without its config; inspect before proceeding')
check=subprocess.run(['runuser','-u','postgres','--','psql','-X','-Atc',"SELECT rolname FROM pg_roles WHERE rolname IN ('csi','csi_owner','csi_verify_owner');"],text=True,capture_output=True,check=True)
if check.stdout.strip():raise SystemExit('A CSI database role already exists; inspect before proceeding')
try:pwd.getpwnam('csi')
except KeyError:subprocess.run(['useradd','--system','--home-dir',str(root),'--shell','/usr/sbin/nologin','csi'],check=True)
gid=grp.getgrnam('csi').gr_gid;uid=pwd.getpwnam('csi').pw_uid
# Releases are built and tested as a separate account that the running service is not.
try:pwd.getpwnam('csi-deploy')
except KeyError:subprocess.run(['useradd','--system','--user-group','--no-create-home','--home-dir',str(root/'build-cache'),'--shell','/usr/sbin/nologin','csi-deploy'],check=True)
deploy=pwd.getpwnam('csi-deploy')
for directory in [root/'data',root/'data/files',root/'data/mail']:
    directory.mkdir(parents=True,exist_ok=True);os.chown(directory,uid,gid);directory.chmod(0o750)
for directory in [root/'build-cache',root/'build-cache/npm']:
    directory.mkdir(parents=True,exist_ok=True);os.chown(directory,deploy.pw_uid,deploy.pw_gid);directory.chmod(0o750)
for directory in [config,root/'backups']:
    directory.mkdir(parents=True,exist_ok=True);directory.chmod(0o750);os.chown(directory,0,gid)
owner_password=secrets.token_urlsafe(36);verify_password=secrets.token_urlsafe(36);runtime_password=secrets.token_urlsafe(36)
sql(f"CREATE ROLE csi_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '{owner_password}';\nCREATE ROLE csi_verify_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '{verify_password}';\nCREATE ROLE csi LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '{runtime_password}';\nCREATE DATABASE csi OWNER csi_owner;\nCREATE DATABASE csi_verify OWNER csi_verify_owner;")
for database,owner in [('csi','csi_owner'),('csi_verify','csi_verify_owner')]:
    sql("REVOKE ALL ON DATABASE "+database+" FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC;",database)
sql("GRANT CONNECT,TEMPORARY ON DATABASE csi TO csi; GRANT USAGE ON SCHEMA public TO csi; ALTER DEFAULT PRIVILEGES FOR ROLE csi_owner IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO csi; ALTER DEFAULT PRIVILEGES FOR ROLE csi_owner IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO csi;",'csi')
def dsn(user,password,database):return f'postgresql://{user}:{quote(password,safe="")}@127.0.0.1:5432/{database}'
def write(name,text,mode=0o600):
    file=config/name
    descriptor=os.open(file,os.O_WRONLY|os.O_CREAT|os.O_EXCL,mode)
    with os.fdopen(descriptor,'w') as stream:stream.write(text)
    os.chown(file,0,gid);file.chmod(mode)
app={'NODE_ENV':'production','HOST':'127.0.0.1','PORT':'3002','BASE_PATH':'/CSI','PUBLIC_BASE_URL':args.public_url,'TRUST_PROXY':'loopback','LOG_LEVEL':'info','DATABASE_URL':dsn('csi',runtime_password,'csi'),'APP_ENCRYPTION_KEY':base64.b64encode(secrets.token_bytes(32)).decode(),'STORAGE_DRIVER':'filesystem','STORAGE_DIRECTORY':str(root/'data/files'),'EMAIL_DRIVER':args.email_driver,'EMAIL_DIRECTORY':str(root/'data/mail'),'PDF_FONT_PATH':'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','IOD_UPLOAD_ID_PATH':'data.fileId','IOD_NESTED_PATHS':'true'}
write('app.env',''.join(f'{key}={value}\n' for key,value in app.items()),0o640)
write('migration.env','DATABASE_URL='+dsn('csi_owner',owner_password,'csi')+'\n')
write('verify.env','NODE_ENV=development\nDATABASE_URL='+dsn('csi_verify_owner',verify_password,'csi_verify')+'\nSTORAGE_DRIVER=local\nEMAIL_DRIVER=local\nAPP_ENCRYPTION_KEY='+base64.b64encode(secrets.token_bytes(32)).decode()+'\n')
print('CSI service account, isolated databases/roles, private storage, and protected configuration created. No passwords printed.')
