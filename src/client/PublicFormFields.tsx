import {useId} from 'react';
import {isFieldVisible,ttBalanceNote} from '../shared/form-display.ts';
import {oceanFreightForPricingTerm} from '../shared/freight.ts';
import type {FormField} from '../shared/form.ts';

export function PublicFormFields({fields,answers,errors,showRequired,onChange}:{fields:FormField[];answers:Record<string,any>;errors:Record<string,string>;showRequired:boolean;onChange:(key:string,value:unknown)=>void}){
  const prefix=useId();
  return <>{fields.filter(field=>isFieldVisible(field.visibleWhen,answers)).map(field=>{
    const id=`${prefix}-${field.key}`,value=field.key==='oceanFreight'&&field.readOnly?oceanFreightForPricingTerm(answers.pricingTerm):answers[field.key];
    const missing=field.required&&(value==null||value===false||(typeof value==='string'&&!value.trim()));
    const error=(showRequired&&missing?'This field is required.':errors[field.key]);
    const requiredMark=field.required?<span className="required-mark"> *</span>:null;
    const balanceNote=field.showPaymentBalance?ttBalanceNote(answers):'';
    const describedBy=[error?`${id}-error`:'',balanceNote?`${id}-balance`:''].filter(Boolean).join(' ');
    const props={id,required:field.required,'aria-invalid':!!error,'aria-describedby':describedBy||undefined};
    if(field.type==='multiselect')return <fieldset key={field.key} className="document-options full-width" aria-describedby={props['aria-describedby']}><legend>{field.label}</legend><div>{field.options?.map(option=><label className="checkbox" key={option}><input type="checkbox" checked={(answers[field.key]??[]).includes(option)} onChange={event=>onChange(field.key,event.target.checked?[...(answers[field.key]??[]),option]:(answers[field.key]??[]).filter((value:string)=>value!==option))}/>{option}</label>)}</div>{error&&<span id={`${id}-error`} className="field-error">{error}</span>}</fieldset>;
    return <div className={`field ${(field.type==='textarea'&&!field.showPaymentBalance)||field.type==='checkbox'||field.type==='switch'?'full-width':''}`} key={field.key}>
      {field.type==='switch'?<label className="checkbox routing-switch" htmlFor={id}><input {...props} type="checkbox" role="switch" checked={answers[field.key]==='Tolling'} onChange={event=>onChange(field.key,event.target.checked?'Tolling':'Standard')}/><span className="routing-switch-track" aria-hidden="true"/>Tolling</label>:field.type==='checkbox'?<label className={field.key==='usePaymentDetail'?'checkbox routing-switch':'checkbox'} htmlFor={id}><input {...props} type="checkbox" role={field.key==='usePaymentDetail'?'switch':undefined} checked={!!answers[field.key]} onChange={event=>onChange(field.key,event.target.checked)}/>{field.key==='usePaymentDetail'&&<span className="routing-switch-track" aria-hidden="true"/>}{field.label}{requiredMark}</label>:<><label htmlFor={id}>{field.label}{requiredMark}</label>
        {field.type==='textarea'?<textarea {...props} value={answers[field.key]??''} maxLength={field.maxLength} rows={3} onChange={event=>onChange(field.key,event.target.value)}/>:field.type==='select'?<select {...props} value={answers[field.key]??''} onChange={event=>onChange(field.key,event.target.value)}><option value="">Select an option</option>{field.options?.map(option=><option key={option}>{option}</option>)}</select>:<input {...props} type={field.type} value={value??''} maxLength={field.maxLength} readOnly={field.readOnly} {...(field.type==='number'?field.numeric??{min:0,max:3650,step:1}:{})} onChange={event=>onChange(field.key,field.type==='number'?(event.target.value===''?null:Number(event.target.value)):event.target.value)}/>}</>}
      {balanceNote&&<span id={`${id}-balance`} className="field-help" role="status">{balanceNote}</span>}
      {error&&<span id={`${id}-error`} className="field-error">{error}</span>}
    </div>;
  })}</>;
}
