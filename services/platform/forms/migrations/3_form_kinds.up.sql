-- forms (IN-10, one checklist engine): a kind on every form definition. A `form` answers to a
-- submission target (as before); a `checklist` is one checklist module (checklist.ts) with no target
-- and, once published, a content hash a visit pins. Existing rows are forms.
--
-- Tenant-owned table, RLS unchanged: form_definitions

ALTER TABLE form_definitions ADD COLUMN kind text NOT NULL DEFAULT 'form';    -- form | checklist
ALTER TABLE form_definitions ADD COLUMN content_hash text NULL;               -- sha256 hex, published checklists
ALTER TABLE form_definitions ALTER COLUMN submit_target DROP NOT NULL;        -- null for a checklist

ALTER TABLE form_definitions
  ADD CONSTRAINT form_definitions_kind_chk CHECK (kind IN ('form','checklist'));
ALTER TABLE form_definitions
  ADD CONSTRAINT form_definitions_target_chk CHECK ((kind = 'form') = (submit_target IS NOT NULL));
