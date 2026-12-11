-- Additive: historical sample submissions and immutable snapshots stay unchanged.
CREATE TABLE csi_shipment_details (
  submission_id uuid PRIMARY KEY REFERENCES csi_submissions ON DELETE CASCADE,
  bill_to_party text NOT NULL,
  consignee_name text NOT NULL, consignee_building_street text NOT NULL,
  consignee_district text NOT NULL, consignee_city_state text NOT NULL, consignee_postal_country text NOT NULL,
  notify1_name text NOT NULL, notify1_building_street text NOT NULL, notify1_district text NOT NULL,
  notify1_city_state text NOT NULL, notify1_postal_country text NOT NULL, notify1_phone text NOT NULL,
  notify2_name text NOT NULL, notify2_building_street text NOT NULL, notify2_district text NOT NULL,
  notify2_city_state text NOT NULL, notify2_postal_country text NOT NULL,
  port_of_loading text NOT NULL, port_of_discharge text NOT NULL, port_of_discharge2 text NOT NULL,
  final_destination text NOT NULL, nominated_forwarder text NOT NULL,
  recipient_name text NOT NULL, recipient_address text NOT NULL, recipient_contact_person text NOT NULL,
  recipient_email text NOT NULL, recipient_mobile text NOT NULL, recipient_phone text NOT NULL,
  payment_term text NOT NULL CHECK(payment_term IN ('T/T','L/C')),
  payment_days integer,
  pricing_term text NOT NULL CHECK(pricing_term IN ('Exwork','FOB','CNF','CIF')),
  buyer_bank_information text NOT NULL,
  ocean_freight text NOT NULL CHECK(ocean_freight IN ('Collect','Prepaid')),
  bill_of_lading text NOT NULL CHECK(bill_of_lading IN ('Original','Telex Release/Surrender','Seaway Bill')),
  shipping_documents text[] NOT NULL,
  additional_shipping_documents text NOT NULL, shipping_mark text NOT NULL, other_requirements text NOT NULL,
  CHECK ((payment_term='T/T' AND payment_days IS NOT NULL AND payment_days BETWEEN 0 AND 3650)
    OR (payment_term='L/C' AND payment_days IS NULL))
);
CREATE TRIGGER shipment_details_immutable BEFORE UPDATE ON csi_shipment_details
  FOR EACH ROW EXECUTE FUNCTION prevent_csi_version_update();
