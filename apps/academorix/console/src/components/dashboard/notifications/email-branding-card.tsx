import { notify } from "@/components/platform/notify";
import { EMAIL_BRANDING_TEMPLATES, isApiError, type EmailBrandingTemplate } from "@academorix/api";
import { useEmailBrandingPreview, useSendEmailBrandingTest } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { SettingsCard } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { EnumCombobox } from "../pickers";

/*
 * #65: Settings → Notifications → Email branding. Shows each email families and staff get
 * (sign-in link, invite, reset, verify, invoice, receipt, reminder) exactly as it is rendered:
 * the server builds it in this academy's frame from the saved branding (logo pair, colours,
 * footer contact) with sample content. "Send me a test" mails it to the signed-in admin only.
 * The HTML sits in a fully sandboxed frame (no scripts, no same-origin).
 */

const LANGUAGES = ["", "en", "ar", "ru"] as const;

export function EmailBrandingCard({ readOnly }: { readOnly: boolean }) {
  const t = useT();
  const [template, setTemplate] = useState<EmailBrandingTemplate>("magic-link");
  const [locale, setLocale] = useState<(typeof LANGUAGES)[number]>("");
  const q = useEmailBrandingPreview(template, locale);
  const send = useSendEmailBrandingTest();
  const name = (k: EmailBrandingTemplate) =>
    t(`console.ops.notifications.emailBranding.template.${k}`);

  const onTest = async () => {
    try {
      const r = await send.mutateAsync({ template, ...(locale ? { locale } : {}) });
      if (r.status === "sent") notify.success(t("console.ops.notifications.emailBranding.sent"));
      else
        notify.warning(t("console.ops.notifications.emailBranding.notSent"), {
          description: r.note ?? undefined,
        });
    } catch (e) {
      notify.danger(t("console.ops.notifications.emailBranding.notSent"), {
        description: isApiError(e) ? e.message : t("console.ops.notifications.settings.tryAgain"),
      });
    }
  };

  return (
    <SettingsCard
      helper={
        <>
          {t("console.ops.notifications.emailBranding.helper")}{" "}
          <Link className="text-link" to="/settings/branding">
            {t("console.ops.notifications.emailBranding.editBranding")}
          </Link>
        </>
      }
      title={t("console.ops.notifications.emailBranding.title")}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <EnumCombobox
            className="w-full sm:w-64"
            label={t("console.ops.notifications.emailBranding.email")}
            options={EMAIL_BRANDING_TEMPLATES.map((k) => ({ id: k, label: name(k) }))}
            value={template}
            onChange={(k) => k && setTemplate(k as EmailBrandingTemplate)}
          />
          <EnumCombobox
            className="w-full sm:w-48"
            label={t("console.ops.notifications.emailBranding.language")}
            options={LANGUAGES.map((l) => ({
              id: l || "academy",
              label: t(`console.ops.notifications.emailBranding.language.${l || "academy"}`),
            }))}
            value={locale || "academy"}
            onChange={(k) =>
              k && setLocale(k === "academy" ? "" : (k as (typeof LANGUAGES)[number]))
            }
          />
          {readOnly ? null : (
            <Button
              aria-label={t("console.ops.notifications.emailBranding.sendTestOf", {
                email: name(template),
              })}
              isPending={send.isPending}
              variant="secondary"
              onPress={() => void onTest()}
            >
              {t("console.ops.notifications.emailBranding.sendTest")}
            </Button>
          )}
        </div>
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <FormSkeleton label={t("console.ops.notifications.emailBranding.loading")} rows={4} />
        ) : (
          <div className="overflow-hidden rounded-surface border border-separator">
            <p className="type-small border-b border-separator bg-surface px-4 py-2">
              <span className="text-muted">
                {t("console.ops.notifications.emailBranding.subject")}{" "}
              </span>
              <span className="font-medium" dir="auto">
                {q.data.subject}
              </span>
            </p>
            <iframe
              className="block h-[640px] w-full bg-white"
              sandbox=""
              srcDoc={q.data.html}
              title={t("console.ops.notifications.emailBranding.previewOf", {
                email: name(template),
              })}
            />
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
