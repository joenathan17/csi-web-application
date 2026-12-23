export const LOGIN_WINDOW_MS=5*60*1000;
export const MAX_ADDRESS_FAILURES=10;
export const MAX_USERNAME_FAILURES=50;
const KNOWN_ADDRESS_MS=30*24*60*60*1000,MAX_ENTRIES=4000;

/**
 * Failed sign-ins are limited per username and address, so one source cannot lock an account,
 * and per username across addresses to bound distributed guessing. An address that has already
 * signed in as that username is exempt from the second limit. In memory: a restart clears both.
 */
export function createLoginThrottle(now:()=>number=Date.now){
  const failures=new Map<string,{count:number;expiresAt:number}>(),known=new Map<string,number>();
  const pairOf=(username:string,address:string)=>JSON.stringify([username,address]);
  function makeRoom<T>(map:Map<string,T>,expiry:(value:T)=>number):void{
    if(map.size<MAX_ENTRIES)return;
    for(const [key,value] of map)if(expiry(value)<=now())map.delete(key);
    if(map.size>=MAX_ENTRIES){const oldest=map.keys().next().value;if(oldest!==undefined)map.delete(oldest);}
  }
  function count(key:string):number{
    const entry=failures.get(key);
    if(entry&&entry.expiresAt<=now()){failures.delete(key);return 0;}
    return entry?.count??0;
  }
  function add(key:string):void{
    if(count(key)){failures.get(key)!.count++;return;}
    makeRoom(failures,entry=>entry.expiresAt);
    failures.set(key,{count:1,expiresAt:now()+LOGIN_WINDOW_MS});
  }
  return{
    blocked(username:string,address:string):boolean{
      const pair=pairOf(username,address);
      if(count(pair)>=MAX_ADDRESS_FAILURES)return true;
      return (known.get(pair)??0)<=now()&&count(username)>=MAX_USERNAME_FAILURES;
    },
    failed(username:string,address:string):void{add(pairOf(username,address));add(username);},
    succeeded(username:string,address:string):void{
      const pair=pairOf(username,address);
      failures.delete(pair);known.delete(pair);makeRoom(known,expiresAt=>expiresAt);known.set(pair,now()+KNOWN_ADDRESS_MS);
    },
  };
}
