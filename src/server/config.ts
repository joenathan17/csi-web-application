import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export interface AppConfig {
  production: boolean; host: string; port: number; basePath: string; publicBaseUrl: string;
  databaseUrl: string; encryptionKey: Buffer; storageDriver:'local'|'iod'; emailDriver:'local'|'iod';
  storageDirectory: string; emailDirectory: string; iodBaseUrl: string;
  iodBridgeToken: string; iodAppCode: string; iodAppSecret: string;
  iodUploadIdPath: string; iodNestedPaths: boolean; pdfFontPath: string;
}
export function loadConfig(): AppConfig {
  const production = process.env.NODE_ENV === 'production';
  const basePath = (process.env.BASE_PATH ?? '/CSI').replace(/\/$/,'');
  if (!/^\/[A-Za-z0-9_-]+$/.test(basePath)) throw new Error('BASE_PATH must be one URL path segment');
  const publicBaseUrl = process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:3000${basePath}/`;
  const url = new URL(publicBaseUrl);
  if (url.pathname !== `${basePath}/` || url.search || url.hash || !['https:','http:'].includes(url.protocol) || (production && url.protocol !== 'https:')) throw new Error('PUBLIC_BASE_URL must match BASE_PATH and use HTTPS in production');
  const keyFile = path.resolve('.local/app-encryption-key');
  let key = process.env.APP_ENCRYPTION_KEY;
  if (!key && !production) {
    mkdirSync(path.dirname(keyFile), { recursive:true });
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('base64'), { mode:0o600, flag:'wx' });
    key = readFileSync(keyFile,'utf8').trim();
  }
  const encryptionKey = Buffer.from(key ?? '', 'base64');
  if (encryptionKey.length !== 32) throw new Error('APP_ENCRYPTION_KEY must contain 32 base64-encoded bytes');
  const storageDriver = process.env.STORAGE_DRIVER ?? 'local';
  const emailDriver = process.env.EMAIL_DRIVER ?? 'local';
  if (!['local','iod'].includes(storageDriver) || !['local','iod'].includes(emailDriver)) throw new Error('Unknown integration driver');
  if (production && (storageDriver==='local' || emailDriver==='local')) throw new Error('Production requires configured IOD adapters; local development delivery is disabled');
  const iodBridgeToken = process.env.IOD_BRIDGE_TOKEN ?? '';
  const iodAppCode = process.env.IOD_APP_CODE ?? '';
  const iodAppSecret = process.env.IOD_APP_SECRET ?? '';
  if ((storageDriver==='iod' || emailDriver==='iod') && (!iodBridgeToken || !iodAppCode || !iodAppSecret)) throw new Error('IOD credentials are required');
  if (storageDriver==='iod' && !process.env.IOD_UPLOAD_ID_PATH) throw new Error('Set IOD_UPLOAD_ID_PATH after confirming the upload response contract');
  if ((storageDriver==='iod'||emailDriver==='iod') && new URL(process.env.IOD_API_BASE_URL??'https://backend.indofoodinternational.com/iod-api-bridge').protocol!=='https:') throw new Error('IOD_API_BASE_URL must use HTTPS');
  const fonts = [process.env.PDF_FONT_PATH, 'C:/Windows/Fonts/arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'];
  const pdfFontPath = fonts.find((font):font is string => !!font && existsSync(font)) ?? '';
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  return {
    production,host:process.env.HOST ?? '127.0.0.1',port:Number(process.env.PORT ?? 3000),basePath,publicBaseUrl,databaseUrl,encryptionKey,
    storageDriver:storageDriver as 'local'|'iod',emailDriver:emailDriver as 'local'|'iod',
    storageDirectory:path.resolve(process.env.STORAGE_DIRECTORY ?? '.local/files'),emailDirectory:path.resolve(process.env.EMAIL_DIRECTORY ?? '.local/mail'),
    iodBaseUrl:(process.env.IOD_API_BASE_URL ?? 'https://backend.indofoodinternational.com/iod-api-bridge').replace(/\/$/,''),
    iodBridgeToken,iodAppCode,iodAppSecret,iodUploadIdPath:process.env.IOD_UPLOAD_ID_PATH ?? '',iodNestedPaths:process.env.IOD_NESTED_PATHS==='true',pdfFontPath,
  };
}
