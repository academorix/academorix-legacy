import type { HostingChoice, HostingView } from "@academorix/oversight-api";
import { Cloud, CircleCheck, Server, Xmark } from "@gravity-ui/icons";
import { Label, Radio, RadioGroup } from "@heroui/react";
import type { ReactNode } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { useI18n } from "@/components/i18n/i18n";

/*
 * "Where your data lives" (design canvas, boards CcPilotSetup step 2 and CcPricing): the three
 * ways a cell can be run, as picture cards in one radio group. Every option keeps all the data in
 * the authority's own region. Running on the authority's own servers is drawn and never offered.
 * The one component is shared by the pilot set-up and the plan, which keep one choice.
 */
export function HostingPicker({
  hosting,
  onChange,
  disabled = false,
}: {
  hosting: HostingView;
  onChange: (choice: HostingChoice) => void;
  /** The choice is read only (the quote was accepted). */
  disabled?: boolean;
}) {
  const { t, text, format } = useI18n();
  const cell = text(hosting.cell);
  const cards: Record<
    HostingView["options"][number]["id"],
    { icon: ReactNode; title: string; body: string; status: ReactNode }
  > = {
    shared: {
      icon: <Cloud aria-hidden className="size-9" />,
      title: cell,
      body: t("oversight.hosting.shared.body", { provider: hosting.providerRegion }),
      status: (
        <StatusChip icon={CircleCheck} label={t("oversight.hosting.included")} tone="success" />
      ),
    },
    dedicated: {
      icon: <Server aria-hidden className="size-9" />,
      title: t("oversight.hosting.dedicated.title"),
      body: t("oversight.hosting.dedicated.body", { provider: hosting.providerRegion }),
      status: (
        <span className="text-sm font-semibold">
          {t("oversight.hosting.perYear", {
            amount: format.money({
              amountMinor: hosting.options.find((o) => o.id === "dedicated")?.feeMinor ?? 0,
              currency: hosting.currency,
            }),
          })}
        </span>
      ),
    },
    own: {
      icon: <Xmark aria-hidden className="size-9" />,
      title: t("oversight.hosting.own.title"),
      body: t("oversight.hosting.own.body"),
      status: <StatusChip icon={Xmark} label={t("oversight.hosting.notOffered")} tone="default" />,
    },
  };
  return (
    <RadioGroup
      className="w-full"
      isDisabled={disabled}
      value={hosting.choice}
      variant="secondary"
      onChange={(v) => {
        if (v === "shared" || v === "dedicated") onChange(v);
      }}
    >
      <Label>{t("oversight.hosting.label")}</Label>
      <div className="grid w-full gap-3 md:grid-cols-3">
        {hosting.options.map((o) => {
          const card = cards[o.id];
          return (
            <Radio key={o.id} className="mt-0! min-w-0" isDisabled={!o.offered} value={o.id}>
              <Radio.Content className="flex w-full flex-col gap-2.5 rounded-surface border border-separator p-4 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-foreground data-[selected=true]:bg-surface-secondary">
                <span
                  aria-hidden
                  className="grid h-24 place-items-center rounded-control bg-surface-tertiary text-muted"
                >
                  {card.icon}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>
                    <span className="text-sm font-semibold">{card.title}</span>
                  </span>
                  {card.status}
                </span>
                <span className="block text-xs text-muted">{card.body}</span>
              </Radio.Content>
            </Radio>
          );
        })}
      </div>
    </RadioGroup>
  );
}
