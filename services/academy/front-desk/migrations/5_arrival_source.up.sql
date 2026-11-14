-- Re-review N5 (check-in station): which surface recorded an arrival. 'desk' = the reception desk or
-- a head coach's board (every row so far); 'station' = the check-in station.
ALTER TABLE desk_arrivals ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'desk';
