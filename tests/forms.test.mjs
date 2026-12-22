import test from 'node:test';
import assert from 'node:assert/strict';
import {csiFormSchema,FORM_FIELDS,FORM_SNAPSHOT,formForVersion,prefillForm,formatAnswer} from '../src/shared/form.ts';
import {withFormAnswers,exportRows} from '../src/server/reports.ts';
import {shipmentAnswers} from './fixtures/shipment.mjs';
import {renderPdf} from '../src/server/integrations.ts';

test('shipment template preserves parties, document choices, typed payment days, and conditional validation',()=>{
  const answers=csiFormSchema.parse(shipmentAnswers());
  assert.equal(FORM_SNAPSHOT.sections.length,15);assert.equal(answers.paymentDays,30);assert.equal(answers.pricingTerm,'CNF');
  assert.notEqual(answers.recipientEmail,answers.picEmail);assert.notEqual(answers.consigneeName,answers.companyName);
  for(const changes of [{paymentDays:null},{paymentDays:'30'},{paymentDays:-1},{paymentDays:1.5},{pricingTerm:'DAP'},{paymentTerm:'L/C'},{shippingDocuments:['Unknown']},{shippingDocuments:['Invoice','Invoice']},{recipientEmail:'invalid'},{confirmed:false},{unexpected:'field'}])assert.equal(csiFormSchema.safeParse(shipmentAnswers(changes)).success,false);
  assert.equal(csiFormSchema.parse(shipmentAnswers({paymentTerm:'L/C',paymentDays:null})).paymentDays,null);
  assert.equal(csiFormSchema.parse(shipmentAnswers({paymentDays:0})).paymentDays,0);
  const optional=shipmentAnswers({notify2Name:'',notify2BuildingStreet:'',notify2District:'',notify2CityState:'',notify2PostalCountry:'',shippingDocuments:[],recipientEmail:''});
  assert.equal(csiFormSchema.safeParse(optional).success,true);
});

test('active ocean freight follows pricing while earlier templates keep their selection',()=>{
  for(const pricingTerm of ['FOB','Exwork','CNF','CIF']){
    const expected=pricingTerm==='FOB'?'Collect':'Prepaid';
    const incorrect=expected==='Collect'?'Prepaid':'Collect';
    assert.equal(csiFormSchema.parse(shipmentAnswers({pricingTerm,oceanFreight:incorrect})).oceanFreight,expected);
    assert.equal(csiFormSchema.parse(shipmentAnswers({pricingTerm,oceanFreight:undefined})).oceanFreight,expected);
  }
  assert.equal(formForVersion('csi-excel-3').schema.parse(shipmentAnswers({pricingTerm:'FOB',oceanFreight:'Prepaid'})).oceanFreight,'Prepaid');
});

test('T/T advance is optional and requires a valid percentage when enabled',()=>{
  assert.equal(csiFormSchema.parse(shipmentAnswers()).ttAdvancePercentage,null);
  assert.equal(csiFormSchema.parse(shipmentAnswers({ttAdvanced:true,ttAdvancePercentage:25.5})).ttAdvancePercentage,25.5);
  for(const ttAdvancePercentage of [null,0,-1,100.01,20.123,'25']){
    assert.equal(csiFormSchema.safeParse(shipmentAnswers({ttAdvanced:true,ttAdvancePercentage})).success,false);
  }
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({ttAdvancePercentage:25})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({paymentTerm:'L/C',paymentDays:null,ttAdvanced:true,ttAdvancePercentage:25})).success,false);
  assert.equal(formForVersion('csi-excel-2').schema.safeParse(shipmentAnswers()).success,true);
});

test('T/T detail replaces days and never applies to L/C',()=>{
  const detail={usePaymentDetail:true,paymentDays:null,paymentDetail:'Balance on shipment'};
  assert.equal(csiFormSchema.parse(shipmentAnswers(detail)).paymentDetail,detail.paymentDetail);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({...detail,paymentDays:30})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({...detail,paymentDetail:' '})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({...detail,paymentTerm:'L/C'})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({paymentDetail:'Hidden text'})).success,false);
});

