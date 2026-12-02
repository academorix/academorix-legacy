import type {
  OperatorDpaAcceptance,
  OperatorInvoice,
  OperatorOwner,
  OperatorPayout,
  OperatorTenantDetail,
} from "@academorix/api";
import { TagChip } from "@/components/tag-chip/tag-chip";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import {
  useMarkAcademyLive,
  useOperatorAcademyAiHealth,
  useOperatorTenant,
  useOperatorTenantAction,
  useOperatorTenantPayments,
  useSetAcademySuspended,
  useSupportSession,
  type OperatorTenantAction,
} from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  isAcademyPlanId,
  opsCouponProblem,
} from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  buttonVariants,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  Link as HeroLink,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { ArrowRight } from "@gravity-ui/icons";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state/academy-state";
import { DataRegionName } from "@/components/data-region/data-region";
import { AiAction } from "@/components/ai-action/ai-action";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { CountChip } from "@/components/count-chip/count-chip";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { FoundingOfferSection } from "@/components/founding-offer/founding-offer";
import { StackingSection } from "@/components/code-field/stacking-section";
import { AcademyAddOnsSection } from "@/components/code-field/academy-add-ons";
import { ModuleFlags } from "@/components/module-flags/module-flags";
import { SafeguardingLeadConfirmations } from "@/components/code-field/safeguarding-lead-confirmations";
import { TypeModules } from "@/components/type-modules/type-modules";
import {
  cardBrandName,
  cardExpired,
  cardExpiry,
  invoiceStatusKey,
  invoiceTone,
} from "@/functions/academy-billing";
import { academyBrief, toneOf, type BriefAction, type BriefFact } from "@/functions/academy-brief";
import { ACADEMY_TABS, academyTabOf, memberCount, withAcademyTab } from "@/functions/academy-tabs";
import { canDo } from "@/functions/capabilities.function";
import { creditAmountMinor } from "@/functions/credit-amount.function";
import {
  liveNoticeKey,
  reasonOk as reasonValid,
  type LiveResult,
} from "@/functions/go-live.function";
import { useI18n } from "@/components/i18n/i18n";
import { accountActions, billingOf, lifecycleOf, liveLine } from "@/functions/lifecycle.function";
import { timelineOf } from "@/functions/timeline.function";
import {
  ActionError,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  Trail,
} from "@/components/ui";

import { CountryReview, hasCountryMismatch } from "./country-review";

/*
 * One academy (feedback #62): overview, owners (name + masked address), plan & subscription,
 * usage against the plan, Academorix Pay (with the live Stripe balance and recent payouts, read
 * on demand and recorded in the trail), the add-ons it runs (an Ops grant of the own domain,
 * ACA-2501), open support access, flag overrides and the operator trail — and the account
 * actions, each with a reason the server audits. No member or athlete
 * data: that needs a Support Grant, which this page can only REQUEST from the owners.
 *
 * Board OpsAcademy: the plan and the region sit beside the lifecycle in the header, "Change plan" is
 * a header button, and the page is six tabs (Overview, Subscription, Payments, Members, Switches,
 * Activity) whose choice lives in the address (`?tab=`, `lib/academy-tabs.ts`).
 *
 * ACA-2634: the Overview opens with the Assistant brief (worked out from the academy's figures,
 * `lib/academy-brief.ts`, with up to three next steps that only open a tab, draft an internal note or
 * ask for the health summary) and four tiles: athletes, staff logins, AI credits used and text
 * messages used this month. The Subscription tab adds the price, a held price and the card; the
 * Payments tab the academy's own subscription invoices. "Start support session" opens the Support
 * page on this academy's open access, or the access request when there is none (starting the
 * session from Ops itself is ACA-2638).
 */

type Kind =
  | "trial"
  | "plan"
  | "credit"
  | "coupon"
  | "ownerEmail"
  | "accessRequest"
  | "live"
  | "suspend"
  | "reinstate";

