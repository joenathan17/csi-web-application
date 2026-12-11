import { z } from 'zod';

export const LEGACY_FORM_VERSION = 'sample-1';
export const legacyCsiFormSchema = z.object({
  companyName: z.string().trim().min(2, 'Enter the company name').max(180),
  country: z.string().trim().min(2, 'Enter the country').max(100),
  address: z.string().trim().min(5, 'Enter a complete shipping address').max(1000),
  picName: z.string().trim().min(2, 'Enter the contact name').max(150),
  picEmail: z.email().max(254).transform(value => value.toLowerCase()),
  picPhone: z.string().trim().min(5, 'Enter an international phone number').max(50),
  portOfDischarge: z.string().trim().min(2, 'Enter the port of discharge').max(180),
  incoterm: z.enum(['FOB','CIF','CFR','EXW','FCA','DAP','DDP']),
  shippingInstructions: z.string().trim().max(3000).default(''),
  confirmed: z.literal(true, { error: 'Confirm that the information is accurate' }),
}).strict();
export type LegacyCsiAnswers = z.infer<typeof legacyCsiFormSchema>;
export interface LegacyFormField { key: keyof LegacyCsiAnswers; label: string; section: string; type: 'text'|'email'|'tel'|'textarea'|'select'|'checkbox'; required: boolean; maxLength?: number; options?: readonly string[]; readOnly?: boolean }
export const LEGACY_FORM_FIELDS: readonly LegacyFormField[] = [
  { key:'companyName',label:'Registered company name',section:'Company information',type:'text',required:true,maxLength:180 },
  { key:'country',label:'Country',section:'Company information',type:'text',required:true,maxLength:100 },
  { key:'address',label:'Shipping address',section:'Company information',type:'textarea',required:true,maxLength:1000 },
  { key:'picName',label:'Contact person',section:'Contact details',type:'text',required:true,maxLength:150 },
  { key:'picEmail',label:'Verified email address',section:'Contact details',type:'email',required:true,readOnly:true },
  { key:'picPhone',label:'Phone number (with country code)',section:'Contact details',type:'tel',required:true,maxLength:50 },
  { key:'portOfDischarge',label:'Port of discharge',section:'Shipping details',type:'text',required:true,maxLength:180 },
  { key:'incoterm',label:'Preferred Incoterm',section:'Shipping details',type:'select',required:true,options:['FOB','CIF','CFR','EXW','FCA','DAP','DDP'] },
  { key:'shippingInstructions',label:'Additional shipping instructions',section:'Shipping details',type:'textarea',required:false,maxLength:3000 },
  { key:'confirmed',label:'I confirm that this shipping information is accurate.',section:'Confirmation',type:'checkbox',required:true },
];
export const LEGACY_FORM_SNAPSHOT = { version: LEGACY_FORM_VERSION, title: 'Customer Shipping Information', sample: true, fields: LEGACY_FORM_FIELDS };
export { ROLES,ROLE_PERMISSIONS,type Role,type StaffUser,type Permission } from './access.ts';
