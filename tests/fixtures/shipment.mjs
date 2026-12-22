export const shipmentAnswers=(overrides={})=>({
  companyName:'Updated Trading',country:'Singapore',picName:'Test Contact',picEmail:'pic@example.com',picPhone:'+65 12345678',
  billToParty:'Billing Trading Ltd\n12 Invoice Street, Singapore',
  consigneeName:'Consignee Trading Ltd',consigneeBuildingStreet:'123 Example Street',consigneeDistrict:'Central District',consigneeCityState:'Singapore',consigneePostalCountry:'123456, Singapore',
  notify1Name:'First Notify Ltd',notify1BuildingStreet:'45 Harbour Road',notify1District:'West District',notify1CityState:'Singapore',notify1PostalCountry:'654321, Singapore',notify1Phone:'+65 61234567',
  notify2Name:'Second Notify Ltd',notify2BuildingStreet:'67 Shipping Road',notify2District:'East District',notify2CityState:'Singapore',notify2PostalCountry:'987654, Singapore',
  routingMode:'Standard',portOfDischarge:'Singapore',portOfDischarge2:'Jurong',finalDestination:'Singapore Distribution Centre',finalDestination2:'Jurong Distribution Centre',
  nominatedForwarder:'Example Forwarder Ltd\n90 Shipping Lane, Singapore',
  recipientName:'Document Delivery Ltd',recipientAddress:'88 Document Street, Singapore',recipientContactPerson:'Document Contact',recipientEmail:'documents@example.com',recipientMobile:'+65 81234567',recipientPhone:'+65 62345678',
  paymentTerm:'T/T',paymentDays:30,pricingTerm:'CNF',buyerBankInformation:'Example Bank\nAccount: TEST-0001\nSWIFT: TESTSGXX',oceanFreight:'Prepaid',billOfLading:'Telex Release/Surrender',
  shippingDocuments:['Invoice','Packing List','Certificate of Origin'],additionalShippingDocuments:'Importer declaration',shippingMark:'HANDLE WITH CARE\nORDER TEST-001',otherRequirements:'Keep dry. Contact the document recipient before courier dispatch.',confirmed:true,...overrides,
});
