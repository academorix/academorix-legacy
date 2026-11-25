-- Owner decision (full AI scope is day one, 12 Nov 2026; "everything is day one", 16 Nov 2026): the
-- "AI and analysis" topic on each sport page says Live. Migration 1 seeded these ten chips as Coming and
-- migration 5 did not reach them; the sport product bars no longer carry a coming flag, and the site
-- lets a chip from this service override the page, so without this the ten topics would still show
-- Coming. The public claim ("AI and analysis" is Live on ten sport pages) is the owner's decision, made
-- in the migration on purpose: it writes no `website_changes` row and no operator trail entry (no
-- operator made it), and it leaves `changed_by` NULL, so a later operator edit is still the first one.
-- A chip an operator has already edited (`changed_by` set) is left alone. Idempotent.
UPDATE website_status_chips
   SET status = 'live',
       changed_at = now()
 WHERE kind = 'topic'
   AND key LIKE '/sports/%#ai-and-analysis'
   AND status = 'coming'
   AND changed_by IS NULL;
