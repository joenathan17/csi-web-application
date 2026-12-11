import ExcelJS from 'exceljs';
import {formatAnswer,type FormField} from '../shared/form.ts';
export function withFormAnswers(columns:{key:string;label:string}[],rows:Record<string,any>[]){
  const result=[...columns],seen=new Set<string>();
  const expanded=rows.map(row=>{
    const values={...row};
    for(const field of row.form_snapshot?.fields??[] as FormField[]){
      const key=`answer:${row.form_snapshot.version}:${field.key}`;
      if(!seen.has(key)){seen.add(key);result.push({key,label:`${row.form_snapshot.version} / ${field.section} / ${field.label}`});}
      values[key]=formatAnswer(row.answers?.[field.key]);
    }
    return values;
  });
  return{columns:result,rows:expanded};
}
export const csvCell=(value:unknown):string=>{
  let text=value==null?'':String(value);
  if(/^\s*[=+@\-]|^[\t\r\n]/.test(text)) text=`'${text}`;
  return `"${text.replaceAll('"','""')}"`;
};
export async function exportRows(format:'csv'|'xlsx',columns:{key:string;label:string}[],rows:Record<string,unknown>[]):Promise<Buffer> {
  if(format==='csv') return Buffer.from('\uFEFF'+[columns.map(col=>csvCell(col.label)).join(','),...rows.map(row=>columns.map(col=>csvCell(row[col.key])).join(','))].join('\r\n'),'utf8');
  const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('CSI report');
  sheet.columns=columns.map(col=>({header:col.label,key:col.key,width:26}));
  for(const row of rows) sheet.addRow(Object.fromEntries(columns.map(col=>[col.key,row[col.key]??''])));
  sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF173654'}};
  sheet.views=[{state:'frozen',ySplit:1}];
  sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:columns.length}};
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
export const ACTIVE_COLUMNS=[{key:'id',label:'Internal distributor ID'},{key:'external_code',label:'Distributor code'},{key:'name',label:'Company'},{key:'country',label:'Country'},{key:'status',label:'Status'},{key:'version',label:'Latest CSI version'},{key:'submitted_at',label:'Submitted at (UTC)'},{key:'pic_name',label:'PIC name'},{key:'pic_email',label:'PIC email'},{key:'review_status',label:'Review status'},{key:'pdf_status',label:'PDF status'}];
export const HISTORY_COLUMNS=[{key:'reference',label:'Reference'},{key:'version',label:'Version'},{key:'submitted_at',label:'Submitted at (UTC)'},{key:'pic_name',label:'PIC name'},{key:'pic_email',label:'PIC email'},{key:'pdf_status',label:'PDF status'}];
