import { useTenantContext } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Eye } from "@gravity-ui/icons";

import { Crest, Frame } from "@/components/dashboard/settings/branding-editor/preview-frame";
import { StatusChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import { usePriceText } from "@/functions/price.function";

import { useStagedTheme } from "./samples";
import type { SurfaceProps } from "./slot-types";

/*
 * The invoice as families see it (canvas EditorTypeInvoice, "Invoice preview"): the preview
 * switcher's Invoice drawn as the A4 PDF, so the brand can be checked on paper before publishing.
 * The academy's colour marks the top; headings use the display face. Everything on it is a
 * sample (labelled "Sample"): a made-up invoice for a made-up family, never an academy's records.
 * Amounts are integer minor units in the academy's currency, through the console's price text.
 */

/** Made-up amounts in minor units: a month's fee, its VAT and the total. */
const FEE = 42_857;
const VAT = 2_143;

export function InvoicePaperSurface(_: SurfaceProps) {
  const t = useT();
  const { output } = useStagedTheme("light");
  const { tenant } = useTenant();
  const name = tenant?.name || t("console.onb.branding.yourAcademy");
  const price = usePriceText();
  const currency = useTenantContext().data?.tenant.reportingCurrency;
  const money = (amountMinor: number) => (currency ? price({ amountMinor, currency }) : "");

  return (
    <section
      aria-label={t("console.website.invoice.title")}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-1"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="type-body font-semibold!">{t("console.website.surface.invoice")}</h2>
        <StatusChip icon={Eye} label={t("console.website.sample.chip")} tone="default" />
      </div>
      <div className="rounded-surface bg-surface-secondary p-5">
        {output ? (
          <Frame
            className="mx-auto w-full max-w-[520px] shadow-overlay"
            mode="light"
            output={output}
          >
            <article
              aria-label={t("console.website.invoice.sample")}
              className="grid aspect-[210/297] w-full content-start gap-5 border-t-4 border-t-accent bg-background p-8 type-small text-foreground"
              lang="en"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  {output ? (
                    <Crest academyName={name} mode="light" output={output} size={28} />
                  ) : null}
                  <b className="truncate font-display">{name}</b>
                </span>
                <b className="font-display">
                  {t("console.website.invoice.number", { n: "INV-2026-1184" })}
                </b>
              </div>
              <div className="flex flex-wrap justify-between gap-3">
                <span>
                  {t("console.website.invoice.billTo", { name: "Fatima Al Zaabi" })}
                  <br />
                  {t("console.website.invoice.city")}
                </span>
                <span className="text-end">
                  {t("console.website.invoice.issued", { date: "1 Nov 2026" })}
                  <br />
                  {t("console.website.invoice.due", { date: "8 Nov 2026" })}
                  <br />
                  {t("console.website.invoice.trn", { trn: "100 0000 0000 003" })}
                </span>
              </div>
              <div>
                <div className="flex justify-between gap-3 border-b border-border pb-1.5 font-semibold">
                  <span>{t("console.website.invoice.item")}</span>
                  <span>{t("console.website.invoice.amount")}</span>
                </div>
                <ul className="m-0 list-none p-0">
                  <li className="flex justify-between gap-3 border-b border-separator py-1.5">
                    <span>{t("console.website.invoice.line")}</span>
                    <span className="tabular-nums">{money(FEE)}</span>
                  </li>
                  <li className="flex justify-between gap-3 border-b border-separator py-1.5">
                    <span>{t("console.website.invoice.vat")}</span>
                    <span className="tabular-nums">{money(VAT)}</span>
                  </li>
                  <li className="flex justify-between gap-3 py-1.5 font-bold">
                    <span>{t("console.website.invoice.total")}</span>
                    <span className="tabular-nums">{money(FEE + VAT)}</span>
                  </li>
                </ul>
              </div>
              <span>{t("console.website.invoice.pay", { academy: name })}</span>
            </article>
          </Frame>
        ) : null}
      </div>
      <p className="type-caption text-muted">{t("console.website.invoice.caption")}</p>
    </section>
  );
}
