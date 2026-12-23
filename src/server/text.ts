const UNSTORABLE=/\0|\p{Surrogate}/u;
/** Returns the path of the first text PostgreSQL cannot store, or undefined. */
export function findUnstorableText(input:unknown):string|undefined {
  const pending:[string,unknown][]=[['',input]];
  for(let next=pending.pop();next;next=pending.pop()) {
    const [path,value]=next;
    if(typeof value==='string'){if(UNSTORABLE.test(value))return path;}
    else if(value&&typeof value==='object')for(const [key,child] of Object.entries(value)){
      if(UNSTORABLE.test(key))return path;
      pending.push([path?`${path}.${key}`:key,child]);
    }
  }
  return undefined;
}
export class UnstorableTextError extends Error {
  field:string;
  constructor(field:string){super('This text contains characters that cannot be saved. Retype it or paste it as plain text.');this.field=field;}
}