export function TenantDetailScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTenant(id);
  // What this operator is offered (presentation; the server checks the roster on every write).
  const caps = useSupportSession().data?.capabilities;
  const health = useOperatorAcademyAiHealth();
  const [params, setParams] = useSearchParams();
  const tab = academyTabOf(params.get("tab"));
  const chooseTab = (next: string) =>
    setParams(new URLSearchParams(withAcademyTab(params.toString(), next)), { replace: true });
  const [open, setOpen] = useState<{ kind: Kind; owner?: OperatorOwner } | null>(null);
  // The server's answer to "Mark live" in this visit, for the notice (marked now, or live
  // already). Whether the academy is live comes from the academy itself (`tenant.live`), which
  // the mutation refetches; this only hides the button until that refetch lands.
  const [live, setLive] = useState<LiveResult | null>(null);
  // A note the brief drafted for the Activity tab's note box (the operator edits and adds it).
  const [draft, setDraft] = useState<{ body: string; n: number } | null>(null);
  const navigate = useNavigate();

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const d = q.data;
  const a = d.tenant;
  const date = (iso: string | null | undefined) => (iso ? format.date(iso) : "—");
  const planName = (p: string | null) => (isAcademyPlanId(p) ? ACADEMY_PLANS[p].name : "—");
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)} / ${
      limit === null ? t("ops.detail.unlimited") : format.number(limit)
    }`;
  const lifecycle = lifecycleOf(a);
  const can = accountActions(a, d.subscription);
  const line = lifecycle === "live" ? liveLine(a, d.liveMarkedBy) : null;
  const markLiveShown = can.markLive && !live && canDo(caps, "live");
  const supportShown = canDo(caps, "accessRequest");
  // Open access goes to the Support page (sessions start in the console's operator view); without
  // any, the request to the owners is the way in.
  const startSupport = () =>
    d.grants.length > 0
      ? void navigate(`/support?q=${encodeURIComponent(a.name)}`)
      : setOpen({ kind: "accessRequest" });
  const runBrief = (action: BriefAction) => {
    if (action.kind === "health") health.mutate(id);
    else if (action.kind === "openTab") chooseTab(action.tab);
    else {
      setDraft((prev) => ({
        body: t(`ops.detail.brief.draft.${action.topic}`, { name: a.name }),
        n: (prev?.n ?? 0) + 1,
      }));
      chooseTab("activity");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            <Link
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              to={`/tenants/${a.id}/workbench`}
            >
              {t("ops.workbench.open")}
            </Link>
            <HeroLink
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              href={`/tenants/${a.id}/erasure`}
            >
              {t("ops.erasure.open")}
            </HeroLink>
            <Dropdown>
              <Button size="sm" variant="secondary">
                {t("ops.detail.moreActions")}
              </Button>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("ops.detail.moreActions")}
                  onAction={(key) => setOpen({ kind: String(key) as Kind })}
                >
                  {/* Only the actions the server would accept for this academy (lib/lifecycle.ts). */}
                  {/* "Change plan" is its own header button (board OpsAcademy). */}
                  {(["trial", "credit", "coupon", "accessRequest"] as const)
                    .filter((k) => canDo(caps, k) && (k === "accessRequest" || can[k]))
                    .map((k) => (
                      <Dropdown.Item key={k} id={k} textValue={t(`ops.detail.action.${k}`)}>
                        <Label>{t(`ops.detail.action.${k}`)}</Label>
                      </Dropdown.Item>
                    ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
            {can.plan && canDo(caps, "plan") ? (
              <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "plan" })}>
                {t("ops.detail.action.plan")}
              </Button>
            ) : null}
            {supportShown ? (
              <Button
                size="sm"
                variant={markLiveShown ? "secondary" : "primary"}
                onPress={startSupport}
              >
                {t("ops.detail.action.startSupport")}
              </Button>
            ) : null}
            {markLiveShown ? (
              <Button size="sm" variant="primary" onPress={() => setOpen({ kind: "live" })}>
                {t("ops.detail.action.live")}
              </Button>
            ) : null}
            {!canDo(caps, "suspend") ? null : can.suspend ? (
              <Button size="sm" variant="danger-soft" onPress={() => setOpen({ kind: "suspend" })}>
                {t("ops.tenants.suspend")}
              </Button>
            ) : can.reinstate ? (
              <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "reinstate" })}>
                {t("ops.tenants.reinstate")}
              </Button>
            ) : null}
          </>
        }
        badge={
          <span className="inline-flex flex-wrap items-center gap-2">
            <LifecycleChip lifecycle={lifecycle} size="md" />
            {isAcademyPlanId(a.plan) ? <TagChip>{planName(a.plan)}</TagChip> : null}
            <TagChip>
              <DataRegionName id={a.dataRegion} />
            </TagChip>
          </span>
        }
        description={t("ops.desc.tenantDetail", { slug: a.slug })}
        title={a.name}
      />
      {live ? (
        <StatusNote
          status={live.changed ? "success" : "default"}
          title={t(liveNoticeKey(live), { name: a.name, at: format.dateTime(live.liveAt) })}
        />
      ) : null}
      {line ? (
        // Live: a statement, not an action. There is no way back to setup from ops (the backend
        // has none), so nothing is offered here.
        <div className="space-y-0.5 rounded-control border border-separator bg-surface px-3 py-2 text-sm">
          <p className="font-medium">
            {line.at
              ? t("ops.lifecycle.liveSince", { at: format.dateTime(line.at) })
              : t("ops.lifecycle.live")}
          </p>
          <p className="text-muted">
            {line.kind === "marked"
              ? t("ops.lifecycle.markedBy", {
                  name: line.by,
                  at: format.dateTime(line.markedAt),
                })
              : t("ops.lifecycle.notMarked")}
          </p>
        </div>
      ) : null}

      <Tabs selectedKey={tab} onSelectionChange={(k) => chooseTab(String(k))}>
        <Tabs.ListContainer className="overflow-x-auto">
          <Tabs.List aria-label={t("ops.detail.tabs")}>
            {ACADEMY_TABS.map((tabId) => (
              <Tabs.Tab key={tabId} id={tabId}>
                {t(`ops.detail.tab.${tabId}`)}
                {tabId === "members" ? (
                  // The count is part of the tab's name ("Members 23"), read out with it.
                  <CountChip className="ms-1" n={format.number(memberCount(d.owners, d.staff))} />
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>

        <Tabs.Panel className="space-y-4 pt-4" id="overview">
          <BriefSection
            detail={d}
            health={{
              summary: health.data?.summary ?? null,
              error: health.error,
              isPending: health.isPending,
            }}
            onAction={runBrief}
          />
          <UsageTiles detail={d} planName={planName(a.plan)} />
          <Section title={t("ops.detail.overview")}>
            <Facts
              items={[
                { label: t("ops.tenants.col.slug"), value: <span dir="ltr">{a.slug}</span> },
                {
                  label: t("ops.lifecycle.label"),
                  value: (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <LifecycleChip lifecycle={lifecycle} />
                      {lifecycle === "live" && a.liveAt ? (
                        <span className="text-muted">{date(a.liveAt)}</span>
                      ) : null}
                    </span>
                  ),
                },
                { label: t("ops.tenants.col.country"), value: a.country ?? "—" },
                {
                  label: t("ops.tenants.col.region"),
                  value: <DataRegionName id={a.dataRegion} />,
                },
                { label: t("ops.tenants.col.created"), value: date(a.createdAt) },
                {
                  label: t("ops.tenants.col.branches"),
                  value: (
                    <span className="tabular-nums">
                      {ratio(a.usage.branches, a.limits.branches)}
                    </span>
                  ),
                },
                { label: t("ops.detail.dpa.label"), value: <DpaAccepted dpa={d.dpa} /> },
              ]}
            />
          </Section>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="subscription">
          <Section title={t("ops.detail.plan")}>
            <Facts
              items={[
                { label: t("ops.tenants.col.plan"), value: planName(a.plan) },
                {
                  label: t("ops.billing.label"),
                  value: <BillingLabel billing={billingOf(a, d.subscription)} />,
                },
                {
                  label: t("ops.subs.col.trialEnds"),
                  value: a.planStatus === "trialing" ? date(a.trialEndsAt) : "—",
                },
                {
                  label: t("ops.subs.col.billing"),
                  value: <code dir="ltr">{d.subscription?.billingStatus ?? "—"}</code>,
                },
                {
                  label: t("ops.subs.col.interval"),
                  value:
                    d.subscription?.interval === "month"
                      ? t("ops.subs.interval.month")
                      : d.subscription?.interval === "year"
                        ? t("ops.subs.interval.year")
                        : "—",
                },
                {
                  label: d.subscription?.cancelAtPeriodEnd
                    ? t("ops.detail.sub.ends")
                    : t("ops.subs.col.renews"),
                  value: date(d.subscription?.currentPeriodEnd),
                },
              ]}
            />
            <PriceFacts detail={d} />
            {hasCountryMismatch(d.subscription) ? (
              <CountryReview name={a.name} note={d.subscription.reviewNote} tenantId={a.id} />
            ) : null}
          </Section>
          <FoundingOfferSection detail={d} />
          <StackingSection detail={d} />
          <AcademyAddOnsSection detail={d} />
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="payments">
          <Section title={t("ops.detail.pay")}>
            {d.payments?.available ? (
              <Facts
                items={[
                  {
                    label: t("ops.pay.col.connect"),
                    value: t(`ops.pay.state.${d.payments.connectState}`),
                  },
                  {
                    label: t("ops.pay.col.charges"),
                    value: d.payments.chargesEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                  },
                  {
                    label: t("ops.pay.col.payouts"),
                    value: d.payments.payoutsEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                  },
                  {
                    label: t("ops.pay.col.requirements"),
                    value: format.number(d.payments.currentlyDueCount),
                  },
                  {
                    label: t("ops.pay.col.disputes"),
                    value: format.number(d.payments.openDisputes),
                  },
                ]}
              />
            ) : (
              <p className="text-sm text-muted">{t("ops.pay.unavailable")}</p>
            )}
          </Section>
          <InvoicesSection detail={d} />
          <LiveMoney detail={d} />
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="members">
          <Section title={t("ops.detail.owners")}>
            {d.owners.length === 0 ? (
              <Empty>{t("ops.detail.noOwners")}</Empty>
            ) : (
              <ul className="divide-y divide-separator">
                {d.owners.map((o) => (
                  <li
                    key={o.userId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium">{o.name}</p>
                      <p className="text-xs text-muted" dir="ltr">
                        {o.emailMasked}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <EmailVerifiedChip verified={o.emailVerified} />
                      {o.emailVerified ? null : (
                        <Button
                          aria-label={t("ops.detail.action.ownerEmailOf", { name: o.name })}
                          size="sm"
                          variant="secondary"
                          onPress={() => setOpen({ kind: "ownerEmail", owner: o })}
                        >
                          {t("ops.detail.action.ownerEmail")}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={t("ops.detail.staff")}>
            {d.staff.length === 0 ? (
              <Empty>{t("ops.detail.noStaff")}</Empty>
            ) : (
              <ul className="divide-y divide-separator">
                {d.staff.map((m) => (
                  <li
                    key={`${m.userId}:${m.role}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium">{m.name}</p>
                      <p className="text-xs text-muted" dir="ltr">
                        {m.emailMasked}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <TagChip>{t(`ops.detail.role.${m.role}`)}</TagChip>
                      <EmailVerifiedChip verified={m.emailVerified} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <SafeguardingLeadConfirmations canAct={canDo(caps, "safeguardingLead")} tenantId={a.id} />
          <Section title={t("ops.detail.grants")}>
            {d.grants.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.detail.noGrants")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {d.grants.map((g) => (
                  <li key={g.id}>
                    <p className="font-medium">
                      {t("ops.detail.grantBy", {
                        name: g.grantorName,
                        until: format.date(g.expiresAt),
                      })}
                    </p>
                    <p className="text-muted">{g.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="switches">
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={t("ops.detail.modules")}>
              <ModuleFlags canEdit={canDo(caps, "flags")} flags={d.flags} tenantId={d.tenant.id} />
              <p className="text-xs text-muted">{t("ops.detail.modulesHint")}</p>
            </Section>
            <Section title={t("ops.typeModules.title")}>
              <TypeModules
                canEdit={canDo(caps, "flags")}
                tenantId={d.tenant.id}
                typeModules={d.typeModules}
              />
            </Section>
            <Section title={t("ops.detail.flags")}>
              {d.flags.length === 0 ? (
                <p className="text-sm text-muted">{t("ops.detail.noFlags")}</p>
              ) : (
                <Facts
                  items={d.flags.map((f) => ({
                    label: f.key,
                    value: <code dir="ltr">{String(f.value)}</code>,
                  }))}
                />
              )}
              <p className="text-xs text-muted">{t("ops.detail.flagsHint")}</p>
            </Section>
          </div>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="activity">
          <TrailSection key={draft?.n ?? 0} detail={d} draft={draft?.body} />
        </Tabs.Panel>
      </Tabs>

      <ActionDialog detail={d} open={open} onClose={() => setOpen(null)} onLive={setLive} />
    </div>
  );
}

