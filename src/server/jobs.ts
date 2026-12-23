import { randomUUID, createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Logger } from 'pino';
import type { AppConfig } from './config.ts';
import type { Database } from './database.ts';
import { encrypt,decrypt } from './security.ts';
import { createIntegrations,renderPdf,IntegrationError,type EmailMessage } from './integrations.ts';

export async function queueEmail(client:PoolClient,config:AppConfig,sourceId:string,distributorId:string,message:EmailMessage,deduplicationKey= randomUUID()):Promise<void> {
  await client.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key,encrypted_payload)
    VALUES($1,'email',$2,$3,$4,$5) ON CONFLICT(deduplication_key) DO NOTHING`,[randomUUID(),sourceId,distributorId,deduplicationKey,encrypt(message,config.encryptionKey)]);
}
export function createWorker(database:Database,config:AppConfig,logger:Logger) {
  const integrations=createIntegrations(config);
  let timer:ReturnType<typeof setInterval>|undefined; let running=false; let lastRecovery=0;
  async function runOnce():Promise<boolean> {
    if(running) return false; running=true;
    try {
      if(Date.now()-lastRecovery>60000) {
        // Repeat recovery: a job interrupted just before restart may not yet be stale at startup.
        await database.query(`UPDATE outbox_jobs SET status=CASE WHEN (kind='pdf' AND $1 IN ('local','filesystem')) OR (kind='email' AND $2='local') THEN 'queued' ELSE 'uncertain' END,error_code='WORKER_INTERRUPTED' WHERE status='processing' AND started_at<now()-interval '5 minutes'`,[config.storageDriver,config.emailDriver]);
        // Every pass, not only after a recovery: an earlier document status write may have failed.
        await database.query(`UPDATE generated_documents p SET status=j.status,error_code=j.error_code,updated_at=now() FROM outbox_jobs j WHERE j.source_id=p.submission_id AND j.kind='pdf' AND j.status IN ('queued','uncertain','failed') AND p.status IN ('queued','processing') AND p.status<>j.status`);
        await Promise.all([
          database.query('DELETE FROM staff_sessions WHERE expires_at<now()'),
          database.query('DELETE FROM public_sessions WHERE expires_at<now()'),
        ]);
        lastRecovery=Date.now();
      }
      const job=(await database.query(`WITH next_job AS (
        SELECT j.id FROM outbox_jobs j LEFT JOIN distributors d ON d.id=j.distributor_id
        WHERE j.status='queued' AND j.next_attempt_at<=now() AND (j.distributor_id IS NULL OR d.deleted_at IS NULL)
        ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1
      ) UPDATE outbox_jobs j SET status='processing',attempts=j.attempts+1,started_at=now()
      FROM next_job WHERE j.id=next_job.id RETURNING j.*`)).rows[0];
      if(!job) return false;
      const remote=job.kind==='email'?config.emailDriver!=='local':config.storageDriver==='iod';
      let written=false,fileId:string|undefined;
      try {
        if(job.kind==='email') {
          const message=decrypt<EmailMessage>(job.encrypted_payload,config.encryptionKey);
          const eligible=(await database.query(`SELECT 1 FROM invitations i JOIN distributors d ON d.id=i.distributor_id WHERE i.id=$1 AND i.state='active' AND i.expires_at>now() AND d.status='active' AND d.deleted_at IS NULL
            AND ($2<>'verification' OR (i.otp_hash IS NOT NULL AND i.otp_expires_at>now() AND NOT EXISTS(SELECT 1 FROM outbox_jobs j WHERE j.id=$3 AND j.created_at<i.otp_sent_at)))`,[job.source_id,message.purpose,job.id])).rowCount;
          if(!eligible){await database.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE id=$1`,[job.id]);return true;}
          await integrations.sendEmail(job.id,message);written=true;
        } else {
          const submission=(await database.query(`SELECT s.*,d.storage_folder FROM csi_submissions s JOIN distributors d ON d.id=s.distributor_id WHERE s.id=$1 AND d.deleted_at IS NULL`,[job.source_id])).rows[0];
          if(!submission) { await database.query(`UPDATE outbox_jobs SET status='cancelled',encrypted_payload=NULL WHERE id=$1`,[job.id]); return true; }
          const bytes=await renderPdf(config,submission);
          await database.query(`UPDATE generated_documents SET status='processing',sha256=$2,size_bytes=$3,updated_at=now() WHERE submission_id=$1`,[submission.id,createHash('sha256').update(bytes).digest('hex'),bytes.length]);
          const stored=await integrations.storePdf(submission.id,submission.storage_folder,bytes);written=true;fileId=stored.fileId;
          await database.query(`UPDATE generated_documents SET status='stored',storage_driver=$2,file_id=$3,file_path=$4,size_bytes=$5,sha256=$6,smb_status=$7,error_code=NULL,updated_at=now() WHERE submission_id=$1`,[submission.id,config.storageDriver,stored.fileId,stored.filePath,stored.size,stored.sha256,stored.smbStatus]);
        }
        await database.query(`UPDATE outbox_jobs SET status='completed',completed_at=now(),error_code=NULL,encrypted_payload=NULL WHERE id=$1`,[job.id]);
        logger.info({event:'job.completed',jobId:job.id,sourceId:job.source_id,kind:job.kind},'Background work completed');
      } catch(error) {
        // The provider already accepted this work; repeating it would send or upload a second copy.
        const unrecorded=remote&&written;
        const code=unrecorded?'RESULT_NOT_RECORDED':error instanceof IntegrationError?error.code:'PROCESSING_FAILED';
        const uncertain=unrecorded||(error instanceof IntegrationError && error.uncertain);
        const retry=!uncertain && (!remote || code==='IOD_UNREACHABLE') && job.attempts<5;
        const state=uncertain?'uncertain':retry?'queued':'failed';
        await database.query(`UPDATE outbox_jobs SET status=$2,error_code=$3,next_attempt_at=now()+($4*interval '1 second') WHERE id=$1`,[job.id,state,code,Math.min(3600,15*2**(job.attempts-1))]);
        if(job.kind==='pdf') await database.query(`UPDATE generated_documents SET status=$2,error_code=$3,updated_at=now() WHERE submission_id=$1`,[job.source_id,uncertain?'uncertain':retry?'queued':'failed',code]);
        logger.error({event:'job.failed',jobId:job.id,failureCode:code,...(unrecorded&&fileId?{storedFileId:fileId}:{})},'Background work needs attention');
      }
      return true;
    } finally { running=false; }
  }
  return {
    runOnce,
    async start() {
      timer=setInterval(()=>{void runOnce().catch(error=>logger.error({err:error,event:'worker.failed'},'Worker polling failed'));},1500);
      timer.unref();
    },
    async stop() { if(timer)clearInterval(timer); while(running) await new Promise(resolve=>setTimeout(resolve,20)); },
  };
}
