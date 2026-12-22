import type { PoolClient } from 'pg';
import type { Database } from './database.ts';
import type { StaffUser } from '../shared/access.ts';
import { AppError } from './security.ts';
import { recordAudit } from './audit.ts';

export const MAX_DISTRIBUTOR_NUMBER=Number.MAX_SAFE_INTEGER;
const format=(value:number|string)=>String(value).padStart(3,'0');

export async function numberingStatus(database:Pick<Database,'query'>) {
  const row=(await database.query(`SELECT last_issued,initialized_at,
    (SELECT COALESCE(max(number),0) FROM distributor_number_reservations) highest_recorded
    FROM distributor_numbering WHERE singleton`)).rows[0];
  const lastIssued=row.last_issued===null?null:Number(row.last_issued);
  return {configured:lastIssued!==null,lastIssued,nextCode:lastIssued!==null&&lastIssued<MAX_DISTRIBUTOR_NUMBER?format(lastIssued+1):null,
    minimumLastNumber:Math.max(lastIssued??0,Number(row.highest_recorded)),initializedAt:row.initialized_at};
}

export async function initializeNumbering(client:PoolClient,lastNumber:number,user:StaffUser):Promise<void> {
  const row=(await client.query('SELECT last_issued FROM distributor_numbering WHERE singleton FOR UPDATE')).rows[0];
  const previous=row.last_issued===null?null:Number(row.last_issued);
  const maximum=Number((await client.query('SELECT COALESCE(max(number),0) highest FROM distributor_number_reservations')).rows[0].highest);
  const minimum=Math.max(previous??0,maximum);
  if(lastNumber<minimum)throw new AppError(409,'NUMBERING_BELOW_EXISTING',`The last number cannot be lower than ${minimum}, the highest number recorded by CSI.`);
  if(lastNumber===previous)return;
  await client.query('UPDATE distributor_numbering SET last_issued=$1,initialized_at=COALESCE(initialized_at,now()) WHERE singleton',[lastNumber]);
  await recordAudit(client,{actorKind:'staff',actorId:user.id,action:previous===null?'distributor.numbering_initialized':'distributor.numbering_advanced',entityType:'settings',entityId:'00000000-0000-4000-8000-000000000002',context:{previousLastNumber:previous??undefined,newLastNumber:lastNumber}});
}

/** The caller's business transaction owns allocation, reservation, and distributor creation. */
export async function allocateDistributorCode(client:PoolClient,distributorId:string,existingCode=''):Promise<string> {
  if(existingCode&&!/^\d+$/.test(existingCode))return existingCode;
  const row=(await client.query('SELECT last_issued FROM distributor_numbering WHERE singleton FOR UPDATE')).rows[0];
  let number:number;
  if(existingCode){
    number=Number(existingCode);
    if(!Number.isSafeInteger(number)||number<1)throw new AppError(400,'INVALID_DISTRIBUTOR_NUMBER','Distributor numbers must be positive whole numbers.');
  }else{
    if(row.last_issued===null)throw new AppError(409,'NUMBERING_NOT_CONFIGURED','Ask an administrator to enter the last distributor number from the existing app in Settings first.');
    if(Number(row.last_issued)>=MAX_DISTRIBUTOR_NUMBER)throw new AppError(409,'NUMBERING_EXHAUSTED','The distributor numbering limit has been reached. Contact support.');
    number=Number(row.last_issued)+1;
  }
  await client.query('INSERT INTO distributor_number_reservations(number,distributor_id) VALUES($1,$2)',[number,distributorId]);
  // Importing an existing higher number must also move an initialized counter forward.
  if(row.last_issued!==null)await client.query('UPDATE distributor_numbering SET last_issued=GREATEST(last_issued,$1) WHERE singleton',[number]);
  return format(number);
}