/**
 * The Assistant brief (board OpsAcademy): lines worked out from this academy's figures and up to
 * three next steps. Nothing here sends or changes anything: a step opens a tab, puts a draft in the
 * note box (the operator edits and adds it) or asks Academorix AI for the health summary, which
 * reads the academy's roll-up counts only.
 */
function BriefSection({
  detail,
  health,
  onAction,
}: {
  detail: OperatorTenantDetail;
  health: { summary: string | null; error: unknown; isPending: boolean };
  onAction: (action: BriefAction) => void;
}) {
  const { t } = useI18n();
  const [now] = useState(() => new Date());
  const brief = academyBrief(detail, now);
  return (
    <Section title={t("ops.detail.brief.title")}>
      <div aria-live="polite" className="space-y-2">
        <p className="text-sm font-medium">
          {brief.healthy
            ? t("ops.detail.brief.healthy", { name: detail.tenant.name })
            : t("ops.detail.brief.attention", { name: detail.tenant.name })}
        </p>
        {brief.facts.length > 0 ? (
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {brief.facts.map((f) => (
              <li key={f.kind}>
                <BriefLine fact={f} />
              </li>
            ))}
          </ul>
        ) : null}
        {health.summary ? (
          <div className="space-y-1 rounded-surface border border-separator p-3">
            <p className="flex items-center gap-2 text-xs text-muted">
              <AiMark height={12} width={12} />
              {t("ops.ai.assist.healthLabel")}
            </p>
            <p className="whitespace-pre-wrap text-sm" dir="auto">
              {health.summary}
            </p>
          </div>
        ) : null}
        <ActionError error={health.error} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {brief.actions.map((action) =>
          action.kind === "health" ? (
            <AiAction
              key="health"
              action={t("ops.ai.assist.health")}
              isPending={health.isPending}
              onPress={() => onAction(action)}
            />
          ) : (
            <Button
              key={action.kind === "openTab" ? `tab:${action.tab}` : `note:${action.topic}`}
              size="sm"
              variant="secondary"
              onPress={() => onAction(action)}
            >
              {action.kind === "openTab"
                ? t(`ops.detail.brief.open.${action.tab}`)
                : t(`ops.detail.brief.note.${action.topic}`)}
            </Button>
          ),
        )}
      </div>
      <p className="text-xs text-muted">{t("ops.detail.brief.rule")}</p>
    </Section>
  );
}

