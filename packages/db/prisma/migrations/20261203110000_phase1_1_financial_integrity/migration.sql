-- Phase 1.1 financial integrity safeguards.
-- Posted billing journals must balance at transaction commit and cannot be
-- edited in place. Corrections must use a REVERSAL entry.

CREATE OR REPLACE FUNCTION enforce_billing_accounting_entry_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  entry_row RECORD;
  line_debit INTEGER;
  line_credit INTEGER;
  target_entry_id UUID;
BEGIN
  target_entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."entryId" ELSE NEW."entryId" END;
  SELECT "status", "totalDebit", "totalCredit"
    INTO entry_row
    FROM "BillingAccountingEntry"
   WHERE "id" = target_entry_id;

  IF entry_row."status" = 'POSTED' THEN
    SELECT COALESCE(SUM("debit"), 0), COALESCE(SUM("credit"), 0)
      INTO line_debit, line_credit
      FROM "BillingAccountingLine"
     WHERE "entryId" = target_entry_id;

    IF entry_row."totalDebit" < 0 OR entry_row."totalCredit" < 0
       OR entry_row."totalDebit" <> entry_row."totalCredit"
       OR line_debit <> entry_row."totalDebit"
       OR line_credit <> entry_row."totalCredit" THEN
      RAISE EXCEPTION 'Posted billing journal % is unbalanced', target_entry_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_billing_entry_row_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  line_debit INTEGER;
  line_credit INTEGER;
BEGIN
  IF NEW."status" = 'POSTED' THEN
    SELECT COALESCE(SUM("debit"), 0), COALESCE(SUM("credit"), 0)
      INTO line_debit, line_credit
      FROM "BillingAccountingLine"
     WHERE "entryId" = NEW."id";

    IF NEW."totalDebit" < 0 OR NEW."totalCredit" < 0
       OR NEW."totalDebit" <> NEW."totalCredit"
       OR line_debit <> NEW."totalDebit"
       OR line_credit <> NEW."totalCredit" THEN
      RAISE EXCEPTION 'Posted billing journal % is unbalanced', NEW."id";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_posted_billing_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  entry_status TEXT;
BEGIN
  IF TG_TABLE_NAME = 'BillingAccountingEntry' THEN
    IF OLD."status" = 'POSTED' THEN
      RAISE EXCEPTION 'Posted billing journal % is immutable; create a reversal', OLD."id";
    END IF;
  ELSE
    SELECT "status" INTO entry_status FROM "BillingAccountingEntry" WHERE "id" = OLD."entryId";
    IF entry_status = 'POSTED' THEN
      RAISE EXCEPTION 'Lines for posted billing journal % are immutable; create a reversal', OLD."entryId";
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS billing_accounting_entry_balance ON "BillingAccountingEntry";
CREATE CONSTRAINT TRIGGER billing_accounting_entry_balance
AFTER INSERT OR UPDATE ON "BillingAccountingEntry"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_billing_entry_row_balance();

DROP TRIGGER IF EXISTS billing_accounting_line_balance ON "BillingAccountingLine";
CREATE CONSTRAINT TRIGGER billing_accounting_line_balance
AFTER INSERT OR UPDATE OR DELETE ON "BillingAccountingLine"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION enforce_billing_accounting_entry_balance();

DROP TRIGGER IF EXISTS billing_accounting_entry_immutable ON "BillingAccountingEntry";
CREATE TRIGGER billing_accounting_entry_immutable
BEFORE UPDATE OR DELETE ON "BillingAccountingEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_posted_billing_entry_mutation();

DROP TRIGGER IF EXISTS billing_accounting_line_immutable ON "BillingAccountingLine";
CREATE TRIGGER billing_accounting_line_immutable
BEFORE UPDATE OR DELETE ON "BillingAccountingLine"
FOR EACH ROW EXECUTE FUNCTION prevent_posted_billing_entry_mutation();
