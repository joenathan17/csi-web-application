import type { FastifyRequest,FastifyReply } from 'fastify';
import type { PoolClient } from 'pg';
import type { Database } from './database.ts';
import type { AppConfig } from './config.ts';
import { AppError,digest,invalidLink,sessionEnded } from './security.ts';
import { ROLE_PERMISSIONS,type StaffUser,type Permission } from '../shared/form.ts';

export const userView=(row:Record<string,any>):StaffUser=>({id:row.id,username:row.username,email:row.email,displayName:row.display_name,role:row.role});
export function checkOrigin(request:FastifyRequest,config:AppConfig):void {
  const expected=new URL(config.publicBaseUrl).origin;
  if(request.headers.origin && request.headers.origin!==expected) throw new AppError(403,'ORIGIN_REJECTED','This request is not allowed.');
  if(request.headers['sec-fetch-site']==='cross-site') throw new AppError(403,'ORIGIN_REJECTED','This request is not allowed.');
  if(!request.headers.origin && request.headers.referer) {
    let refererOrigin='';
    try{refererOrigin=new URL(String(request.headers.referer)).origin;}catch{}
    if(refererOrigin!==expected) throw new AppError(403,'ORIGIN_REJECTED','This request is not allowed.');
  }
}
export const cookieOptions=(config:AppConfig)=>({path:`${config.basePath}/`,httpOnly:true,sameSite:'lax' as const,secure:config.production});
export function setSessionCookie(reply:FastifyReply,config:AppConfig,name:string,value:string,seconds:number):void {
  reply.setCookie(name,value,{...cookieOptions(config),maxAge:seconds});
}
export function createAccess(database:Database,config:AppConfig) {
  return {
    async staff(request:FastifyRequest,permission:Permission='read') {
      const token=request.cookies.csi_staff;
      if(!token || !/^[a-zA-Z0-9_-]{40,100}$/.test(token)) throw new AppError(401,'SIGN_IN_REQUIRED','Please sign in to continue.');
      const row=(await database.query(`SELECT u.*,s.id session_id,s.csrf_token FROM staff_sessions s JOIN staff_users u ON u.id=s.user_id WHERE s.secret_hash=$1 AND s.expires_at>now() AND u.active`,[digest(token)])).rows[0];
      if(!row) throw new AppError(401,'SIGN_IN_REQUIRED','Your session has expired. Please sign in again.');
      const user=userView(row);
      if(!ROLE_PERMISSIONS[user.role].includes(permission)) throw new AppError(403,'PERMISSION_DENIED','Your role does not allow this action.');
      if(!['GET','HEAD','OPTIONS'].includes(request.method)) {
        checkOrigin(request,config);
        if(request.headers['x-csrf-token']!==row.csrf_token) throw new AppError(403,'CSRF_REJECTED','Refresh the page and try again.');
      }
      return {user,sessionId:row.session_id as string,csrf:row.csrf_token as string};
    },
    async publicSession(request:FastifyRequest,client:Pick<PoolClient,'query'>=database,verified=false) {
      const token=request.cookies.csi_public;
      if(!token || !/^[a-zA-Z0-9_-]{40,100}$/.test(token)) throw sessionEnded();
      const row=(await client.query(`SELECT ps.*,i.distributor_id,i.state,i.expires_at invitation_expires,i.email,
        i.form_version,d.status distributor_status,d.deleted_at FROM public_sessions ps JOIN invitations i ON i.id=ps.invitation_id
        JOIN distributors d ON d.id=i.distributor_id WHERE ps.secret_hash=$1 AND ps.expires_at>now()`,[digest(token)])).rows[0];
      if(!row) throw sessionEnded();
      if(row.distributor_status!=='active' || row.deleted_at || new Date(row.invitation_expires)<=new Date()) throw invalidLink();
      if(verified && !row.verified_at) throw new AppError(403,'VERIFICATION_REQUIRED','Verify your email before opening the form.');
      if(!['GET','HEAD','OPTIONS'].includes(request.method)) {
        checkOrigin(request,config);
        if(request.headers['x-csrf-token']!==row.csrf_token) throw new AppError(403,'CSRF_REJECTED','Reopen the invitation and try again.');
      }
      return row;
    },
  };
}
