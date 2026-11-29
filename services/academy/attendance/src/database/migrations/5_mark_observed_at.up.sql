-- attendance: when a mark was observed (the stale-mark rule).
-- A per-athlete mark from the offline queue carries the time the coach took it on the device.
-- `observed_at` is the newest observation applied to the mark; a queued mark older than it that
-- says something else is refused (`aborted`) instead of overwriting a later correction.
-- NULL = never observed (a pre-filled row, or a mark from before this migration): anything wins.

ALTER TABLE marks ADD COLUMN observed_at timestamptz NULL;
