import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { AppConfig } from './config.ts';
import {renderShipmentPdf,type PdfSubmission} from './shipment-pdf.ts';

export interface EmailMessage { to:string; subject:string; text:string; purpose:'invitation'|'verification'; }
export interface StoredFile { fileId:string; filePath:string|null; size:number; sha256:string; smbStatus:'not_applicable'|'unknown' }
export class IntegrationError extends Error {
  code:string; uncertain:boolean;
  constructor(code:string,uncertain=false) { super(code); this.code=code; this.uncertain=uncertain; }
}
const hash = (bytes:Buffer) => createHash('sha256').update(bytes).digest('hex');
export function scopedPath(root:string,relative:string):string {
  if (path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(part=>part==='..' || part==='.' || part==='')) throw new IntegrationError('UNSAFE_STORAGE_PATH');
  const result = path.resolve(root,relative);
  if (!result.startsWith(path.resolve(root)+path.sep)) throw new IntegrationError('UNSAFE_STORAGE_PATH');
  return result;
}
function bridgeHeaders(config:AppConfig):Record<string,string> {
  return { 'X-Bridge-Token':config.iodBridgeToken,'X-App-Code':config.iodAppCode,'X-App-Secret':config.iodAppSecret };
}
const UNREACHABLE_CODES = new Set(['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','EADDRNOTAVAIL']);
function isUnreachableError(error:unknown):boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {code?:unknown;cause?:unknown;errors?:unknown};
  if (typeof candidate.code === 'string' && UNREACHABLE_CODES.has(candidate.code)) return true;
  if (Array.isArray(candidate.errors) && candidate.errors.length > 0 && candidate.errors.every(isUnreachableError)) return true;
  return isUnreachableError(candidate.cause);
}
async function request(config:AppConfig,route:string,init:RequestInit,timeoutMs=20000):Promise<Response> {
  try {
    const response = await fetch(`${config.iodBaseUrl}${route}`,{ ...init,headers:{ ...bridgeHeaders(config),...init.headers },signal:AbortSignal.timeout(timeoutMs),redirect:'error' });
    if (!response.ok) throw new IntegrationError(`IOD_HTTP_${response.status}`,response.status>=500);
    return response;
  } catch(error) {
    if (error instanceof IntegrationError) throw error;
    if (isUnreachableError(error)) throw new IntegrationError('IOD_UNREACHABLE',false);
    throw new IntegrationError('IOD_OUTCOME_UNKNOWN',true);
  }
}
export function createIntegrations(config:AppConfig) {
  return {
    async sendEmail(id:string,message:EmailMessage):Promise<void> {
      if(config.emailDriver==='disabled')throw new IntegrationError('EMAIL_NOT_CONFIGURED');
      if (config.emailDriver==='local') {
        await mkdir(config.emailDirectory,{ recursive:true });
        await writeFile(scopedPath(config.emailDirectory,`${id}.json`),JSON.stringify({ id,createdAt:new Date().toISOString(),...message }),{ mode:0o600 });
        return;
      }
      // Confirmed against the published SendMailRequestDto; allow 60s for slow SMTP handoffs.
      const response=await request(config,'/api/v1/mail/send',{ method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:[message.to],subject:message.subject,body:message.text,isHtml:false}) },60000);
      let result:{success?:boolean};
      try { result=await response.json() as {success?:boolean}; } catch { throw new IntegrationError('IOD_EMAIL_RESPONSE_UNKNOWN',true); }
      if(result.success!==true) throw new IntegrationError('IOD_EMAIL_OUTCOME_UNKNOWN',true);
    },
    async storePdf(submissionId:string,folder:string,bytes:Buffer):Promise<StoredFile> {
      if (bytes.length>10*1024*1024) throw new IntegrationError('PDF_SIZE_EXCEEDED');
      if (bytes.subarray(0,5).toString()!=='%PDF-') throw new IntegrationError('INVALID_PDF');
      if (!/^[a-zA-Z0-9_-]+$/.test(folder) || !/^[0-9a-f-]{36}$/.test(submissionId)) throw new IntegrationError('UNSAFE_STORAGE_PATH');
      const sha256=hash(bytes);
      if (config.storageDriver==='local'||config.storageDriver==='filesystem') {
        const filePath=`csi/${folder}/${submissionId}.pdf`;
        const target=scopedPath(config.storageDirectory,filePath);
        await mkdir(path.dirname(target),{recursive:true});
        const temporary=target+`.${randomUUID()}.tmp`;
        try { await writeFile(temporary,bytes,{mode:0o600}); await rename(temporary,target); }
        finally { await rm(temporary,{force:true}); }
        return { fileId:submissionId,filePath,size:bytes.length,sha256,smbStatus:'not_applicable' };
      }
      const form=new FormData();
      form.set('file',new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),`${submissionId}.pdf`);
      const subDir=config.iodNestedPaths?`csi/${folder}`:'csi';
      const response=await request(config,`/api/v1/files/upload?subDir=${encodeURIComponent(subDir)}`,{method:'POST',body:form},30000);
      let data:unknown;
      try { data=await response.json(); } catch { throw new IntegrationError('IOD_UPLOAD_RESPONSE_UNKNOWN',true); }
      if(!data||typeof data!=='object'||(data as {success?:boolean}).success!==true)throw new IntegrationError('IOD_UPLOAD_NOT_ACCEPTED',true);
      for (const key of config.iodUploadIdPath.split('.')) data=data && typeof data==='object'?(data as Record<string,unknown>)[key]:undefined;
      if (typeof data!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) throw new IntegrationError('IOD_FILE_ID_UNCONFIRMED',true);
      return {fileId:data,filePath:null,size:bytes.length,sha256,smbStatus:'unknown'};
    },
    async readPdf(file:{storage_driver:string;file_path:string|null;file_id:string}):Promise<Buffer> {
      if ((file.storage_driver==='local'||file.storage_driver==='filesystem') && file.file_path) return readFile(scopedPath(config.storageDirectory,file.file_path));
      const response=await request(config,`/api/v1/files/stream/${encodeURIComponent(file.file_id)}`,{method:'GET'},30000);
      const size=Number(response.headers.get('content-length'));
      if (size>10*1024*1024) throw new IntegrationError('PDF_SIZE_EXCEEDED');
      const chunks:Uint8Array[]=[]; let total=0;
      if (!response.body) throw new IntegrationError('INVALID_PDF');
      for await (const chunk of response.body) { total+=chunk.length; if (total>10*1024*1024) { await response.body.cancel().catch(()=>{}); throw new IntegrationError('PDF_SIZE_EXCEEDED'); } chunks.push(chunk); }
      const bytes=Buffer.concat(chunks);
      if(bytes.subarray(0,5).toString()!=='%PDF-') throw new IntegrationError('INVALID_PDF');
      return bytes;
    },
    async deletePdf(file:{storage_driver:string;file_path:string|null;file_id:string}):Promise<void> {
      if((file.storage_driver==='local'||file.storage_driver==='filesystem') && file.file_path) { await rm(scopedPath(config.storageDirectory,file.file_path),{force:true}); return; }
      let response:Response;
      try{response=await request(config,`/api/v1/files/${encodeURIComponent(file.file_id)}?permanent=true`,{method:'DELETE'});}
      catch(error){if(error instanceof IntegrationError && error.code==='IOD_HTTP_404')return;throw error;}
      // The bridge reports the outcome in `success`; repeating an unconfirmed delete is safe because 404 counts as deleted.
      let result:unknown;
      try{result=await response.json();}catch{throw new IntegrationError('IOD_DELETE_UNCONFIRMED',true);}
      if((result as {success?:unknown}|null)?.success!==true)throw new IntegrationError('IOD_DELETE_UNCONFIRMED',true);
    },
  };
}
export async function renderPdf(config:AppConfig,submission:PdfSubmission):Promise<Buffer> {
  if(submission.form_snapshot.layout==='shipment-instruction-1'||submission.form_snapshot.layout==='shipment-instruction-2')return renderShipmentPdf(config,submission);
  const document=new PDFDocument({size:'A4',margin:48,bufferPages:true,info:{Title:`CSI ${submission.reference}`,Author:'Logistics'}});
  const chunks:Buffer[]=[];
  const done=new Promise<Buffer>((resolve,reject)=>{document.on('data',chunk=>chunks.push(chunk as Buffer));document.on('end',()=>resolve(Buffer.concat(chunks)));document.on('error',reject);});
  if(config.pdfFontPath) document.font(config.pdfFontPath);
  document.fontSize(10).fillColor('#53718c').text('INDOFOOD INTERNATIONAL  /  LOGISTICS');
  document.moveDown().fontSize(24).fillColor('#152f4d').text('Customer Shipping Information');
  document.moveDown(0.5).fontSize(10).fillColor('#53657a').text(`${submission.reference}   |   Version ${submission.version}`);
  document.text(`Received ${new Date(submission.submitted_at).toISOString()} (UTC)`);
  document.moveDown().fontSize(9).text('Provisional sample template. Submitted values are preserved for this version.');
  let section='';
  for(const field of submission.form_snapshot.fields) {
    if(document.y>700) document.addPage();
    if(field.section!==section) { section=field.section; document.moveDown().fontSize(14).fillColor('#152f4d').text(section); document.moveDown(0.4); }
    document.fontSize(9).fillColor('#53657a').text(field.label);
    const value=submission.answers[field.key];
    document.fontSize(11).fillColor('#152f4d').text(typeof value==='boolean'?(value?'Confirmed':'Not confirmed'):String(value||'—'),{lineGap:3});
    document.moveDown(0.6);
  }
  document.end(); return done;
}
