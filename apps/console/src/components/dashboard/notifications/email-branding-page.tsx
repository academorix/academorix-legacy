import { useAdminNotificationSettings, useFlag } from "@academorix/api/react";

import { useT } from "@/lib/i18n";

import { BrandingAreaNav } from "../settings/branding-area-nav";
import { SettingsPage } from "../settings/kit";
import { ErrorNote } from "../ui";
import { EmailBrandingCard } from "./email-branding-card";

/*
 * Settings → Branding → Email (/settings/branding/email, backlog E14). The email preview card
 * lived under Notifications; it sits in the Branding area now, next to the console and website
 * branding it draws from. `canEdit` is the server's answer for the notification settings.
 */
export function EmailBrandingSettingsPage() {
  const t = useT();
  const enabled = useFlag("academyBranding");
  const q = useAdminNotificationSettings();
  if (!enabled) return null;
  return (
    <SettingsPage
      editing="academy-wide"
      description={t("console.settings.branding.email.description")}
      title={t("console.settings.branding.email.title")}
    >
      <BrandingAreaNav />
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <EmailBrandingCard readOnly={q.data ? !q.data.canEdit : true} />
      )}
    </SettingsPage>
  );
}
