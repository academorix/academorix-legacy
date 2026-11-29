-- Per-thread mute (G.8). On the member row, so it inherits thread_members' RLS (ENABLE + FORCE,
-- tenant policy). NULL = not muted; "forever" is 9999-12-31. Silences push / email / SMS only.
ALTER TABLE thread_members ADD COLUMN muted_until timestamptz NULL;
