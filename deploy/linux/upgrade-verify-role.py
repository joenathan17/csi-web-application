#!/usr/bin/env python3
"""Move database tests on an older CSI host off the production owner login (csi_owner)."""
import grp
import os
from pathlib import Path
import secrets
import subprocess
import time
from urllib.parse import quote

config=Path('/etc/apps/csi');verify=config/'verify.env'
if os.geteuid()!=0:raise SystemExit('Run as root')
lines=verify.read_text().splitlines()
current=[line for line in lines if line.startswith('DATABASE_URL=')]
if len(current)!=1:raise SystemExit('Expected one DATABASE_URL in verify.env; inspect it privately')
if current[0].startswith('DATABASE_URL=postgresql://csi_verify_owner:'):
    print('verify.env already uses csi_verify_owner; nothing changed.');raise SystemExit(0)

def psql(statement,database='postgres'):
    result=subprocess.run(['runuser','-u','postgres','--','psql','-X','-q','-At','-v','ON_ERROR_STOP=1','-d',database],input=statement,text=True,capture_output=True)
    if result.returncode:raise SystemExit('Database change failed; inspect PostgreSQL diagnostics privately, then run again')
    return result.stdout.strip()

password=secrets.token_urlsafe(36)
verb='ALTER' if psql("SELECT 1 FROM pg_roles WHERE rolname='csi_verify_owner';") else 'CREATE'
psql(f"{verb} ROLE csi_verify_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '{password}';")
owner=psql("SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='csi_verify';")
if owner and owner!='csi_verify_owner':
    # The old test database is kept under a new name; nothing is dropped.
    retired=f'csi_verify_retired_{int(time.time())}'
    psql(f'ALTER DATABASE csi_verify RENAME TO {retired};')
    print(f'Previous test database kept as {retired}; drop it after review.')
if owner!='csi_verify_owner':psql('CREATE DATABASE csi_verify OWNER csi_verify_owner;')
psql('REVOKE ALL ON DATABASE csi_verify FROM PUBLIC;')
psql('REVOKE ALL ON SCHEMA public FROM PUBLIC;','csi_verify')

url=f'DATABASE_URL=postgresql://csi_verify_owner:{quote(password,safe="")}@127.0.0.1:5432/csi_verify'
replacement=config/'verify.env.next'
replacement.unlink(missing_ok=True)
with os.fdopen(os.open(replacement,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as stream:
    stream.write(''.join((url if line.startswith('DATABASE_URL=') else line)+'\n' for line in lines))
os.chown(replacement,0,grp.getgrnam('csi').gr_gid)
os.replace(replacement,verify)
print('csi_verify_owner now runs database tests. No password printed.')
