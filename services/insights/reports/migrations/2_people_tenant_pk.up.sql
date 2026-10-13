-- A user can belong to several academies: one directory row per (tenant, user), not per user.
-- Before this, tenant B saving a report as a user who is also in tenant A hit a duplicate key.
ALTER TABLE rpt_people DROP CONSTRAINT rpt_people_pkey;
ALTER TABLE rpt_people ADD PRIMARY KEY (tenant_id, user_id);
