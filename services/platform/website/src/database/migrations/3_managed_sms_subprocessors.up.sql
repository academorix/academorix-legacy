-- Unifonic and Twilio: Academorix sends SMS and sign-in codes through its OWN managed accounts (the code
-- reads their Encore secrets), so they process personal data for us. The product code is the source of
-- this fact (provider-catalogue.ts, SUBPROCESSOR_FROM_CODE); the row follows it so a reader of the table
-- agrees. Location stays empty until the owner confirms it (Ops fills it). Intercom stays "never".
UPDATE website_providers
   SET subprocessor = true,
       purpose = '{"en":"Sends SMS and sign-in codes for Academorix through its managed account."}'
 WHERE key IN ('unifonic', 'twilio') AND changed_by IS NULL;
