import { useFlag } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { OrgHubRow } from "./org-hub";

/*
 * The old Settings → Website and Settings → Branding pages once the Website editor is on for the
 * academy (plan sites-builder-2026-11-12 §3 "Old editor"): one Notice pointing at the editor.
 * With `sites.builder` off it renders nothing, so both pages stay exactly as they are; and it
 * renders nothing for a member who can't open the editor (`site.content.edit`, the console's
 * `website` area), so no one is pointed at a page they can't open.
 */
export function WebsiteEditorNotice({
  page,
  className,
}: {
  page: "website" | "branding";
  className?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const on = useFlag("sites.builder");
  const canOpen = useCanOpen();
  if (!on || !canOpen("/website")) return null;
  const notice = (
    <Notice
      actions={
        <Button size="sm" variant="secondary" onPress={() => void navigate("/website")}>
          {t("console.website.oldPage.open")}
        </Button>
      }
      className={page === "website" ? undefined : className}
      data-testid="website-editor-notice"
      kind="info"
      title={t.dynamic(`console.website.oldPage.${page}.title`, page)}
    >
      {t.dynamic(`console.website.oldPage.${page}.body`, page)}
    </Notice>
  );
  if (page !== "website") return notice;
  // The Website page also lists the organisation's hub (board SiteOrgHub), for whoever may edit it.
  return (
    <div className={clsx("grid gap-2", className)}>
      {notice}
      <OrgHubRow />
    </div>
  );
}