/** One line of the brief, in words (a figure near or over its allowance says so). */
function BriefLine({ fact: f }: { fact: BriefFact }) {
  const { t, format } = useI18n();
  switch (f.kind) {
    case "athletes":
      return t(`ops.detail.brief.athletes.${f.tone}`, {
        used: format.number(f.used),
        limit: format.number(f.limit),
      });
    case "aiCredits":
      return t(`ops.detail.brief.credits.${f.tone}`, {
        used: format.number(f.used),
        limit: format.number(f.allowance),
        resets: format.date(f.resetsAt),
      });
    case "texts":
      return t(`ops.detail.brief.texts.${f.tone}`, {
        used: format.number(f.used),
        limit: format.number(f.limit),
        resets: format.date(f.resetsAt),
      });
    case "paymentFailed":
      return t("ops.detail.brief.paymentFailed", { at: format.date(f.at) });
    case "trialEnds":
      return t("ops.detail.brief.trialEnds", { at: format.date(f.at) });
    case "cancels":
      return t("ops.detail.brief.cancels", { at: format.date(f.at) });
    case "priceHeld":
      return f.until
        ? t("ops.detail.brief.priceHeldUntil", { at: format.date(f.until) })
        : t("ops.detail.brief.priceHeld");
    case "noSafeguardingLead":
      return t("ops.detail.brief.noSafeguardingLead");
  }
}

/**
 * The four tiles of the board: athletes and staff logins against the plan, and this month's AI
 * credits and text messages against the plan's allowance. A figure at 80 percent of its allowance
 * or more says so in words with the warning tone. A tile whose service could not answer shows "—".
 */
