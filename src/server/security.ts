import { createHash, randomBytes, scrypt, timingSafeEqual, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
export const MAX_CONCURRENT_SCRYPT = 3;
export const MAX_QUEUED_SCRYPT = 16;
let activeScrypt = 0;
const scryptQueue: (() => void)[] = [];
async function withScryptSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeScrypt >= MAX_CONCURRENT_SCRYPT) {
    if (scryptQueue.length >= MAX_QUEUED_SCRYPT) {
      throw new AppError(503, 'AUTH_BUSY', 'Authentication is busy. Please wait a moment and try again.');
    }
    await new Promise<void>(resolve => scryptQueue.push(resolve));
  }
  activeScrypt++;
  try { return await work(); }
  finally {
    activeScrypt--;
    scryptQueue.shift()?.();
  }
}
const scryptAsync = (password:string,salt:string):Promise<Buffer> => withScryptSlot(() => new Promise((resolve,reject)=>scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(key))));
export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value:string) => createHash('sha256').update(value).digest('hex');
export async function hashPassword(password:string):Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password,salt);
  return `scrypt$32768$${salt}$${hash.toString('hex')}`;
}
export async function verifyPassword(password:string,stored:string):Promise<boolean> {
  const [algorithm,cost,salt,encoded] = stored.split('$');
  if (algorithm!=='scrypt' || cost!=='32768' || !salt || !encoded) return false;
  const hash = await scryptAsync(password,salt);
  const expected = Buffer.from(encoded,'hex');
  return expected.length===hash.length && timingSafeEqual(hash,expected);
}
export function encrypt(value:unknown,key:Buffer):string {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm',key,iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64');
}
export function decrypt<T>(value:string,key:Buffer):T {
  const bytes = Buffer.from(value,'base64'); const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8')) as T;
}
export const otpDigest = (invitationId:string,code:string,key:Buffer) => createHmac('sha256',key).update(`${invitationId}:${code}`).digest('hex');
export class AppError extends Error {
  statusCode:number; code:string;
  constructor(statusCode:number,code:string,message:string) { super(message); this.statusCode=statusCode; this.code=code; }
}
export const sessionEnded = () => new AppError(410,'SESSION_ENDED','Your secure session has ended. Reopen the link from your invitation to continue.');
export const invalidLink = () => new AppError(410,'LINK_UNAVAILABLE','This invitation is unavailable. Please ask Logistics for a new link.');
