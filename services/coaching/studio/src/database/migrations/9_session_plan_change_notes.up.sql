-- studio: a session plan's change notes (Coach Studio canvas, row 26 follow-up, CTO 28 Nov).
--
-- A save that sends no groups keeps the plan's groups and drops whoever has left since they were
-- saved (a player off the roster, a coach no longer on the team). Each such save adds one note,
-- newest first, the newest 20 kept: its time, its line ("Removed from groups: Kid1 F. (left the
-- squad)", "<coach> no longer coaches this team") and the ids of the people it names beside the
-- names they had then (PlanChangeNote in @academorix/domain). Same audience as the plan (the
-- team's staff; plans are never shared with athletes); never in a message, a notification,
-- analytics or the audit body (the audit records counts). Erased with the academy. Existing
-- plans have none (NULL).

ALTER TABLE session_plans ADD COLUMN change_notes jsonb NULL;