function UsageTiles({ detail, planName }: { detail: OperatorTenantDetail; planName: string }) {
  const { t, format } = useI18n();
  const a = detail.tenant;
  const counters = detail.usageCounters;
  const ofPlan = (limit: number | null) =>
    limit === null
      ? t("ops.detail.tile.unlimitedOn", { plan: planName })
      : t("ops.detail.tile.ofOn", { limit: format.number(limit), plan: planName });
  const credits = counters?.aiCredits ?? null;
  const texts = counters?.texts ?? null;
  return (
    <KpiTiles label={t("ops.detail.tile.label")}>
      <KpiTile
        hint={ofPlan(a.limits.athletes)}
        label={t("ops.tenants.col.athletes")}
        state={a.usage.athletes === null ? "error" : "ready"}
        value={format.number(a.usage.athletes ?? 0)}
        warning={toneOf(a.usage.athletes ?? 0, a.limits.athletes) !== "ok"}
      />
      <KpiTile
        hint={ofPlan(a.limits.staffLogins)}
        label={t("ops.tenants.col.staffLogins")}
        state={a.usage.staffLogins === null ? "error" : "ready"}
        value={format.number(a.usage.staffLogins ?? 0)}
        warning={toneOf(a.usage.staffLogins ?? 0, a.limits.staffLogins) !== "ok"}
      />
      <KpiTile
        hint={
          credits
            ? credits.allowance === null
              ? t("ops.detail.tile.unlimitedResets", { at: format.date(credits.resetsAt) })
              : t(`ops.detail.tile.creditsOf.${toneOf(credits.used, credits.allowance)}`, {
                  limit: format.number(credits.allowance),
                  at: format.date(credits.resetsAt),
                })
            : undefined
        }
        label={t("ops.detail.tile.credits")}
        state={credits ? "ready" : "error"}
        value={format.number(credits?.used ?? 0)}
        warning={!!credits && toneOf(credits.used, credits.allowance) !== "ok"}
      />
      <KpiTile
        hint={
          texts
            ? texts.ownAccount
              ? t("ops.detail.tile.textsOwn")
              : texts.limit === null
                ? t("ops.detail.tile.unlimitedResets", { at: format.date(texts.resetsAt) })
                : t(`ops.detail.tile.textsOf.${toneOf(texts.used, texts.limit)}`, {
                    limit: format.number(texts.limit),
                    at: format.date(texts.resetsAt),
                  })
            : undefined
        }
        label={t("ops.detail.tile.texts")}
        state={texts ? "ready" : "error"}
        value={format.number(texts?.used ?? 0)}
        warning={!!texts && toneOf(texts.used, texts.limit) !== "ok"}
      />
    </KpiTiles>
  );
}

/**
 * The subscription's price, a held price and the card that pays it (board OpsAcademy Subscription
 * card). Money from integer minor units; the card is its brand, last four and expiry only.
 */
function PriceFacts({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const [now] = useState(() => new Date());
  const billing = detail.billing;
  if (billing === undefined) return null;
  if (billing === null)
    return <p className="text-sm text-muted">{t("ops.detail.sub.unavailable")}</p>;
  const price = billing.price;
  const card = billing.card;
  const per = (interval: "month" | "year") =>
    interval === "month" ? t("ops.detail.sub.perMonth") : t("ops.detail.sub.perYear");
  const items = [
    {
      label: t("ops.detail.sub.price"),
      value: price ? (
        <span className="tabular-nums">
          {format.money({ amountMinor: price.amountMinor, currency: price.currency })}{" "}
          {per(price.interval)}
        </span>
      ) : (
        "—"
      ),
    },
    ...(price && price.heldListMinor !== null
      ? [
          {
            label: t("ops.detail.sub.held"),
            value: (
              <span className="inline-flex flex-col gap-0.5">
                <span>
                  {price.heldUntil
                    ? t("ops.detail.sub.heldUntil", { at: format.date(price.heldUntil) })
                    : t("ops.detail.sub.heldNoEnd")}
                </span>
                <span className="text-xs text-muted tabular-nums">
                  {t("ops.detail.sub.listNow", {
                    amount: format.money({
                      amountMinor: price.heldListMinor,
                      currency: price.currency,
                    }),
                  })}
                </span>
              </span>
            ),
          },
        ]
      : []),
    {
      label: t("ops.detail.sub.paidBy"),
      value: card ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>
            {t("ops.detail.sub.card", {
              brand: cardBrandName(card.brand) ?? t("ops.detail.sub.cardGeneric"),
              last4: card.last4,
            })}
          </span>
          {cardExpired(card.expMonth, card.expYear, now) ? (
            <ToneChip
              label={t("ops.detail.sub.cardExpired", {
                at: cardExpiry(card.expMonth, card.expYear),
              })}
              tone="danger"
            />
          ) : (
            <span className="text-xs text-muted" dir="ltr">
              {t("ops.detail.sub.cardExpires", { at: cardExpiry(card.expMonth, card.expYear) })}
            </span>
          )}
        </span>
      ) : (
        <span className="text-muted">{t("ops.detail.sub.noCard")}</span>
      ),
    },
  ];
  return <Facts items={items} />;
}

/**
 * The academy's own Academorix subscription invoices (board OpsAcademy "Recent payments"): date,
 * amount, status in words and the invoice number, which opens Stripe's hosted invoice in a new tab.
 */
function InvoicesSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const billing = detail.billing;
  if (billing === undefined) return null;
  const invoices = billing?.invoices ?? null;
  const columns: DataGridColumn<OperatorInvoice>[] = [
    {
      id: "date",
      header: t("ops.detail.invoices.col.date"),
      isRowHeader: true,
      cell: (i) => format.date(i.createdAt),
    },
    {
      id: "amount",
      header: t("ops.detail.invoices.col.amount"),
      cell: (i) => (
        <span className="tabular-nums">
          {format.money({ amountMinor: i.amountDue.amountMinor, currency: i.amountDue.currency })}
        </span>
      ),
    },
    {
      id: "status",
      header: t("ops.detail.invoices.col.status"),
      cell: (i) => (
        <ToneChip
          label={t(`ops.detail.invoices.status.${invoiceStatusKey(i.status)}`)}
          tone={invoiceTone(i.status)}
        />
      ),
    },
    {
      id: "number",
      header: t("ops.detail.invoices.col.number"),
      cell: (i) =>
        i.hostedUrl ? (
          <HeroLink
            className="inline-flex items-center gap-1"
            href={i.hostedUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            <span dir="ltr">{i.number ?? t("ops.detail.invoices.noNumber")}</span>
            <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
            <span className="sr-only">{t("ops.access.newTab")}</span>
          </HeroLink>
        ) : (
          <span dir="ltr">{i.number ?? t("ops.detail.invoices.noNumber")}</span>
        ),
    },
  ];
  return (
    <Section title={t("ops.detail.invoices.title")}>
      {billing === null || invoices === null ? (
        <p className="text-sm text-muted">{t("ops.detail.invoices.unavailable")}</p>
      ) : !billing.configured ? (
        <p className="text-sm text-muted">{t("ops.detail.invoices.notConfigured")}</p>
      ) : invoices.length === 0 ? (
        <Empty>{t("ops.detail.invoices.empty")}</Empty>
      ) : (
        <OpsGrid<OperatorInvoice>
          aria-label={t("ops.detail.invoices.title")}
          columns={columns}
          contentClassName="min-w-[560px]"
          data={[...invoices]}
          getRowId={(i) => i.id}
        />
      )}
    </Section>
  );
}

const PAYOUT_COLOR = {
  paid: "success",
  pending: "warning",
  in_transit: "warning",
  canceled: "default",
  failed: "danger",
} as const;

type PayoutRow = OperatorPayout & { rowId: string };

/*
 * The academy's live Stripe balance and recent payouts (row 20.19). Read-only: amounts, statuses
 * and dates, never a bank detail. Nothing is fetched until the operator asks, because the server
 * records every read in the operator trail; "Refresh" is another recorded read.
 */
function LiveMoney({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const [asked, setAsked] = useState(false);
  const notConnected =
    !!detail.payments?.available && detail.payments.connectState === "not_started";
  const q = useOperatorTenantPayments(detail.tenant.id, { enabled: asked && !notConnected });
  const m = q.data;

  const payoutStatus = (s: string) =>
    s === "paid"
      ? t("ops.pay.live.status.paid")
      : s === "pending"
        ? t("ops.pay.live.status.pending")
        : s === "in_transit"
          ? t("ops.pay.live.status.in_transit")
          : s === "canceled"
            ? t("ops.pay.live.status.canceled")
            : s === "failed"
              ? t("ops.pay.live.status.failed")
              : s;
  const money = (amountMinor: number, currency: string) => (
    <span className="tabular-nums">{format.money({ amountMinor, currency })}</span>
  );
  const columns: DataGridColumn<PayoutRow>[] = [
    {
      id: "created",
      header: t("ops.pay.live.col.created"),
      isRowHeader: true,
      cell: (p) => format.date(p.createdAt),
    },
    {
      id: "amount",
      header: t("ops.pay.live.col.amount"),
      cell: (p) => money(p.amountMinor, p.currency),
    },
    {
      id: "status",
      header: t("ops.pay.live.col.status"),
      cell: (p) => (
        <ToneChip
          label={payoutStatus(p.status)}
          tone={PAYOUT_COLOR[p.status as keyof typeof PAYOUT_COLOR] ?? "default"}
        />
      ),
    },
    {
      id: "arrival",
      header: t("ops.pay.live.col.arrival"),
      cell: (p) => format.date(p.arrivalDate),
    },
    {
      id: "ref",
      header: t("ops.pay.live.col.ref"),
      cell: (p) => <code dir="ltr">{p.ref}</code>,
    },
  ];
  const refresh = (label: string) => (
    <Button isPending={q.isFetching} size="sm" variant="secondary" onPress={() => void q.refetch()}>
      {label}
    </Button>
  );

  return (
    <Section
      actions={
        m ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">
              {t("ops.pay.live.asOf", { at: format.dateTime(m.fetchedAt) })}
            </span>
            {refresh(t("ops.health.refresh"))}
          </div>
        ) : null
      }
      title={t("ops.pay.live.title")}
    >
      {notConnected ? (
        <p className="text-sm text-muted">{t("ops.pay.live.notConnected")}</p>
      ) : !asked ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted">{t("ops.pay.live.intro")}</p>
          <Button size="sm" variant="secondary" onPress={() => setAsked(true)}>
            {t("ops.pay.live.show")}
          </Button>
        </div>
      ) : !m && q.isError ? (
        <div className="flex flex-col items-start gap-3">
          <ActionError error={q.error} />
          {refresh(t("ops.state.retry"))}
        </div>
      ) : !m ? (
        <p aria-live="polite" className="text-sm text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : !m.live ? (
        <p className="text-sm text-warning" role="alert">
          {m.connectState === "not_started"
            ? t("ops.pay.live.notConnected")
            : t("ops.pay.live.unreachable")}
        </p>
      ) : (
        <div className="space-y-4">
          {q.isError ? <ActionError error={q.error} /> : null}
          {m.payoutsEnabled ? null : (
            <p className="text-sm text-warning">{t("ops.pay.live.payoutsOff")}</p>
          )}
          {m.balances.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noBalance")}</p>
          ) : (
            <Facts
              items={m.balances.flatMap((b) => [
                {
                  label: t("ops.pay.live.available", { currency: b.currency }),
                  value: money(b.availableMinor, b.currency),
                },
                {
                  label: t("ops.pay.live.pending", { currency: b.currency }),
                  value: money(b.pendingMinor, b.currency),
                },
              ])}
            />
          )}
          <h3 className="text-sm font-medium">{t("ops.pay.live.payouts")}</h3>
          {m.payouts.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noPayouts")}</p>
          ) : (
            <OpsGrid<PayoutRow>
              aria-label={t("ops.pay.live.payouts")}
              columns={columns}
              contentClassName="min-w-[640px]"
              data={m.payouts.map((p, i) => ({ ...p, rowId: `${i}:${p.ref}` }))}
              getRowId={(p) => p.rowId}
            />
          )}
        </div>
      )}
    </Section>
  );
}

