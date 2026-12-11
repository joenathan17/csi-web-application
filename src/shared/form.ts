import {z} from 'zod';
import {legacyCsiFormSchema,LEGACY_FORM_SNAPSHOT} from './legacy-form.ts';

export const FORM_VERSION='csi-excel-1';
export interface FormField {
  key:string;label:string;section:string;type:'text'|'email'|'tel'|'textarea'|'select'|'checkbox'|'number'|'multiselect';
  required:boolean;maxLength?:number;options?:readonly string[];readOnly?:boolean;pdf?:boolean;
  visibleWhen?:{key:string;equals:string};
}
export const SHIPPING_DOCUMENTS=['Invoice','Packing List','Bill of Lading','Certificate of Origin','Health Certificate','Insurance Certificate','Halal Certificate','Certificate of Analysis','Ingredient List','Phytosanitary Certificate','Fumigation Certificate','Breakdown Invoice','Shipment Advice','Certificate of Conformity'] as const;
export const TEMPLATE_SECTIONS=['Bill to Party','Consignee (Name & Address)','1st Notify Party (Name & Address)','2nd Notify Party (Name & Address)','Ports & Final Destination','Nominated Shipping Line / Forwarder (Name & Address)','Recipient of Shipping Document (Name & Address)','Payment Term (T/T or L/C)','Pricing Term','Buyer Bank Information','Ocean Freight','Bill of Lading Requirement','Required Shipping Document','Shipping Mark','Other requirement please specify'] as const;
const text=(key:string,label:string,section:string,required=false,maxLength=250,type:FormField['type']='text'):FormField=>({key,label,section,required,maxLength,type});
const notify=(prefix:string,section:string):FormField[]=>[
  text(`${prefix}Name`,'Name',section,false,180),text(`${prefix}BuildingStreet`,'Building / Street Name',section,false,350),
  text(`${prefix}District`,'Village / Sub-district, District',section),text(`${prefix}CityState`,'City / Municipality, State / Province',section),text(`${prefix}PostalCountry`,'Postal Code, Country',section),
];
export const FORM_FIELDS:readonly FormField[]=[
  // App identity is independent of bill-to/consignee/document-recipient identities.
  {...text('companyName','Distributor name (app record)',TEMPLATE_SECTIONS[0],true,180),pdf:false},
  {...text('country','Distributor country (app record)',TEMPLATE_SECTIONS[0],true,100),pdf:false},
  {...text('picName','Verified PIC contact name',TEMPLATE_SECTIONS[0],true,150),pdf:false},
  {...text('picEmail','Verified email address',TEMPLATE_SECTIONS[0],true,254,'email'),readOnly:true,pdf:false},
  {...text('picPhone','PIC phone number',TEMPLATE_SECTIONS[0],false,50,'tel'),pdf:false},
  text('billToParty','Bill to Party (name & address)',TEMPLATE_SECTIONS[0],true,2000,'textarea'),
  text('consigneeName','Consignee Name',TEMPLATE_SECTIONS[1],true,180),
  text('consigneeBuildingStreet','Building / Street Name',TEMPLATE_SECTIONS[1],true,350),
  text('consigneeDistrict','Village / Sub-district, District',TEMPLATE_SECTIONS[1]),
  text('consigneeCityState','City / Municipality, State / Province',TEMPLATE_SECTIONS[1],true),
  text('consigneePostalCountry','Postal Code, Country',TEMPLATE_SECTIONS[1],true),
  ...notify('notify1',TEMPLATE_SECTIONS[2]),text('notify1Phone','Phone',TEMPLATE_SECTIONS[2],false,50,'tel'),
  ...notify('notify2',TEMPLATE_SECTIONS[3]),
  text('portOfLoading','Port Of Loading',TEMPLATE_SECTIONS[4],true,180),
  text('portOfDischarge','Port of Discharge (1)',TEMPLATE_SECTIONS[4],true,180),
  text('portOfDischarge2','Port of Discharge (2)',TEMPLATE_SECTIONS[4],false,180),
  text('finalDestination','Final Destination',TEMPLATE_SECTIONS[4],true),
  text('nominatedForwarder','Nominated Shipping Line / Forwarder (name & address)',TEMPLATE_SECTIONS[5],false,1500,'textarea'),
  text('recipientName','Name',TEMPLATE_SECTIONS[6],true,180),
  text('recipientAddress','Address',TEMPLATE_SECTIONS[6],true,1000,'textarea'),
  text('recipientContactPerson','Contact Person',TEMPLATE_SECTIONS[6],false,150),
  text('recipientEmail','E-mail',TEMPLATE_SECTIONS[6],false,254,'email'),
  text('recipientMobile','Mobile',TEMPLATE_SECTIONS[6],false,50,'tel'),text('recipientPhone','Phone',TEMPLATE_SECTIONS[6],false,50,'tel'),
  {key:'paymentTerm',label:'Payment Term',section:TEMPLATE_SECTIONS[7],type:'select',required:true,options:['T/T','L/C']},
  {key:'paymentDays',label:'T/T days after invoice date',section:TEMPLATE_SECTIONS[7],type:'number',required:true,visibleWhen:{key:'paymentTerm',equals:'T/T'}},
  {key:'pricingTerm',label:'Pricing Term',section:TEMPLATE_SECTIONS[8],type:'select',required:true,options:['Exwork','FOB','CNF','CIF']},
  text('buyerBankInformation','Buyer Bank Information',TEMPLATE_SECTIONS[9],false,1500,'textarea'),
  {key:'oceanFreight',label:'Ocean Freight',section:TEMPLATE_SECTIONS[10],type:'select',required:true,options:['Collect','Prepaid']},
  {key:'billOfLading',label:'Bill of Lading Requirement',section:TEMPLATE_SECTIONS[11],type:'select',required:true,options:['Original','Telex Release/Surrender','Seaway Bill']},
  {key:'shippingDocuments',label:'Required shipping documents',section:TEMPLATE_SECTIONS[12],type:'multiselect',required:false,options:SHIPPING_DOCUMENTS},
  text('additionalShippingDocuments','Other documents required',TEMPLATE_SECTIONS[12],false,1000,'textarea'),
  text('shippingMark','Shipping Mark',TEMPLATE_SECTIONS[13],false,1000,'textarea'),
  text('otherRequirements','Other requirement please specify',TEMPLATE_SECTIONS[14],false,3000,'textarea'),
  {key:'confirmed',label:'I confirm that this shipping information is accurate.',section:'Confirmation',type:'checkbox',required:true,pdf:false},
];
const shape:Record<string,z.ZodType>={};
for(const field of FORM_FIELDS){
  if(field.key==='confirmed')shape[field.key]=z.literal(true,{error:'Confirm that the information is accurate'});
  else if(field.type==='multiselect')shape[field.key]=z.array(z.enum(field.options as [string,...string[]])).max(field.options!.length).refine(values=>new Set(values).size===values.length,'Choose each document only once').default([]);
  else if(field.type==='number')shape[field.key]=z.number().int().min(0).max(3650).nullable().default(null);
  else if(field.type==='select')shape[field.key]=z.enum(field.options as [string,...string[]]);
  else{
    const value=z.string().trim().max(field.maxLength??250);
    shape[field.key]=field.type==='email'?(field.required?z.email().max(254):z.union([z.email().max(254),z.literal('')]).default('')):(field.required?value.min(1,`Enter ${field.label.toLowerCase()}`):value.default(''));
  }
}
export const csiFormSchema=z.object(shape).strict().superRefine((answers,context)=>{
  if(answers.paymentTerm==='T/T'&&answers.paymentDays===null)context.addIssue({code:'custom',path:['paymentDays'],message:'Enter the number of days after invoice date'});
  if(answers.paymentTerm==='L/C'&&answers.paymentDays!==null)context.addIssue({code:'custom',path:['paymentDays'],message:'Payment days apply only to T/T'});
});
export type CsiAnswers=z.infer<typeof csiFormSchema>;
export const FORM_SNAPSHOT={version:FORM_VERSION,title:'Customer Shipment Instruction',organization:'PT Indofood CBP Sukses Makmur',sample:false,layout:'shipment-instruction-1',sections:TEMPLATE_SECTIONS,fields:FORM_FIELDS};
export interface FormDefinition {snapshot:{version:string;title:string;sample:boolean;fields:readonly FormField[]};schema:z.ZodType<Record<string,unknown>>}
export function formForVersion(version:string):FormDefinition|undefined {
  if(version===FORM_VERSION)return{snapshot:FORM_SNAPSHOT,schema:csiFormSchema};
  if(version===LEGACY_FORM_SNAPSHOT.version)return{snapshot:LEGACY_FORM_SNAPSHOT,schema:legacyCsiFormSchema};
  return undefined;
}
export function prefillForm(version:string,profile:Record<string,any>,previous:Record<string,unknown>={},verifiedEmail=profile.pic_email):Record<string,unknown>{
  const form=formForVersion(version);if(!form)throw new Error('FORM_VERSION_UNAVAILABLE');
  const defaults:Record<string,unknown>={companyName:profile.name,country:profile.country,address:profile.address,picName:profile.pic_name,picEmail:verifiedEmail,picPhone:profile.pic_phone,
    billToParty:[profile.name,profile.address].filter(Boolean).join('\n'),consigneeName:profile.name,consigneeBuildingStreet:profile.address,incoterm:'FOB'};
  return Object.fromEntries(form.snapshot.fields.map(field=>[field.key,field.key==='confirmed'?false:field.key==='picEmail'?verifiedEmail:previous[field.key]??defaults[field.key]??(field.type==='multiselect'?[]:field.type==='number'?null:'')]));
}
export {formatAnswer} from './answers.ts';
export {ROLES,ROLE_PERMISSIONS,type Role,type StaffUser,type Permission} from './access.ts';
