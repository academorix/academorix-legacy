-- Which switches the editor changed in a staged team row (hr-36). NULL = a row from before this column: the three marketing switches only, never Results (competition's).
-- Number 41: 40 is the highest at the time of writing (the older land branches carried a different
-- 41, dropped in W1); re-check at merge. Booleans' names only, no person; RLS is the table's own
-- (migration 32) and is unchanged by an added column.
ALTER TABLE site_team_staged ADD COLUMN touched text[];
