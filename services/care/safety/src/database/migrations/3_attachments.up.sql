-- Row 15.30: files on care records, kept as public file ids (the bytes live in platform/files,
-- owned by the record): photos / scans on an incident report, and evidence on a safeguarding
-- case (sealed to the case's readers; the raiser can't read it back).
ALTER TABLE incidents ADD COLUMN attachment_file_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE safeguarding_cases ADD COLUMN evidence_file_ids text[] NOT NULL DEFAULT '{}';
