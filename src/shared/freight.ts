export function oceanFreightForPricingTerm(pricingTerm:unknown):'Collect'|'Prepaid'|'' {
  if(pricingTerm==='FOB')return 'Collect';
  if(pricingTerm==='Exwork'||pricingTerm==='CNF'||pricingTerm==='CIF')return 'Prepaid';
  return '';
}
