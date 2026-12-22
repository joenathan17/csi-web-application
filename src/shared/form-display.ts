export interface FieldCondition {key:string;equals:string|boolean}

export function isFieldVisible(condition:FieldCondition|readonly FieldCondition[]|undefined,answers:Record<string,unknown>):boolean {
  if(!condition)return true;
  const conditions='key' in condition?[condition]:condition;
  return conditions.every(({key,equals})=>answers[key]===equals);
}

export function ttBalanceNote(answers:Record<string,unknown>):string {
  const advance=answers.ttAdvancePercentage;
  if(answers.ttAdvanced!==true||typeof advance!=='number'||advance<0.01||advance>100)return '';
  const remaining=(10000-Math.round(advance*100))/100;
  return `Remaining balance: ${remaining}% after T/T advance.`;
}
