import { useEffect,useState } from 'react';
import {beginActivity} from './activity.ts';
export const BASE=import.meta.env.BASE_URL.replace(/\/$/,'');
export const endpoint=(path:string)=>`${BASE}/api${path}`;
let staffCsrf='',publicCsrf='';
export function setCsrf(value:string,publicSession=false){if(publicSession)publicCsrf=value;else staffCsrf=value;}
export class ApiError extends Error {
  status:number; fields:Record<string,string>;
  constructor(status:number,message:string,fields:Record<string,string>={}){super(message);this.status=status;this.fields=fields;}
}
const pendingCommands=new Set<string>();
export async function downloadFile(url:string) {
  const end=beginActivity('download');
  try{
    const response=await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(45000)});
    if(!response.ok)throw new ApiError(response.status,'The download could not be completed. Please try again.');
    const blob=await response.blob(),objectUrl=URL.createObjectURL(blob),anchor=document.createElement('a');
    anchor.href=objectUrl;anchor.download=(/filename="([^"]+)"/i.exec(response.headers.get('Content-Disposition')??'')?.[1]??'csi-download').replace(/[\\/:*?"<>|]/g,'-');
    // A detached download anchor does not dispatch another app command.
    anchor.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
  }catch(error){throw error instanceof ApiError?error:new ApiError(0,'The download was interrupted. Please try again.');}
  finally{end();}
}
export async function api<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
  const command=method!=='GET',key=`${method}:${path}`;
  if(command&&pendingCommands.has(key))throw new ApiError(409,'Please wait for the current action to finish.');
  if(command)pendingCommands.add(key);
  const end=beginActivity(command?'command':'request');
  try{
  const headers:Record<string,string>={Accept:'application/json'};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(method!=='GET')headers['X-CSRF-Token']=path.startsWith('/public/')?publicCsrf:staffCsrf;
  let response:Response;
  try{response=await fetch(endpoint(path),{method,headers,credentials:'same-origin',signal:AbortSignal.timeout(45000),...(body!==undefined?{body:JSON.stringify(body)}:{})});}
  catch(error){throw new ApiError(0,error instanceof DOMException&&error.name==='TimeoutError'?'The request timed out. Check its status before trying again.':'Connection unavailable. Please try again.');}
  const result=await response.json().catch(()=>({message:'The server could not complete this request.'}));
  if(!response.ok){if(response.status===401&&!path.startsWith('/public/')&&!path.startsWith('/auth/'))window.dispatchEvent(new Event('csi:signed-out'));throw new ApiError(response.status,result.message??'Request failed.',result.fields);}
  return result as T;
  }finally{if(command)pendingCommands.delete(key);end();}
}
export function useData<T=any>(path:string|null,revision=0){
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(!!path);
  useEffect(()=>{if(!path){setLoading(false);setError('');return;}let active=true;setLoading(true);setError('');api<T>(path).then(value=>{if(active)setData(value);}).catch(error=>{if(active)setError(error.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[path,revision]);
  return{data,error,loading};
}
export const date=(value:unknown)=>value?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(new Date(String(value))):'—';
export const title=(value:unknown)=>String(value??'').replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());
