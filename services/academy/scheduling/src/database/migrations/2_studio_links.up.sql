-- Coach Studio: the plan / lineup attached to a session (studio owns them; ids only here).
ALTER TABLE events ADD COLUMN session_plan_id text NULL;   -- spl_… (studio)
ALTER TABLE events ADD COLUMN lineup_id text NULL;         -- lnp_… (studio)
