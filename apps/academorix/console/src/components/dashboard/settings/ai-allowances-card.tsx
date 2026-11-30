import type { AiTopUpPackOffer, VideoTopUpPackOffer } from "@academorix/api";
import {
  useAcademyBilling,
  useAiAllowances,
  useBuyAiTopUp,
  useBuyVideoTopUp,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button, Label, ProgressBar } from "@heroui/react";

import { AiMark } from "@/components/platform/ai-mark";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

import { formatDate, formatNumber } from "../format";
import { meterView } from "./billing-usage-model";

/*
 * Settings → AI, the two allowances (owner decision 2026-11-12): a "Sidekick" meter (credits) and
 * a "Video Analytics" meter (videos), each with used / allowance / packs left, and each kind's pack
 * list with a Buy button for billing managers (Stripe Checkout, like the billing page). Owners and
 * admins only (the server's `canManage`; the endpoint re-checks). A pool switched off answers null
 * and shows nothing; with both off the card isn't drawn. Every figure is the server's ledger.
 * Packs on sale come from `GET /tenancy/billing` (none while their flag is off).
 */

export function AiAllowancesCard() {
  const { t } = useI18n();
  const q = useAiAllowances();
  const billing = useAcademyBilling();
  const a = q.data;
  if (!a || (!a.sidekick && !a.video)) return null;
  const b = billing.data;
  const canBuy = !!b && b.canManage && b.configured && !!b.subscription;
  return (
    <section
      aria-labelledby="ai-allowances"
      className="space-y-4 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-allowances"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-1.5 font-semibold" id="ai-allowances">
          <AiMark size={16} />
          {t("console.ai.allowances.title")}
        </h2>
        <p className="type-small text-muted">
          {t("console.ai.allowances.resets", { date: formatDate(a.resetsAt) })}
        </p>
      </div>

      {a.sidekick ? (
        <Meter
          label={t("console.ai.allowances.sidekick")}
          cap={a.sidekick.academyCap}
          limit={a.sidekick.allowance}
          packsLeft={a.sidekick.packsLeft}
          packsLine={
            a.sidekick.packsLeft > 0
              ? t("console.ai.allowances.sidekick.packsLeft", { count: a.sidekick.packsLeft })
              : null
          }
          testId="ai-allowance-sidekick"
          usedLine={
            a.sidekick.allowance === null
              ? t("console.ai.allowances.sidekick.usedNoLimit", {
                  used: formatNumber(a.sidekick.used),
                })
              : t("console.ai.allowances.sidekick.used", {
                  used: formatNumber(a.sidekick.used),
                  allowance: formatNumber(a.sidekick.allowance),
                })
          }
          used={a.sidekick.used}
        />
      ) : null}
      {a.sidekick && b && b.aiTopUps.packs.length > 0 ? (
        <CreditPacks canBuy={canBuy} packs={b.aiTopUps.packs} />
      ) : null}

      {a.video ? (
        <Meter
          label={t("console.ai.allowances.video")}
          cap={a.video.academyCap}
          limit={a.video.allowance}
          packsLeft={a.video.packsLeft}
          note={t("console.ai.allowances.video.unit", { minutes: a.video.minutesPerVideo })}
          packsLine={
            a.video.packsLeft > 0
              ? t("console.ai.allowances.video.packsLeft", { count: a.video.packsLeft })
              : null
          }
          running={
            a.video.reserved > 0
              ? t("console.ai.allowances.video.running", { count: a.video.reserved })
              : null
          }
          testId="ai-allowance-video"
          usedLine={t("console.ai.allowances.video.used", {
            used: formatNumber(a.video.used),
            count: a.video.allowance,
          })}
          used={a.video.used}
        />
      ) : null}
      {a.video && b && b.videoTopUps.packs.length > 0 ? (
        <VideoPacks canBuy={canBuy} packs={b.videoTopUps.packs} />
      ) : null}
    </section>
  );
}

