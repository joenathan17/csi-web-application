import type {PoolClient} from 'pg';
import type {FormField} from '../shared/form.ts';

// SQL identifiers come exclusively from the version-controlled template, never request data.
export const shipmentColumn=(key:string)=>key.replace(/[A-Z]/g,letter=>`_${letter.toLowerCase()}`);
export async function saveShipmentDetails(client:PoolClient,submissionId:string,answers:Record<string,unknown>,fields:readonly FormField[]){
  const shipmentFields=fields.filter(field=>field.pdf!==false);
  const columns=shipmentFields.map(field=>shipmentColumn(field.key));
  const values=[submissionId,...shipmentFields.map(field=>answers[field.key]??null)];
  await client.query(`INSERT INTO csi_shipment_details(submission_id,${columns.join(',')}) VALUES(${values.map((_,index)=>`$${index+1}`).join(',')})`,values);
}
