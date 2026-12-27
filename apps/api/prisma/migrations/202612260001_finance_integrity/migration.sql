-- Do not rewrite historical financial records. Invalid rows require owner reconciliation.
BEGIN;
ALTER TABLE "ReceivableInvoice" ADD CONSTRAINT "invoice_positive_dated"
  CHECK (amount > 0 AND amount <> 'NaN'::numeric AND "dueOn" >= "issuedOn");
ALTER TABLE "ReceivablePayment" ADD CONSTRAINT "payment_positive_sourced"
  CHECK (amount > 0 AND amount <> 'NaN'::numeric AND (
    ("fxRate" IS NULL AND "fxRateDate" IS NULL AND "fxSource" IS NULL) OR
    ("fxRate" IS NOT NULL AND "fxRate" > 0 AND "fxRate" <> 'NaN'::numeric
      AND "fxRateDate" IS NOT NULL AND "fxRateDate" <= "paidOn"
      AND "fxSource" IS NOT NULL AND length(btrim("fxSource")) >= 2)
  ));
COMMIT;
