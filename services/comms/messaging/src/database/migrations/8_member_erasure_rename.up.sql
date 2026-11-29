-- Account erasure (DPIA C8, ACA-1755): a member's name on the messages they sent becomes
-- identity's "Deleted user", the same placeholder their thread membership gets. The message
-- itself is unchanged: its body is safeguarding evidence with its own retention (7 years a
-- minor's thread, 2 otherwise), and so are its sender id, kind, attachments and times.
--
-- Messages stay never-edited. The exception admits one UPDATE shape only: on `messages` (not on
-- `message_edits`, which shares this guard), keyed on the transaction-local `app.erasing_member`
-- that only member-erasure.ts sets, to the id of the member whose account was erased; the row
-- must be that member's, in the transaction's own academy, and the new row must differ from the
-- old one in `sender_name` alone, and be the placeholder. Everything else still raises.
-- DELETE is as in migration 5: the retention purge, or the academy's own erasure.
CREATE OR REPLACE FUNCTION messages_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'messages'
       AND NULLIF(current_setting('app.erasing_member', true), '') IS NOT NULL
       AND OLD.sender_user_id = NULLIF(current_setting('app.erasing_member', true), '')::uuid
       AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       AND NEW.sender_name = 'Deleted user'
       AND (to_jsonb(NEW) - 'sender_name') = (to_jsonb(OLD) - 'sender_name') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'messages are never edited';
  END IF;
  IF current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  IF OLD.retain_until > now() THEN RAISE EXCEPTION 'messages are kept until retain_until'; END IF;
  RETURN OLD;
END $$;
