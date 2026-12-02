import type { GuardianReturnConfirmTier } from "@academorix/api";
import { Link } from "react-router";

import { Notice } from "@/components/platform/notice";
import { useI18n } from "@/components/i18n/i18n";

import { guardianReturnTierNotice } from "./guardian-return-model";

/*
 * The up-front line on a guardian's return (ACA-2769 k2 ADDITIONS (1)): "This return needs your
 * safeguarding lead", or, when the academy has none yet, "Assign a safeguarding lead in Settings →
 * Safeguarding first" with a link there. One `Notice` (ui.md: icon, soft tint, one sentence, one
 * action; not dismissable, it says why the confirm is refused). The case is the server's
 * (`confirmTier`), never worked out here; a `standard` return shows nothing.
 */
export function GuardianReturnTierNotice({ tier }: { tier: GuardianReturnConfirmTier }) {
  const { t } = useI18n();
  const notice = guardianReturnTierNotice(tier);
  if (!notice) return null;
  return (
    <Notice
      actions={
        notice.action ? (
          <Link className="type-small font-medium text-link underline" to={notice.action.to}>
            {t(notice.action.labelKey)}
          </Link>
        ) : undefined
      }
      data-testid="guardian-return-tier"
      kind={notice.kind}
      layout="card"
    >
      {t(notice.messageKey)}
    </Notice>
  );
}
