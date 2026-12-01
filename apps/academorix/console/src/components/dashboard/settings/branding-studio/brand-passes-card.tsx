import { useWalletPasses } from "@academorix/api/react";
import type { ThemeOutput } from "@academorix/theming";

import { useI18n } from "@/components/i18n/i18n";

import { SettingsCard } from "../kit";
import type { PreviewMode } from "../branding-editor/preview-frame";
import { passSummary } from "./brand-model";
import { PassFace } from "./pass-face";

/*
 * Wallet pass design (R1-48): how the membership pass looks in Apple Wallet and Google Wallet,
 * drawn from the academy's unsaved-or-saved brand, light and dark. It is a preview of the look.
 * The only server data is the list of passes: how many are active, shown as a count when the
 * caller may read it. No pass is issued from here, and no pass template exists on the server, so
 * nothing on this card is editable beyond the brand itself.
 */
export function BrandPasses({
  output,
  academyName,
  mode,
}: {
  output: ThemeOutput;
  academyName: string;
  mode: PreviewMode;
}) {
  const { t } = useI18n();
  const passes = useWalletPasses();
  const summary = passes.data ? passSummary(passes.data.items) : null;
  return (
    <SettingsCard
      helper={t("console.brand.r148.pass.helper")}
      title={t("console.brand.r148.pass.title")}
    >
      <div className="space-y-4 px-4 pb-4 sm:px-5" data-testid="brand-passes">
        <div className="flex flex-wrap gap-5">
          <PassFace
            academyName={academyName}
            holder={t("console.brand.r148.pass.holderSlot")}
            mode={mode}
            output={output}
            platform="apple"
          />
          <PassFace
            academyName={academyName}
            holder={t("console.brand.r148.pass.holderSlot")}
            mode={mode}
            output={output}
            platform="google"
          />
        </div>
        {summary ? (
          <p className="type-small text-muted">
            {t("console.brand.r148.pass.count", {
              active: summary.active,
              revoked: summary.revoked,
            })}
          </p>
        ) : null}
      </div>
    </SettingsCard>
  );
}
