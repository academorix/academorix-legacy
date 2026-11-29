-- Row 2.8h (spec 049): the academy calendar (zone, season window, term breaks) now lives in the
-- Settings Service as `calendar.timeZone`, `calendar.season`, `calendar.breaks`
-- (settings-definitions.ts), read through settings-read.ts and written by PUT /schedule/calendar.
-- An academy's row is copied into Setting Values on its first read or write and deleted; nothing
-- writes this table any more. Drop it in a later migration once every academy has been moved.
COMMENT ON TABLE calendar_settings IS
  'RETIRED (2.8h): moved to Setting Values calendar.* on first access; drop when empty everywhere';
