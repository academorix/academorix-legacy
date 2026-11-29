-- Hosted invoice payment links (row 2.59, gap audit G.28). A guardian without the app pays one
-- open invoice from `<site>/pay/<token>`. Like provider_refs, this is a GLOBAL lookup table
-- (token → tenant): the public endpoint has no AuthData, so it must find the tenant before it can
-- open withTenant. It holds ids, a SHA-256 of the token and timestamps only — never the token,
-- an amount or a name. Everything else is read inside withTenant under the invoices' RLS.
-- A link answers not_found once revoked (a newer link for the invoice), expired, or once its
-- invoice is no longer payable (paid / void) — checked at read time.
CREATE TABLE invoice_pay_links (
  token_hash  text PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  invoice_id  uuid NOT NULL,
  token_hint  text NOT NULL,                     -- last 4 characters, for the staff view
  created_by  uuid NULL,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz NULL,
  created_at  timestamptz NOT NULL
);

CREATE INDEX invoice_pay_links_invoice ON invoice_pay_links (tenant_id, invoice_id)
  WHERE revoked_at IS NULL;
