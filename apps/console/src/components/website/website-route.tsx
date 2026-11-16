import { isApiError } from "@academorix/api";
import {
  useFlag,
  useRefreshMemberConfig,
  useSiteCoeditEnabled,
  useSiteEditorV2,
} from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Spinner } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState, ErrorState, Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { WebsiteEditor } from "./editor";
import { WEBSITE_SLOTS } from "./slots";
import { previewMissing, siteOrigin } from "./website-model";
import { WebsiteStrings } from "./website-strings";

/*
 * Route: /website — the academy Website editor (plan sites-builder-2026-11-12 §3), behind
 * `sites.builder`. With the flag off this page says the editor isn't available and points at
 * Settings → Website (the server refuses every v2 call too). Owners and admins edit; anyone else
 * gets the server's refusal in words.
 *
 * With `sites.coedit` too (Stage 3b, plan §18) the editor binds to the shared live draft instead of
 * the autosave; with it off the editor is 3a's, unchanged.
 */

/** The sites apex (`<slug>.<apex>`) and, for local work, an explicit site origin. */
const SITES_APEX = (import.meta.env.VITE_SITES_APEX as string | undefined) ?? null;
const SITES_ORIGIN = (import.meta.env.VITE_SITES_PREVIEW_ORIGIN as string | undefined) ?? null;

export function WebsiteEditorRoute() {
  // The editor's strings are a lazy part of the catalogue (website-strings.tsx).
  return (
    <WebsiteStrings>
      <WebsiteRouteBody />
    </WebsiteStrings>
  );
}

function WebsiteRouteBody() {
  const t = useT();
  const on = useFlag("sites.builder");
  const q = useSiteEditorV2({ enabled: on });
  const coedit = useSiteCoeditEnabled();
  const { tenant } = useTenant();
  // A conflict or a return to the classic site reloads the editor from the server's copy.
  const [generation, setGeneration] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [reopened, setReopened] = useState(false);
  const refreshConfig = useRefreshMemberConfig();

  if (!on)
    return (
      <EmptyState
        action={
          <Link className="type-small font-semibold! text-link underline" to="/settings/website">
            {t("console.website.off.action")}
          </Link>
        }
        pictogram="venue"
        title={t("console.website.off.title")}
        why={t("console.website.off.why")}
      />
    );
  if (q.isPending)
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner aria-label={t("console.settings.website.loading")} />
      </div>
    );
  if (q.isError)
    return isApiError(q.error, "permission_denied") ? (
      <EmptyState pictogram="venue" title={t("console.settings.website.ownersOnly")} />
    ) : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  if (!q.data.canEdit)
    return <EmptyState pictogram="venue" title={t("console.settings.website.ownersOnly")} />;

  const reload = (afterConflict: boolean) =>
    void q.refetch().then(() => {
      setGeneration((g) => g + 1);
      setConflict(afterConflict);
      setReopened(false);
    });

  // The shared draft was closed by the server (not_found: the permission or `sites.coedit` went
  // away). Re-read the flags first so a flag turned off mid-session loads 3a's editor instead of
  // reconnecting and being refused again; the notice is neutral, not the conflict banner.
  const onClosed = () =>
    void refreshConfig()
      .catch(() => undefined)
      .then(() => q.refetch())
      .then(() => {
        setGeneration((g) => g + 1);
        setConflict(false);
        setReopened(true);
      });

  return (
    <WebsiteEditor
      key={coedit ? `shared:${generation}` : generation}
      academyName={tenant?.name ?? ""}
      banner={
        reopened ? (
          <Notice
            dismissLabel={t("console.website.conflict.dismiss")}
            kind="info"
            layout="banner"
            onDismiss={() => setReopened(false)}
          >
            {t("console.website.coedit.reloaded")}
          </Notice>
        ) : conflict ? (
          <Notice
            dismissLabel={t("console.website.conflict.dismiss")}
            kind="warning"
            layout="banner"
            title={t("console.website.conflict.title")}
            onDismiss={() => setConflict(false)}
          >
            {t("console.website.conflict.body")}
          </Notice>
        ) : null
      }
      previewMissing={previewMissing(tenant?.slug, SITES_APEX, SITES_ORIGIN)}
      siteOrigin={siteOrigin(tenant?.slug, SITES_APEX, SITES_ORIGIN)}
      coedit={coedit}
      slots={WEBSITE_SLOTS}
      view={q.data}
      onClosed={onClosed}
      onConflict={() => reload(true)}
      onReverted={() => reload(false)}
    />
  );
}
