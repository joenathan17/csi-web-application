import {useId} from 'react';
import type {FormField} from '../shared/form.ts';

export function PublicFormFields({fields,answers,errors,onChange}:{fields:FormField[];answers:Record<string,any>;errors:Record<string,string>;onChange:(key:string,value:unknown)=>void}){
  const prefix=useId();
  return <>{fields.filter(field=>!field.visibleWhen||answers[field.visibleWhen.key]===field.visibleWhen.equals).map(field=>{
    const id=`${prefix}-${field.key}`,error=errors[field.key];
    const props={id,required:field.required,'aria-invalid':!!error,'aria-describedby':error?`${id}-error`:undefined};
    if(field.type==='multiselect')return <fieldset key={field.key} className="document-options full-width" aria-describedby={props['aria-describedby']}><legend>{field.label}</legend><div>{field.options?.map(option=><label className="checkbox" key={option}><input type="checkbox" checked={(answers[field.key]??[]).includes(option)} onChange={event=>onChange(field.key,event.target.checked?[...(answers[field.key]??[]),option]:(answers[field.key]??[]).filter((value:string)=>value!==option))}/>{option}</label>)}</div>{error&&<span id={`${id}-error`} className="field-error">{error}</span>}</fieldset>;
    return <div className={`field ${field.type==='textarea'||field.type==='checkbox'?'full-width':''}`} key={field.key}>
      {field.type==='checkbox'?<label className="checkbox" htmlFor={id}><input {...props} type="checkbox" checked={!!answers[field.key]} onChange={event=>onChange(field.key,event.target.checked)}/>{field.label}</label>:<><label htmlFor={id}>{field.label}{field.required?' *':''}</label>
        {field.type==='textarea'?<textarea {...props} value={answers[field.key]??''} maxLength={field.maxLength} rows={3} onChange={event=>onChange(field.key,event.target.value)}/>:field.type==='select'?<select {...props} value={answers[field.key]??''} onChange={event=>onChange(field.key,event.target.value)}><option value="">Select an option</option>{field.options?.map(option=><option key={option}>{option}</option>)}</select>:<input {...props} type={field.type} value={answers[field.key]??''} maxLength={field.maxLength} readOnly={field.readOnly} {...(field.type==='number'?{min:0,max:3650,step:1}:{})} onChange={event=>onChange(field.key,field.type==='number'?(event.target.value===''?null:Number(event.target.value)):event.target.value)}/>}</>}
      {error&&<span id={`${id}-error`} className="field-error">{error}</span>}
    </div>;
  })}</>;
}
