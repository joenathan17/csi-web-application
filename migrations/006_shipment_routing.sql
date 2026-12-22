-- Preserve historical shipment rows and allow fields that no longer apply to be null.
ALTER TABLE csi_shipment_details
  ALTER COLUMN port_of_loading DROP NOT NULL,
  ALTER COLUMN port_of_discharge DROP NOT NULL,
  ALTER COLUMN port_of_discharge2 DROP NOT NULL,
  ALTER COLUMN final_destination DROP NOT NULL,
  ADD COLUMN final_destination2 text,
  ADD COLUMN tolling_destination text,
  ADD COLUMN routing_mode text CHECK (routing_mode IN ('Standard', 'Tolling'));
