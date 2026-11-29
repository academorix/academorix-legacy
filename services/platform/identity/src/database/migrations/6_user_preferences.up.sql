-- Spec 043 (theming): a member's Appearance Preference — mode, colour preset and text size —
-- one row per user, so a new device inherits it on sign-in (8.7). Global by design, like "user"
-- and known_devices: it belongs to the person, not to an academy (the academy's mode lock is
-- applied when the theme is computed, never stored here). Access is owner-only in code
-- (identity/appearance.ts reads and writes the caller's own row only).
--
-- INTEGRATION(049): the pre-049 shape; 049 moves it to the user-scope keys
-- appearance.mode / appearance.preset / appearance.textSize.
CREATE TABLE user_preferences (
  user_id     text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  mode        text NOT NULL CHECK (mode IN ('light', 'dark', 'system')),
  preset      text NOT NULL CHECK (preset ~ '^[a-z]{2,24}$'),   -- 'academy' or a Product Name
  text_size   text NOT NULL CHECK (text_size IN ('sm', 'md', 'lg', 'xl')),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
