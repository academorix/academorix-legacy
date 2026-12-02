import { useTenantTheme, useWalletPasses } from "@academorix/api/react";
import { EMPTY_TENANT_THEME, previewTheme, readTenantTheme } from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { useMemo } from "react";

import { LifecycleChip } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";
import { THEME_DEFS } from "@/functions/theme-defs.function";

import { passSummary } from "../settings/branding-studio/brand-model";
import { PassFace } from "../settings/branding-studio/pass-face";

/*
 * The pass a member shows at the desk (R1-48): the membership pass in the academy's brand for
 * one member, with whether the server lists an active pass for them. Only what the server returns
 * is read (the pass list; a pass is issued by the member or a parent in the family app, never
 * from here). `athleteId` and `memberName` come from the record the desk is showing. The list
 * answers for the signed-in person's own passes, so a desk user sees "no pass listed" for a
 * member whose pass is not theirs: the card says "No pass listed", never "no pass".
 */
export function WalletPasses({ athleteId, memberName }: { athleteId: string; memberName: string }) {
  const { t } = useI18n();
  const passes = useWalletPasses();
  const view = useTenantTheme();
  const { tenant } = useTenant();
  const { resolvedTheme } = useTheme();
  const output = useMemo(
    () =>
      previewTheme(
        (view.data ? readTenantTheme(view.data.theme) : null) ?? EMPTY_TENANT_THEME,
        { mode: resolvedTheme, preset: "academy", textSize: "md" },
        THEME_DEFS,
      ),
    [view.data, resolvedTheme],
  );
  const summary = passes.data ? passSummary(passes.data.items, athleteId) : null;
  return (
    <section
      aria-label={t("console.brand.r148.desk.title")}
      className="space-y-3"
      data-testid="desk-wallet-pass"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-small font-semibold">{t("console.brand.r148.desk.title")}</h3>
        {summary ? (
          <LifecycleChip
            label={t(
              summary.current ? "console.brand.r148.desk.active" : "console.brand.r148.desk.none",
            )}
            status={summary.current ? "active" : "inactive"}
          />
        ) : null}
      </div>
      <PassFace
        academyName={tenant?.name ?? ""}
        holder={memberName}
        mode={resolvedTheme}
        output={output}
        platform="apple"
      />
    </section>
  );
}