/** Whether a person's sign-in address is confirmed: tone, icon and word. */
function EmailVerifiedChip({ verified }: { verified: boolean }) {
  const { t } = useI18n();
  return verified ? (
    <ToneChip label={t("ops.detail.verified")} tone="success" />
  ) : (
    <ToneChip label={t("ops.detail.unverified")} tone="warning" />
  );
}

/** The academy's timeline: created, live, notes and every operator action, newest first, with a note box. */
function TrailSection({ detail, draft }: { detail: OperatorTenantDetail; draft?: string }) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const [note, setNote] = useState(draft ?? "");
  const add = () => {
    const body = note.trim();
    if (!body) return;
    act.mutate({ kind: "note", id: detail.tenant.id, body }, { onSuccess: () => setNote("") });
  };
  return (
    <Section title={t("ops.detail.trail")}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <TextField className="flex-1" name="note" value={note} onChange={setNote}>
          <Label>{t("ops.detail.note")}</Label>
          <TextArea maxLength={2000} rows={2} />
        </TextField>
        <Button
          isDisabled={!note.trim()}
          isPending={act.isPending}
          variant="secondary"
          onPress={add}
        >
          {t("ops.detail.addNote")}
        </Button>
      </div>
      <ActionError error={act.error} />
      <Trail
        getKey={(e) => e.id}
        items={timelineOf(detail)}
        label={t("ops.detail.trail")}
        render={(e) => (
          <>
            <p className="flex flex-wrap items-center gap-2">
              {e.kind === "action" ? (
                <ToneChip label={e.action ?? ""} tone="accent" />
              ) : (
                <TagChip>
                  {e.kind === "note"
                    ? t("ops.detail.kind.note")
                    : e.kind === "created"
                      ? t("ops.detail.kind.created")
                      : t("ops.detail.kind.live")}
                </TagChip>
              )}
              <span className="text-muted">
                {e.who
                  ? t("ops.detail.by", { name: e.who, at: format.date(e.at) })
                  : format.date(e.at)}
              </span>
            </p>
            {e.body ? <p dir="auto">{e.body}</p> : null}
          </>
        )}
      />
    </Section>
  );
}

