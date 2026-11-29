-- Which switches the editor changed in a staged team row (hr-36). NULL = a row from before this column: the three marketing switches only, never Results (competition's).
-- Number 42: 41 is the staff declaration (site_staff_declaration), which reached the
-- branch first. Booleans' names only, no person; RLS is the table's own
-- (migration 32) and is unchanged by an added column.
ALTER TABLE site_team_staged ADD COLUMN touched text[];
