import { useEffect,useState } from 'react';
export const BASE=import.meta.env.BASE_URL.replace(/\/$/,'');
export const endpoint=(path:string)=>`${BASE}/api${path}`;
let staffCsrf='',publicCsrf='';
export function setCsrf(value:string,publicSession=false){if(publicSession)publicCsrf=value;else staffCsrf=value;}
export class ApiError extends Error {
  status:number; fields:Record<string,string>;
  constructor(status:number,message:string,fields:Record<string,string>={}){super(message);this.status=status;this.fields=fields;}
}
export async function api<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
  const headers:Record<string,string>={Accept:'application/json'};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(method!=='GET')headers['X-CSRF-Token']=path.startsWith('/public/')?publicCsrf:staffCsrf;
  let response:Response;
  try{response=await fetch(endpoint(path),{method,headers,credentials:'same-origin',...(body!==undefined?{body:JSON.stringify(body)}:{})});}
  catch{throw new ApiError(0,'Connection unavailable. Please try again.');}
  const result=await response.json().catch(()=>({message:'The server could not complete this request.'}));
  if(!response.ok){if(response.status===401&&!path.startsWith('/public/')&&!path.startsWith('/auth/'))window.dispatchEvent(new Event('csi:signed-out'));throw new ApiError(response.status,result.message??'Request failed.',result.fields);}
  return result as T;
}
export function useData<T=any>(path:string,revision=0){
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{let active=true;setLoading(true);setError('');api<T>(path).then(value=>{if(active)setData(value);}).catch(error=>{if(active)setError(error.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[path,revision]);
  return{data,error,loading};
}
export const date=(value:unknown)=>value?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(new Date(String(value))):'—';
export const title=(value:unknown)=>String(value??'').replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());
