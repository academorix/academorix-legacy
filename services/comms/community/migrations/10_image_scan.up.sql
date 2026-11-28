-- ACA-987 (COM-13, CTO decision 26 Nov): automated image moderation. A post with photos waits
-- for the image moderation provider's verdict (`image-scan.ts`); a flagged photo or a check that
-- can't finish holds the post for a moderator, it never removes anything. Codes only, never a
-- provider label or score. Existing posts keep NULL (not checked, shown as before).
ALTER TABLE posts ADD COLUMN image_scan text NULL;
ALTER TABLE posts ADD COLUMN image_scan_code text NULL;
ALTER TABLE posts ADD COLUMN image_scanned_at timestamptz NULL;
