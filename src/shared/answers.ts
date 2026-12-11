export function formatAnswer(value:unknown):string {
  if(Array.isArray(value))return value.map(String).join(', ')||'—';
  if(typeof value==='boolean')return value?'Confirmed':'Not confirmed';
  return value===null||value===undefined||value===''?'—':String(value);
}
