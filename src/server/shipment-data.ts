import type {PoolClient} from 'pg';
import {FORM_FIELDS} from '../shared/form.ts';

// SQL identifiers come exclusively from the version-controlled template, never request data.
export const SHIPMENT_FIELDS=FORM_FIELDS.filter(field=>field.pdf!==false);
export const shipmentColumn=(key:string)=>key.replace(/[A-Z]/g,letter=>`_${letter.toLowerCase()}`);
export async function saveShipmentDetails(client:PoolClient,submissionId:string,answers:Record<string,unknown>){
  const columns=SHIPMENT_FIELDS.map(field=>shipmentColumn(field.key));
  const values=[submissionId,...SHIPMENT_FIELDS.map(field=>answers[field.key])];
  await client.query(`INSERT INTO csi_shipment_details(submission_id,${columns.join(',')}) VALUES(${values.map((_,index)=>`$${index+1}`).join(',')})`,values);
}
