-- activity: comments anchored on a Coach Studio board (X.76). A board thread is Activity on the
-- `board` record type; a top-level comment may carry an anchor — a point on the board (metres on
-- its surface) and, optionally, the element it is about, so the pin follows that element as it
-- moves. Null for every other record type and for replies. No personal data (ids + numbers).

ALTER TABLE activity_comments
  ADD COLUMN anchor jsonb NULL;                    -- { elementId: string | null, x: number, y: number }
