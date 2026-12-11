type ActivityKind='request'|'command'|'download';
const active=new Map<symbol,ActivityKind>(),listeners=new Set<()=>void>();
export const LOADING_DELAY_MS=350;
let reveal:ReturnType<typeof setTimeout>|undefined;
let snapshot={busy:false,visible:false,locked:false,requests:0,commands:0};
function publish(visible=snapshot.visible) {
  const kinds=[...active.values()];
  snapshot={busy:active.size>0,visible:active.size>0&&visible,locked:kinds.some(kind=>kind!=='request'),requests:active.size,commands:kinds.filter(kind=>kind==='command').length};
  for(const listener of listeners)listener();
}
export const getActivitySnapshot=()=>snapshot;
export const subscribeActivity=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
export const isInteractionLocked=()=>snapshot.locked;
export function beginActivity(kind:ActivityKind='request') {
  const first=!active.size,id=Symbol();active.set(id,kind);publish();
  if(first)reveal=setTimeout(()=>{reveal=undefined;publish(true);},LOADING_DELAY_MS);
  let finished=false;
  return()=>{
    if(finished)return;finished=true;active.delete(id);
    if(!active.size){clearTimeout(reveal);reveal=undefined;}
    publish();
  };
}