function Meter(p: {
  label: string;
  used: number;
  limit: number | null;
  cap: number | null;
  packsLeft: number;
  usedLine: string;
  packsLine: string | null;
  note?: string;
  running?: string | null;
  testId: string;
}) {
  const { t } = useI18n();
  const view = meterView({
    used: p.used,
    allowance: p.limit,
    cap: p.cap,
    packsLeft: p.packsLeft,
  });
  const tone = view.tone;
  return (
    <div className="space-y-1.5" data-testid={p.testId}>
      {p.limit !== null && p.limit > 0 ? (
        <ProgressBar
          aria-label={p.label}
          color={tone === "default" ? "accent" : tone}
          maxValue={p.limit}
          value={Math.min(p.used, p.limit)}
        >
          <Label className="font-medium">{p.label}</Label>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : (
        <p className="font-medium">{p.label}</p>
      )}
      <p className="type-small tabular-nums">
        {p.usedLine}
        {view.state === "atCap" ? ` · ${t("console.billing.usage.atCap")}` : ""}
        {view.state === "usedUp" ? ` · ${t("console.ai.allowances.usedUp")}` : ""}
        {view.state === "overAllowance" ? ` · ${t("console.billing.usage.overAllowance")}` : ""}
        {view.state === "near" ? ` · ${t("console.ai.allowances.nearLimit")}` : ""}
      </p>
      {view.cap !== null ? (
        <p className="type-small text-muted tabular-nums" data-testid={`${p.testId}-cap`}>
          {t("console.billing.usage.cap", { cap: formatNumber(view.cap) })}
          {view.overAllowance > 0
            ? ` · ${t("console.billing.usage.overCovered", { count: formatNumber(view.overAllowance) })}`
            : ""}
        </p>
      ) : view.overAllowance > 0 ? (
        <p className="type-small text-muted tabular-nums">
          {t("console.billing.usage.overCovered", { count: formatNumber(view.overAllowance) })}
        </p>
      ) : null}
      {p.running || p.packsLine || p.note ? (
        <p className="type-small text-muted">
          {[p.running, p.packsLine, p.note].filter(Boolean).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

const back = () => `${window.location.origin}/settings/ai`;

function CreditPacks({ packs, canBuy }: { packs: readonly AiTopUpPackOffer[]; canBuy: boolean }) {
  const { t, locale } = useI18n();
  const buy = useBuyAiTopUp();
  const purchase = async (pack: AiTopUpPackOffer["id"]) => {
    try {
      const r = await buy.mutateAsync({
        pack,
        successUrl: `${back()}?checkout=done`,
        cancelUrl: `${back()}?checkout=cancelled`,
      });
      window.location.assign(r.checkoutUrl);
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <PackList
      title={t("console.ai.allowances.sidekick.packs")}
      items={packs.map((p) => {
        const price = formatMoney(p.price, locale);
        return {
          id: p.id,
          label: t("console.ai.allowances.sidekick.pack", { count: p.credits }),
          price,
          buyLabel: t("console.ai.allowances.sidekick.buyLabel", { count: p.credits, price }),
          onBuy: canBuy ? () => void purchase(p.id) : null,
        };
      })}
      pending={buy.isPending}
    />
  );
}

function VideoPacks({ packs, canBuy }: { packs: readonly VideoTopUpPackOffer[]; canBuy: boolean }) {
  const { t, locale } = useI18n();
  const buy = useBuyVideoTopUp();
  const purchase = async (pack: VideoTopUpPackOffer["id"]) => {
    try {
      const r = await buy.mutateAsync({
        pack,
        successUrl: `${back()}?checkout=done`,
        cancelUrl: `${back()}?checkout=cancelled`,
      });
      window.location.assign(r.checkoutUrl);
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <PackList
      title={t("console.ai.allowances.video.packs")}
      items={packs.map((p) => {
        const price = formatMoney(p.price, locale);
        return {
          id: p.id,
          label: t("console.ai.allowances.video.pack", { count: p.videos }),
          price,
          buyLabel: t("console.ai.allowances.video.buyLabel", { count: p.videos, price }),
          onBuy: canBuy ? () => void purchase(p.id) : null,
        };
      })}
      pending={buy.isPending}
    />
  );
}

function PackList(p: {
  title: string;
  pending: boolean;
  items: {
    id: string;
    label: string;
    price: string;
    buyLabel: string;
    onBuy: (() => void) | null;
  }[];
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1">
      <h3 className="type-small font-semibold">{p.title}</h3>
      <ul className="divide-y divide-separator">
        {p.items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{i.label}</span>
            <span className="flex items-center gap-3">
              <span className="type-data tabular-nums">{i.price}</span>
              {i.onBuy ? (
                <Button
                  aria-label={i.buyLabel}
                  className="min-h-11 sm:min-h-9"
                  isDisabled={p.pending}
                  size="sm"
                  variant="secondary"
                  onPress={i.onBuy}
                >
                  {t("console.ai.allowances.buy")}
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="type-small text-muted">{t("console.ai.allowances.packsValid")}</p>
    </div>
  );
}