function ActionDialog({
  detail,
  open,
  onClose,
  onLive,
}: {
  detail: OperatorTenantDetail;
  open: { kind: Kind; owner?: OperatorOwner } | null;
  onClose: () => void;
  onLive: (result: LiveResult) => void;
}) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const suspend = useSetAcademySuspended();
  const markLive = useMarkAcademyLive();
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("7");
  const [plan, setPlan] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [percent, setPercent] = useState("50");
  const [months, setMonths] = useState("3");
  const [tried, setTried] = useState(false);
  const id = detail.tenant.id;
  const currency = detail.subscription?.currency ?? null;
  const kind = open?.kind ?? null;

  const close = () => {
    setReason("");
    setDays("7");
    setPlan(null);
    setAmount("");
    setPercent("50");
    setMonths("3");
    setTried(false);
    act.reset();
    suspend.reset();
    markLive.reset();
    onClose();
  };

  const rule = useReasonRule();
  const reasonOk = reasonValid(reason, rule);
  const daysN = Number(days);
  const daysOk = Number.isInteger(daysN) && daysN >= 1 && daysN <= 90;
  const amountMinor = creditAmountMinor(amount, currency);
  const percentN = Number(percent);
  const monthsN = Number(months);
  // ACA-2135: the server's bounds (@academorix/domain OPS_COUPON_BOUNDS); it re-checks them.
  const couponOk = opsCouponProblem(percentN, monthsN) === null;
  const extraOk =
    kind === "trial"
      ? daysOk
      : kind === "plan"
        ? !!plan
        : kind === "credit"
          ? !!amountMinor
          : kind === "coupon"
            ? couponOk
            : true;

  const confirm = () => {
    setTried(true);
    if (!kind || !reasonOk || !extraOk) return;
    const r = reason.trim();
    if (kind === "suspend" || kind === "reinstate") {
      suspend.mutate({ id, suspend: kind === "suspend", reason: r }, { onSuccess: close });
      return;
    }
    if (kind === "live") {
      markLive.mutate(
        { id, reason: r },
        {
          onSuccess: (result) => {
            onLive(result);
            close();
          },
        },
      );
      return;
    }
    const input: OperatorTenantAction | null =
      kind === "trial"
        ? { kind, id, reason: r, days: daysN }
        : kind === "plan"
          ? { kind, id, reason: r, plan: plan! }
          : kind === "credit"
            ? { kind, id, reason: r, amountMinor: amountMinor! }
            : kind === "coupon"
              ? { kind, id, reason: r, percentOff: percentN, months: monthsN }
              : kind === "ownerEmail" && open?.owner
                ? { kind, id, reason: r, userId: open.owner.userId }
                : kind === "accessRequest"
                  ? { kind, id, reason: r }
                  : null;
    if (input) act.mutate(input, { onSuccess: close });
  };

  const danger = kind === "suspend";
  const title = kind
    ? t(`ops.detail.dialog.${kind}.title`, {
        name: detail.tenant.name,
        owner: open?.owner?.name ?? "",
      })
    : "";
  return (
    <OpsDialogFrame
      canConfirm={!(kind === "credit" && !currency)}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={
        kind === "credit" && amountMinor && currency
          ? // The confirm names the exact amount the request carries, read by the shared parser
            // and printed from integer minor units with its currency (O3-d, ACA-1141).
            t("ops.detail.dialog.credit.confirmAmount", {
              amount: format.money({ amountMinor, currency }),
            })
          : kind
            ? t(`ops.detail.dialog.${kind}.confirm`)
            : ""
      }
      danger={danger}
      isOpen={!!open}
      isPending={act.isPending || suspend.isPending || markLive.isPending}
      maxWidth="sm:max-w-[500px]"
      title={title}
      onClose={close}
      onConfirm={confirm}
    >
      {kind ? <p className="text-sm text-muted">{t(`ops.detail.dialog.${kind}.body`)}</p> : null}
      {kind === "trial" ? (
        <TextField
          isInvalid={tried && !daysOk}
          isRequired
          name="days"
          type="number"
          value={days}
          onChange={setDays}
        >
          <Label>{t("ops.detail.days")}</Label>
          <Input inputMode="numeric" max={90} min={1} />
          <FieldError>{t("ops.detail.daysInvalid")}</FieldError>
        </TextField>
      ) : null}
      {kind === "plan" ? (
        <Picker
          isRequired
          label={t("ops.tenants.col.plan")}
          options={ACADEMY_PLAN_IDS.map((p) => ({ id: p, label: ACADEMY_PLANS[p].name }))}
          value={plan}
          onChange={(planId) => {
            // A plan is a money change: only a listed plan id, and clearing keeps the pick.
            if (isAcademyPlanId(planId)) setPlan(planId);
          }}
        />
      ) : null}
      {kind === "credit" ? (
        currency ? (
          <TextField
            isInvalid={tried && !amountMinor}
            isRequired
            name="amount"
            value={amount}
            onChange={setAmount}
          >
            <Label>{t("ops.detail.amount", { currency })}</Label>
            <Input dir="ltr" inputMode="decimal" />
            {amountMinor ? (
              <Description>{format.money({ amountMinor, currency })}</Description>
            ) : null}
            <FieldError>{t("ops.detail.amountInvalid")}</FieldError>
          </TextField>
        ) : (
          <p className="text-sm text-warning">{t("ops.detail.noBillingCustomer")}</p>
        )
      ) : null}
      {kind === "coupon" ? (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            isInvalid={tried && !couponOk}
            isRequired
            name="percentOff"
            type="number"
            value={percent}
            onChange={setPercent}
          >
            <Label>{t("ops.detail.coupon.percent")}</Label>
            <Input inputMode="numeric" max={100} min={1} />
          </TextField>
          <TextField
            isInvalid={tried && !couponOk}
            isRequired
            name="months"
            type="number"
            value={months}
            onChange={setMonths}
          >
            <Label>{t("ops.detail.coupon.months")}</Label>
            <Input inputMode="numeric" max={24} min={1} />
          </TextField>
          {tried && !couponOk ? (
            <p className="col-span-2 text-sm text-danger" role="alert">
              {t("ops.detail.coupon.invalid")}
            </p>
          ) : null}
        </div>
      ) : null}
      <OpsReasonField fullWidth invalid={tried && !reasonOk} value={reason} onChange={setReason} />
      <ActionError error={act.error ?? suspend.error ?? markLive.error} />
    </OpsDialogFrame>
  );
}

/**
 * The data processing agreement the academy accepted, read-only: the version as recorded, then when
 * and by whom. A pre-record academy (founded before acceptance was recorded) has no time or name.
 */
function DpaAccepted({ dpa }: { dpa: OperatorDpaAcceptance | null }) {
  const { t, format } = useI18n();
  if (!dpa) return <span className="text-muted">{t("ops.detail.dpa.none")}</span>;
  const at = dpa.acceptedAt ? format.dateTime(dpa.acceptedAt) : null;
  const line = dpa.preRecord
    ? t("ops.detail.dpa.preRecord")
    : at && dpa.acceptedByName
      ? t("ops.detail.dpa.acceptedBy", { at, name: dpa.acceptedByName })
      : at
        ? t("ops.detail.dpa.acceptedAt", { at })
        : null;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <code dir="ltr">{dpa.version}</code>
      {line ? <span className="text-xs text-muted">{line}</span> : null}
    </span>
  );
}
