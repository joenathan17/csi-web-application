import {createHmac,randomBytes} from 'node:crypto';

export const LOGIN_WINDOW_MS=5*60*1000;
export const MAX_ADDRESS_FAILURES=10;
export const MAX_USERNAME_FAILURES=50;
const KNOWN_ADDRESS_MS=30*24*60*60*1000,MAX_ENTRIES=4000;
type Counter={count:number;expiresAt:number};

/**
 * Failed sign-ins are limited per username and address, so one source cannot lock an account,
 * and per username across addresses to bound distributed guessing. An address that has already
 * signed in as that username is exempt from the second limit. In memory: a restart clears both.
 * Username counters live in keyed hash buckets: their number is bounded, so none is ever evicted
 * to make room, and inventing usernames cannot reset the count for a real one.
 * An attempt is counted before its password is checked, so simultaneous guesses cannot all pass
 * the limit first; the caller cancels the count when the attempt was not a wrong guess.
 */
export function createLoginThrottle(now:()=>number=Date.now){
  const pairs=new Map<string,Counter>(),usernames=new Map<string,Counter>(),known=new Map<string,number>();
  const bucketKey=randomBytes(32);
  const bucketOf=(username:string)=>String(createHmac('sha256',bucketKey).update(username).digest().readUInt16BE(0));
  const pairOf=(username:string,address:string)=>JSON.stringify([username,address]);
  function makeRoom<T>(map:Map<string,T>,expiry:(value:T)=>number):void{
    if(map.size<MAX_ENTRIES)return;
    for(const [key,value] of map)if(expiry(value)<=now())map.delete(key);
    if(map.size>=MAX_ENTRIES){const oldest=map.keys().next().value;if(oldest!==undefined)map.delete(oldest);}
  }
  function count(map:Map<string,Counter>,key:string):number{
    const entry=map.get(key);
    if(entry&&entry.expiresAt<=now()){map.delete(key);return 0;}
    return entry?.count??0;
  }
  function add(map:Map<string,Counter>,key:string):Counter{
    let entry=count(map,key)?map.get(key):undefined;
    if(entry)entry.count++;
    else{entry={count:1,expiresAt:now()+LOGIN_WINDOW_MS};map.set(key,entry);}
    return entry;
  }
  return{
    blocked(username:string,address:string):boolean{
      const pair=pairOf(username,address);
      if(count(pairs,pair)>=MAX_ADDRESS_FAILURES)return true;
      return (known.get(pair)??0)<=now()&&count(usernames,bucketOf(username))>=MAX_USERNAME_FAILURES;
    },
    /** Counts an attempt as failed and returns a function that takes it back. */
    attempt(username:string,address:string):()=>void{
      const pair=pairOf(username,address);
      if(!pairs.has(pair))makeRoom(pairs,entry=>entry.expiresAt);
      const counted=[add(pairs,pair),add(usernames,bucketOf(username))];
      return()=>{for(const entry of counted.splice(0))entry.count--;};
    },
    succeeded(username:string,address:string):void{
      const pair=pairOf(username,address);
      pairs.delete(pair);known.delete(pair);makeRoom(known,expiresAt=>expiresAt);known.set(pair,now()+KNOWN_ADDRESS_MS);
    },
  };
}