test('routing requires the first pair or a tolling destination and preserves legacy rules',()=>{
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({portOfDischarge:' '})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({finalDestination:''})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({finalDestination2:''})).success,false);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({portOfDischarge2:'',finalDestination2:''})).success,true);
  assert.equal(csiFormSchema.safeParse(shipmentAnswers({routingMode:'Tolling',tollingDestination:' '})).success,false);
  const tolling=csiFormSchema.parse(shipmentAnswers({routingMode:'Tolling',tollingDestination:'Plant A\nReceiving Dock'}));
  assert.equal(tolling.tollingDestination,'Plant A\nReceiving Dock');
  assert.equal('portOfDischarge' in tolling,false);
  assert.equal('finalDestination2' in tolling,false);
  assert.equal('tollingDestination' in csiFormSchema.parse(shipmentAnswers({tollingDestination:'Hidden value'})),false);
  const {routingMode,finalDestination2,...oldAnswers}=shipmentAnswers();
  const oldForm=formForVersion('csi-excel-1');
  assert.equal(oldForm.schema.safeParse(oldAnswers).success,false);
  assert.equal(oldForm.schema.parse({...oldAnswers,portOfLoading:'Tanjung Priok'}).portOfLoading,'Tanjung Priok');
});

test('legacy invitations retain their schema; new prefill cannot carry unsupported old keys or overwrite verified email',()=>{
  const legacy=formForVersion('sample-1');assert.equal(legacy.snapshot.sample,true);assert.equal(formForVersion('unknown'),undefined);
  const previous={shippingInstructions:'Original sample instructions',incoterm:'FOB',picEmail:'outdated@example.com',portOfDischarge:'Singapore'};
  const profile={name:'Company',country:'Singapore',address:'Original Street',pic_name:'Contact',pic_email:'verified@example.com',pic_phone:'+65 11111111'};
  const answers=prefillForm(FORM_SNAPSHOT.version,profile,previous);
  assert.equal(answers.picEmail,'verified@example.com');assert.equal(answers.confirmed,false);assert.equal(answers.portOfDischarge,'Singapore');
  assert.equal('shippingInstructions' in answers,false);assert.equal('incoterm' in answers,false);assert.equal(answers.billToParty,'Company\nOriginal Street');
  assert.deepEqual(new Set(Object.keys(answers)),new Set(FORM_FIELDS.map(field=>field.key)));
  assert.equal(prefillForm('sample-1',profile,previous).shippingInstructions,previous.shippingInstructions);
});

test('mixed-version exports use saved labels/answers and safely retain selected documents and zero values',async()=>{
  const legacy=formForVersion('sample-1').snapshot;
  const result=withFormAnswers([],[{form_snapshot:legacy,answers:{shippingInstructions:'Original instructions'}},{form_snapshot:FORM_SNAPSHOT,answers:shipmentAnswers({paymentDays:0,otherRequirements:'=not-a-formula'})}]);
  const output=(await exportRows('csv',result.columns,result.rows)).toString('utf8');
  assert.match(output,/sample-1 \/ Shipping details \/ Additional shipping instructions/);assert.match(output,/Original instructions/);
  assert.match(output,/Invoice, Packing List, Certificate of Origin/);assert.match(output,/'=not-a-formula/);assert.equal(formatAnswer(0),'0');
});

test('shipment PDFs retain the two-page template split and paginate long answers without blank footer pages',async()=>{
  const original=structuredClone(FORM_SNAPSHOT),submission={reference:'CSI-TEST',version:1,submitted_at:'2026-12-01T00:00:00Z',form_snapshot:original,answers:shipmentAnswers()};
  const count=bytes=>[...bytes.toString('latin1').matchAll(/\/Type \/Page\b/g)].length;
  const normal=await renderPdf({pdfFontPath:''},submission);assert.equal(normal.subarray(0,5).toString(),'%PDF-');assert.equal(count(normal),2);
  const long=await renderPdf({pdfFontPath:''},{...submission,answers:shipmentAnswers({otherRequirements:'Long shipment instructions.\n'.repeat(100)})});
  assert.ok(count(long)>2);assert.ok(long.length<10*1024*1024);assert.deepEqual(original,FORM_SNAPSHOT);
  const withContacts=await renderPdf({pdfFontPath:''},{...submission,form_snapshot:{...original,layout:'shipment-instruction-2',teamContacts:[{role:'Regional Manager',name:'Test Manager',email:'manager@example.com'},{role:'Analyst',name:'Test Analyst',email:'analyst@example.com'}]}});
  assert.equal(count(withContacts),2);
  const legacy=await renderPdf({pdfFontPath:''},{...submission,form_snapshot:formForVersion('sample-1').snapshot});assert.ok(count(legacy)>=1);
});
