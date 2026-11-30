import { useFlag } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

/*
 * Settings → Website (ACA-1189): the site is edited in the Website editor (`/website`, plan
 * sites-builder-2026-11-12), so this card only points there. The classic in-page editor retired;
 * the stored site is unchanged. With `sites.builder` off the card says the editor isn't on yet;
 * a member who can't open the editor (`site.content.edit`, the console's `website` area) is told
 * who edits the site instead of being shown a button to a page they can't open.
 */
export function WebsiteEditorLink() {
  const t = useT();
  const navigate = useNavigate();
  const on = useFlag("sites.builder");
  const canOpen = useCanOpen();

  if (!on)
    return (
      <p className="type-small text-muted" data-testid="settings-website-off">
        {t("console.settings.specs.website.off")}
      </p>
    );
  if (!canOpen("/website"))
    return (
      <p className="type-small text-muted" data-testid="settings-website-owners">
        {t("console.settings.website.ownersOnly")}
      </p>
    );
  return (
    <Button
      data-testid="settings-website-open"
      size="sm"
      variant="primary"
      onPress={() => void navigate("/website")}
    >
      {t("console.website.oldPage.open")}
    </Button>
  );
}
