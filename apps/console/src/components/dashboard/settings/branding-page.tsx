import { useFlag, useTenantTheme } from "@academorix/api/react";
import { EMPTY_TENANT_THEME, readTenantTheme } from "@academorix/theming";

import { WebsiteEditorNotice } from "@/components/website/old-page-notice";
import { useI18n } from "@/lib/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { BrandingEditor } from "./branding-editor/editor";
import { FrameworkCards } from "./framework/framework-page";
import { BrandingAddressCard } from "./branding-address-card";
import { BrandingAreaNav } from "./branding-area-nav";
import { BrandingDocumentsCard } from "./branding-documents-card";
import { BrandStudioCards } from "./branding-studio/brand-studio-cards";
import { SettingsPage } from "./kit";
import { ReplyToVerificationCard } from "./reply-to-card";

/*
 * Settings → Branding (spec 043, requirement 7; ACA-2644, boards BrandStudio and BrandPreview): the
 * academy's Tenant Theme Input as the Branding studio, in three tabs — "Crest and colours" (the form
 * and the sticky live sample), "Preview" (the preview wall) and "Web address and email" — with an
 * idempotent save from the save bar, server refusals mapped back to their control, and "Reset to
 * Academorix look" behind a confirmation.
 *
 * Branding is on every plan (owner, 2026-10-04); the plan capability `academyBranding`
 * (spec 042, `useFlag`) can gate it per plan later — off, the page renders nothing.
 * It is the Custom Page of the settings key `branding.theme` (stored in the Settings Service;
 * saved through `PATCH /tenancy/theme`, which validates, gates by plan and audits).
 */

export function BrandingSettingsPage() {
  const { t } = useI18n();
  const view = useTenantTheme();
  const enabled = useFlag("academyBranding");
  if (!enabled) return null;
  return (
    <SettingsPage
      editing="academy-wide"
      wide
      description={t("theming.branding.description")}
      title={t("theming.branding.title")}
    >
      {/* With `sites.builder` on: brand edits in the Website editor wait for its Publish. */}
      <WebsiteEditorNotice page="branding" />
      {view.isPending ? (
        <FormSkeleton label={t("console.settings.loading")} rows={6} />
      ) : view.isError ? (
        <ErrorNote error={view.error} onRetry={() => void view.refetch()} />
      ) : (
        <BrandingEditor
          key={JSON.stringify(view.data.theme)}
          addressTab={<AddressTab />}
          canEdit={view.data.canEdit}
          saved={readTenantTheme(view.data.theme) ?? EMPTY_TENANT_THEME}
        />
      )}
    </SettingsPage>
  );
}

/** "Web address and email": the cards that save themselves, in the normal settings reading width. */
function AddressTab() {
  return (
    <>
      {/* The Email and Website pages of the one Branding area (backlog E14). */}
      <BrandingAreaNav />
      {/* R1-28: the academy's own address, read only, with the add-on in Apps. */}
      <BrandingAddressCard />
      {/* spec 057 V.7: email sender and reply-to, then the code that confirms the reply-to. */}
      <FrameworkCards groups={["email"]} page="branding" scope="tenant" />
      <ReplyToVerificationCard />
      {/* Row 12.33: the footer line on invoice and receipt PDFs. */}
      <BrandingDocumentsCard />
      {/* spec 057 V.12: the academy home-screen icon and its "members can change it" lock. */}
      <FrameworkCards groups={["icon"]} page="appearance" scope="tenant" />
      {/* spec 057 V.18: the push short name and its switch (and the operator's fallback). */}
      <FrameworkCards groups={["platform", "push"]} page="branding" scope="tenant" />
      {/* R1-48: the kit and where it is used, the wallet pass look, white label, address states, own app (Coming). */}
      <BrandStudioCards />
    </>
  );
}
