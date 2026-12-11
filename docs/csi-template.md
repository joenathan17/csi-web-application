# Customer Shipment Instruction template

The user supplied `Format CSI New.xls` on 2026-12-01 and requested matching saved data, public inputs, and PDFs. Source SHA-256: `efcab6e0d4400ca06f10f44f7ffdb56a2032fd25546b3d359030a6a95c45b77c`. The unchanged workbook has one worksheet, `Sheet1`, and prints on two Letter pages. Its drawing title is **Customer Shipment Instruction**, under **PT Indofood CBP Sukses Makmur**.

The active form is `csi-excel-1`. [Field definitions and validation](../src/shared/form.ts) are authoritative; [migration 005](../migrations/005_shipment_instruction.sql) adds immutable typed details linked one-to-one to the accepted CSI. Existing `sample-1` invitations and historical snapshots retain their original schema and PDF renderer. New invitations use the active template. Unsupported old keys are excluded when prefilling a newer form; confirmation is always reset.

| Section | Source rows | Saved shipment fields |
| --- | --- | --- |
| 1. Bill to Party | 6-10 | `billToParty` (name and address, multiline) |
| 2. Consignee | 11-19 | `consigneeName`, `consigneeBuildingStreet`, `consigneeDistrict`, `consigneeCityState`, `consigneePostalCountry` |
| 3. 1st Notify Party | 20-29 | `notify1Name`, `notify1BuildingStreet`, `notify1District`, `notify1CityState`, `notify1PostalCountry`, `notify1Phone` |
| 4. 2nd Notify Party | 30-38 | `notify2Name`, `notify2BuildingStreet`, `notify2District`, `notify2CityState`, `notify2PostalCountry` |
| 5. Ports and destination | 39-43 | `portOfLoading`, `portOfDischarge`, `portOfDischarge2`, `finalDestination` |
| 6. Nominated shipping line / forwarder | 44-47 | `nominatedForwarder` (name and address, multiline) |
| 7. Document recipient | 48-56 | `recipientName`, `recipientAddress`, `recipientContactPerson`, `recipientEmail`, `recipientMobile`, `recipientPhone` |
| 8. Payment term | 59-60 | `paymentTerm`: T/T or L/C; `paymentDays`: integer days after invoice date for T/T |
| 9. Pricing term | 61-62 | `pricingTerm`: Exwork, FOB, CNF, CIF |
| 10. Buyer bank information | 63-66 | `buyerBankInformation` (multiline) |
| 11. Ocean freight | 67-68 | `oceanFreight`: Collect or Prepaid |
| 12. Bill of lading | 69-70 | `billOfLading`: Original, Telex Release/Surrender, Seaway Bill |
| 13. Shipping documents | 71-81 | `shippingDocuments` (typed selection array), `additionalShippingDocuments` |
| 14. Shipping mark | 82-85 | `shippingMark` (multiline) |
| 15. Other requirements | 86 onward | `otherRequirements` (multiline) |

Section 13 preserves all fourteen listed choices: Invoice, Packing List, Bill of Lading, Certificate of Origin, Health Certificate, Insurance Certificate, Halal Certificate, Certificate of Analysis, Ingredient List, Phytosanitary Certificate, Fumigation Certificate, Breakdown Invoice, Shipment Advice, and Certificate of Conformity. The spelling of Fumigation Certificate is normalized from the workbook typo.

## Input policy and identity

The blank workbook does not define mandatory versus optional fields or length limits. The initial implementation requires bill-to, consignee name/street/city/postal-country, first discharge port, loading port, final destination, document recipient name/address, payment/pricing/freight/B/L selections, and explicit confirmation. Notify parties, second discharge port, buyer bank information, document choices/additional documents, shipping mark, and other requirements may be blank. Other district/contact fields are optional. These application validation choices can be refined without treating them as requirements printed in the workbook.

T/T requires whole-number days from 0 through 3650. L/C stores null days; switching the payment type clears a stale T/T value. Selects start blank, rather than silently checking a commercial choice. Email fields validate email syntax. Document choices reject duplicates and unknown values.

Distributor name/country, PIC name/phone, and verified invitation email remain application identity metadata, separate from the fifteen shipment sections. They appear in the first input panel but are not extra PDF shipment rows. Document-recipient email is editable and never replaces the verified PIC mailbox. The latest consignee address updates the distributor's shipping address. All original submitted values and identity metadata remain in the immutable snapshot.

## PDF and exports

The snapshot's `layout: shipment-instruction-1` selects the renderer; it reads stored labels, section order, and answers rather than today's field definitions. Normal-length data uses the workbook's two-page split (sections 1-7, then 8-15), with readable ruled rows and headers/reference/version/page numbers. Long values continue onto further pages without clipping. The PDF is a document generated from the template's content, not an embedded Excel screenshot or an editable signature form. It stays within the 10 MB limit.

History and active-distributor exports include snapshot-defined answer columns. Columns are namespaced by form version, so sample and shipment fields keep their original meaning in mixed history. Payment days preserve zero and shipping-document selections export as readable text.
