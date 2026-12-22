import PDFDocument from 'pdfkit';
import {isFieldVisible,ttBalanceNote} from '../shared/form-display.ts';
import type {FormField} from '../shared/form.ts';
import {formatAnswer} from '../shared/form.ts';
import type {AppConfig} from './config.ts';

export interface PdfSubmission {
  reference:string;version:number;submitted_at:string|Date;
  form_snapshot:{version?:string;title?:string;organization?:string;layout?:string;sections?:readonly string[];fields:readonly FormField[];teamContacts?:readonly {role:string;name:string;email:string}[]};
  answers:Record<string,unknown>;
}

export async function renderShipmentPdf(config:AppConfig,submission:PdfSubmission):Promise<Buffer>{
  const document=new PDFDocument({size:'LETTER',margins:{top:36,left:36,right:36,bottom:20},bufferPages:true,info:{Title:`Customer Shipment Instruction ${submission.reference}`,Author:'Logistics'},autoFirstPage:false});
  const chunks:Buffer[]=[];
  const done=new Promise<Buffer>((resolve,reject)=>{document.on('data',chunk=>chunks.push(chunk));document.on('end',()=>resolve(Buffer.concat(chunks)));document.on('error',reject);});
  if(config.pdfFontPath)document.font(config.pdfFontPath);
  const left=36,width=540,bottom=738,labelWidth=185,valueWidth=width-labelWidth-16;
  let y=0,section='';
  const plain=(value:string)=>value.replace(/\r\n/g,'\n').replace(/\r/g,'\n');
  const page=(continuation=false)=>{
    document.addPage();
    document.fillColor('#182a3b').fontSize(10).text(submission.form_snapshot.organization??'PT Indofood CBP Sukses Makmur',left,32,{width});
    document.fontSize(20).fillColor('#243e74').text(submission.form_snapshot.title??'Customer Shipment Instruction',left,50,{width});
    document.fontSize(8).fillColor('#475569').text(`${submission.reference}  |  Version ${submission.version}  |  ${new Date(submission.submitted_at).toISOString().slice(0,10)} (UTC)${continuation?'  |  Continued':''}`,left,78,{width});
    document.moveTo(left,94).lineTo(left+width,94).strokeColor('#53657a').lineWidth(.6).stroke();y=103;
  };
  const heading=(title:string,continued=false)=>{
    if(y+35>bottom)page(true);
    const number=(submission.form_snapshot.sections??[]).indexOf(title)+1;
    const text=`${number>0?number+'. ':''}${title}${continued?' (continued)':''}`;
    document.fontSize(9);const height=Math.max(18,document.heightOfString(text,{width:width-12})+6);
    document.rect(left,y,width,height).fill('#edf1f6');document.fillColor('#172c45').text(text,left+6,y+3,{width:width-12});y+=height+1;
  };
  page();
  const {form_snapshot:snapshot,answers}=submission;
  const listDocuments=snapshot.layout==='shipment-instruction-2';
  const rows=snapshot.fields
    .filter(field=>field.pdf!==false&&isFieldVisible(field.visibleWhen,answers))
    .map(field=>{
      const answer=answers[field.key];
      const value=listDocuments&&field.type==='multiselect'&&Array.isArray(answer)&&answer.length
        ? answer.map((item,index)=>`${index+1}. ${item}`).join('\n')
        : formatAnswer(answer);
      const note=field.showPaymentBalance?ttBalanceNote(answers):'';
      return {label:field.label,section:field.section,value:note?value+'\n'+note:value};
    });
  for(const contact of snapshot.teamContacts??[]){
    rows.push({label:contact.role,section:'Regional Contacts',value:`${contact.name}\n${contact.email}`});
  }
  for(const field of rows){
    if(field.section!==section){
      if((submission.form_snapshot.sections??[]).indexOf(field.section)===7){page();document.fontSize(10).fillColor('#172c45').text('Please check below requirement:',left,y);y+=22;}
      section=field.section;heading(section);
    }
    document.fontSize(8.5);
    const value=plain(field.value).replaceAll('—','-').trimEnd()||'-';
    // Split long answers into bounded rows so no allowed field can run below the page.
    const lines:string[]=[];
    for(const paragraph of value.split('\n')){
      let line='';
      for(const character of paragraph){
        if(document.widthOfString(line+character)>valueWidth-2){
          const space=line.lastIndexOf(' ');
          if(space>0){lines.push(line.slice(0,space));line=line.slice(space+1)+character;}
          else{lines.push(line);line=character;}
        }else line+=character;
      }
      lines.push(line||' ');
    }
    let first=true;
    while(lines.length){
      const label=first?field.label:`${field.label} (continued)`;
      const labelHeight=document.heightOfString(label,{width:labelWidth-12});
      if(y+Math.max(15,labelHeight+4)>bottom){page(true);heading(section,true);}
      const available=Math.max(1,Math.floor((bottom-y-4)/11));
      const content=lines.splice(0,available);
      const height=Math.max(15,labelHeight+4,content.length*11+4);
      document.fontSize(8.5).fillColor('#475569').text(label,left+6,y+2,{width:labelWidth-12});
      content.forEach((line,index)=>document.fontSize(8.5).fillColor('#111827').text(line,left+labelWidth,y+2+index*11,{width:valueWidth,lineBreak:false}));
      document.moveTo(left,y+height).lineTo(left+width,y+height).strokeColor('#aab5c0').lineWidth(.35).stroke();y+=height;first=false;
      if(lines.length){page(true);heading(section,true);}
    }
  }
  const range=document.bufferedPageRange();
  for(let index=0;index<range.count;index++){
    document.switchToPage(index);document.fontSize(7).fillColor('#64748b').text(`${submission.reference}  |  ${submission.form_snapshot.version??'CSI'}  |  Page ${index+1} of ${range.count}`,left,754,{width,align:'right',lineBreak:false});
  }
  document.end();return done;
}
