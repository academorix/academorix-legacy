import { isApiError, type SiteEditorV2View } from "@academorix/api";
import { useFlag, useSiteEditorV2 } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";

import { siteOrigin } from "../website-model";

/*
 * What every widget screen reads: the switches (`sites.widgets`, and `sites.builder` for the
 * published website the widgets show), the website as the editor's own hook gives it
 * (`GET /marketing/site/v2`: the published copy and `canEdit`), and the academy's site address,
 * built the same way the Website editor builds it.
 */

/** The sites apex (`<slug>.<apex>`) and, for local work, an explicit site origin. */
const SITES_APEX = (import.meta.env.VITE_SITES_APEX as string | undefined) ?? null;
const SITES_ORIGIN = (import.meta.env.VITE_SITES_PREVIEW_ORIGIN as string | undefined) ?? null;

export type WidgetsSite =
  | { state: "off" }
  | { state: "no-builder" }
  | { state: "loading" }
  | { state: "error"; error: unknown; retry: () => void }
  | { state: "denied" }
  | {
      state: "ready";
      view: SiteEditorV2View;
      /** `https://<slug>.<sites apex>`, or null when this console has no site address set up. */
      origin: string | null;
      academyName: string;
    };

export function useWidgetsSite(): WidgetsSite {
  const on = useFlag("sites.widgets");
  const builder = useFlag("sites.builder");
  const q = useSiteEditorV2({ enabled: on && builder });
  const { tenant } = useTenant();
  if (!on) return { state: "off" };
  if (!builder) return { state: "no-builder" };
  if (q.isPending) return { state: "loading" };
  if (q.isError)
    return isApiError(q.error, "permission_denied")
      ? { state: "denied" }
      : { state: "error", error: q.error, retry: () => void q.refetch() };
  if (!q.data.canEdit) return { state: "denied" };
  return {
    state: "ready",
    view: q.data,
    origin: siteOrigin(tenant?.slug, SITES_APEX, SITES_ORIGIN),
    academyName: tenant?.name ?? "",
  };
}
