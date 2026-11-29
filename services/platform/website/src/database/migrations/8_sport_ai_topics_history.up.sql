-- ACA-1309 (WEB-T18): migration 7 turned the ten sport "AI and analysis" topic chips Live with no history
-- row, no reason and no approver on record. This writes what migration 7 left out, so the Ops status history
-- shows who decided, why and when:
--   * one `website_changes` row per chip (subject `status`, action `owner_decision`, coming -> live, field
--     `status`), dated with the chip's own `changed_at` (when migration 7 flipped it);
--   * the actor is the nil user id: no operator made the change. The owner decided it (full AI scope is day
--     one, 12 Nov 2026; "everything is day one", 16 Nov 2026), and the owner's decision stands in for the
--     second operator's approval, as the reason says;
--   * the chip's own `reason` gets the same sentence where it is still empty.
-- Only the ten known keys, and only a chip still as migration 7 left it (Live, `changed_by` NULL): a chip an
-- operator has edited since has its own history and is left alone, and `changed_by` stays NULL so a later
-- operator edit is still the first one. Idempotent: a chip that already has an `owner_decision` row gets
-- no second one.
WITH chips AS (
  SELECT key, changed_at
    FROM website_status_chips
   WHERE kind = 'topic'
     AND status = 'live'
     AND changed_by IS NULL
     AND key IN (
       '/sports/athletics#ai-and-analysis',
       '/sports/basketball#ai-and-analysis',
       '/sports/football#ai-and-analysis',
       '/sports/gymnastics#ai-and-analysis',
       '/sports/handball#ai-and-analysis',
       '/sports/karate#ai-and-analysis',
       '/sports/padel#ai-and-analysis',
       '/sports/swimming#ai-and-analysis',
       '/sports/tennis#ai-and-analysis',
       '/sports/volleyball#ai-and-analysis'
     )
)
INSERT INTO website_changes (id, subject, subject_key, subject_id, action, from_state, to_state, fields, version, reason, actor_user_id, at)
SELECT gen_random_uuid(), 'status', c.key, NULL, 'owner_decision', 'coming', 'live', ARRAY['status']::text[], NULL,
       'Owner decision (12 and 16 Nov 2026): full AI scope is day one, so "AI and analysis" says Live on every sport page. Set by migration 7; the owner''s decision is the approval.',
       '00000000-0000-0000-0000-000000000000'::uuid, c.changed_at
  FROM chips c
 WHERE NOT EXISTS (
   SELECT 1 FROM website_changes h
    WHERE h.subject = 'status' AND h.subject_key = c.key AND h.action = 'owner_decision'
 );

UPDATE website_status_chips
   SET reason = 'Owner decision (12 and 16 Nov 2026): full AI scope is day one, so "AI and analysis" says Live on every sport page. Set by migration 7; the owner''s decision is the approval.'
 WHERE kind = 'topic'
   AND status = 'live'
   AND changed_by IS NULL
   AND reason IS NULL
   AND key IN (
     '/sports/athletics#ai-and-analysis',
     '/sports/basketball#ai-and-analysis',
     '/sports/football#ai-and-analysis',
     '/sports/gymnastics#ai-and-analysis',
     '/sports/handball#ai-and-analysis',
     '/sports/karate#ai-and-analysis',
     '/sports/padel#ai-and-analysis',
     '/sports/swimming#ai-and-analysis',
     '/sports/tennis#ai-and-analysis',
     '/sports/volleyball#ai-and-analysis'
   );
