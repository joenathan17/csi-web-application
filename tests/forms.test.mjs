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
  const legacy=await renderPdf({pdfFontPath:''},{...submission,form_snapshot:formForVersion('sample-1').snapshot});assert.ok(count(legacy)>=1);
});
