import { useMyAiCredits } from "@academorix/api/react";

import { useT } from "@/components/i18n/i18n";

import { MyAiChannelUsage } from "../../settings/ai-channel-usage";
import { AcademyCredits, MyCredits } from "../../settings/ai-credits-card";

/*
 * The Sidekick settings' Usage tab (plan ai-full-scope §8, Usage artboard): My usage for everyone
 * and, for whoever the server gave the Academy tab, the academy's month by feature and by member
 * with each member's limit (Change limits → `useSetMemberAiCap`), and where the person used AI
 * by channel with their outside assistants (ACA-2751, `MyAiChannelUsage`). Every figure is the server's
 * ledger (ADR 0038): credits only, never money; with `ai.credits.tokenPriced` off the server
 * answers in the legacy unit (one credit per answer) and member limits can't be set.
 */
export function UsageTab({
  academy,
  academyOnly = false,
}: {
  /** The server listed the Academy tab for this person. */
  academy: boolean;
  /** The Academy tab: only the academy's figures. */
  academyOnly?: boolean;
}) {
  const t = useT();
  const me = useMyAiCredits();
  if (me.isPending)
    return (
      <p className="type-small text-muted" role="status">
        {t("console.assistant.usage.loading")}
      </p>
    );
  return (
    <div className="space-y-4" data-testid="sidekick-usage">
      {me.data && !me.data.tokenPriced ? (
        <p className="type-small text-muted">{t("console.assistant.usage.legacy")}</p>
      ) : null}
      {academyOnly ? null : <MyCredits />}
      {academyOnly ? null : <MyAiChannelUsage />}
      {academy ? <AcademyCredits /> : null}
    </div>
  );
}
