import type { BetaAccess } from "@academorix/oversight-api";
import { Flask } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { BetaStrip } from "@/components/beta-strip";
import { PoweredBy } from "@/components/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { useI18n } from "@/lib/i18n";

/*
 * The frame of the beta pages (design canvas, boards CcBetaAccess and CcBetaRequest): two
 * panels. The brand panel says this is Academorix Oversight in its beta, by invitation, with the
 * address the page is on and where its data is held; the other panel is the page's own content.
 * It stays in Academorix's own look: the beta is Academorix's, not an authority's.
 */
export function BetaFrame({
  access,
  host,
  children,
}: {
  access: BetaAccess;
  /** Which of the two addresses the page is on. */
  host: "beta" | "demo";
  children: ReactNode;
}) {
  const { t, text } = useI18n();
  const address = access.hosts[host];
  return (
    <div className="flex min-h-screen flex-col">
      <BetaStrip />
      <div className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <aside className="flex flex-col justify-between gap-10 bg-accent p-8 text-accent-foreground sm:p-12">
          <div className="space-y-3">
            <p className="text-lg font-semibold">{t("oversight.beta.frame.brand")}</p>
            <p className="inline-flex items-center gap-2 text-sm font-semibold">
              <Flask aria-hidden className="size-4" />
              {t("oversight.beta.frame.byInvitation")}
            </p>
          </div>
          <div className="max-w-md space-y-4">
            <p className="type-page-title text-4xl">{t("oversight.beta.frame.product")}</p>
            <p className="text-lg opacity-90">{t("oversight.beta.frame.pitch")}</p>
          </div>
          <p className="text-sm opacity-90">
            <span dir="ltr">{address}</span>
            {" · "}
            {t("oversight.beta.frame.region", { region: text(access.dataRegion) })}
          </p>
        </aside>
        <main className="flex flex-col p-6 sm:p-10">
          <div className="flex items-center justify-end gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-8">
            {children}
          </div>
          <PoweredBy className="justify-center" />
        </main>
      </div>
    </div>
  );
}
