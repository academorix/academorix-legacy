-- Row 20.14: a bulk send runs as a background job for the member who sent it ("Running" group,
-- then a done notification). The job id (bgj_…) lives on the campaign until its occurrence ends.
ALTER TABLE campaigns ADD COLUMN job_id text NULL;
