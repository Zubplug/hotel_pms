-- Supporting indexes for the Night Audit status/control package.
-- The endpoint reads only the active business date, but these queries were
-- previously forced to scan growing production ledgers on some properties.
CREATE INDEX IF NOT EXISTS "Reservation_property_status_checkin_checkout_idx"
  ON "Reservation" ("propertyId", "status", "checkIn", "checkOut");

CREATE INDEX IF NOT EXISTS "FolioItem_folio_business_date_idx"
  ON "FolioItem" ("folioId", "businessDate");

CREATE INDEX IF NOT EXISTS "PosOrder_property_business_date_status_payment_idx"
  ON "PosOrder" ("propertyId", "businessDate", "status", "paymentStatus");

CREATE INDEX IF NOT EXISTS "ApprovalRequest_property_type_status_execution_created_idx"
  ON "ApprovalRequest" ("propertyId", "type", "status", "executionStatus", "createdAt");

CREATE INDEX IF NOT EXISTS "EventInvoice_property_status_created_idx"
  ON "EventInvoice" ("propertyId", "status", "createdAt");
