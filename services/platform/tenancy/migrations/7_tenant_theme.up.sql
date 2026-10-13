-- Spec 043 (theming): the academy's Tenant Theme Input — logo pair, primary + accent colour,
-- radius step, typeface id, default mode and whether members may change mode. NULL = the
-- Academorix baseline. Validated by @academorix/theming before every write (tenancy/theme.ts).
--
-- INTEGRATION(049): this column is the pre-049 shape; 049's migration table moves it to the
-- settings key `branding.theme` (tenant scope). brand_color / logo_url stay until the console no
-- longer reads them (two releases), then 049 drops them.
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants ADD COLUMN theme jsonb NULL;

-- Backfill (design.md, Migrations 1): the stored brand colour becomes the primary, the stored
-- logo the light logo. Version 1 of the input object.
UPDATE tenants
   SET theme = jsonb_build_object(
         'version', 1,
         'primary', brand_color,
         'accent', NULL,
         'logo', jsonb_build_object('light', logo_url, 'dark', NULL),
         'radius', 'md',
         'fontId', NULL,
         'defaultMode', 'dark',
         'allowUserMode', true)
 WHERE theme IS NULL
   AND (logo_url IS NOT NULL OR brand_color ~* '^#[0-9a-f]{6}$');
