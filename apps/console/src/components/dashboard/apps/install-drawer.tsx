import type { AddOnInstallQuoteView } from "@academorix/api";
import { useAddOnInstallQuote, useInstallAddOn, useRequestAddOn } from "@academorix/api/react";
import {
  formatMoney,
  storeCategoryOfAddOn,
  type AddOnId,
  type AppStoreCategoryId,
  type InstallRefusal,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useTenant } from "@academorix/tenancy";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  ChartLine,
  Code,
  Comments,
  CreditCard,
  Eye,
  Flag,
  LifeRing,
  Palette,
  Pencil,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { Navigate, useParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { Notice } from "@/components/platform/notice";
import { SuccessState } from "@/components/platform/success-state";
import { useT } from "@/lib/i18n";

import {
  ProgressTabs,
  ResourceDrawer,
  RouteDrawer,
  useDrawerStep,
  useRouteOverlay,
} from "../drawer";
import { formatDate } from "../format";
import { ConnectorsPage } from "../settings/connectors/connectors-page";
import { CONNECTORS } from "../settings/connectors/registry";
import { DetailSkeleton, ErrorNote } from "../ui";
import { WorkspaceLogo } from "../workspace/workspace-picker";
import { WorkspaceSwitcher } from "../workspace/workspace-switcher";
import {
  appRoute,
  includedPlans,
  INSTALL_STEPS,
  priceParts,
  primaryAction,
  shownRole,
  shownStep,
  stepStatuses,
  type InstallStep,
  type PriceParts,
} from "./install-model";
import {
  APP_NAME,
  CATEGORY_NAME,
  DATA_KIND,
  PLAN,
  PLAN_STATUS,
  REFUSAL,
  ROLE,
  STEP_TITLE,
} from "./install-words";

/*
 * `/apps/<appId>` — the install drawer the Apps store hands off to (ACA-2606, boards
 * AppsStoreInstall and AppsStoreInstallPhone; docs/standards/ui.md "App install hand-off"). The store's
 * Install is a plain link with the app's id only; signing in first is the console's own redirect.
 * The drawer (560, over the dimmed Apps page; a full-height sheet on phones) has three steps,
 * Academy, Access, On, and reads ONE quote from the server: the academy is the session's (Switch
 * academy opens THE academy switcher, `switchTenant`, where the id is a hint the server checks), the
 * status, the price, the first partial month, the plan and whether the person may add it or only ask
 * are all the server's. Nothing here computes a price or a permission. The step is in the address
 * (`?step=`, ui.md "Deep links"). After it is on, "Ask for consent" is the next step for every app.
 * A connection the store lists opens its own connector page instead; anything else is "not in the
 * store". In production the route does not exist while the store is closed there (router.tsx).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const CATEGORY_ICON: Record<AppStoreCategoryId, Icon> = {
  grow: ChartLine,
  money: CreditCard,
  brand: Palette,
  reach: Comments,
  pitch: Flag,
  developers: Code,
  room: LifeRing,
};

const REFUSAL_KIND: Record<InstallRefusal, "info" | "warning" | "danger"> = {
  coming: "warning",
  unlisted: "danger",
  included: "info",
  not_sold: "warning",
  unpriced: "warning",
  running: "info",
  not_staff: "danger",
  billing_pending: "warning",
};

/** Where the app is set up once it is on (its own settings page). */
const SET_UP_HREF: Partial<Record<AddOnId, string>> = {
  own_domain: "/website",
  white_label: "/settings/branding",
  email_sender: "/settings/integrations",
  whatsapp_number: "/settings/integrations",
  sms_sender_ae: "/settings/integrations/sms/settings",
  sms_sender_sa: "/settings/integrations/sms/settings",
  developer_api: "/settings/integrations/webhooks/settings",
  wearables: "/settings/integrations/footbar/settings",
  live_streaming: "/apps/streaming",
};

const CONSENT_HREF = "/health/consents";

type T = ReturnType<typeof useT>;

const appName = (t: T, id: AddOnId) => {
  const key = APP_NAME[id];
  return key ? t(key) : t("console.apps.install.app.unknown");
};

// --- the route ---------------------------------------------------------------------------------

/** The page behind the drawer is the Apps page; closing the drawer returns to it. */
const APPS_PATH = "/settings/integrations";

export function AppInstallPage() {
  const t = useT();
  const { appId } = useParams();
  const route = appRoute(
    appId,
    CONNECTORS.map((c) => c.id),
  );
  if (route.kind === "connector")
    return <Navigate replace to={`/settings/integrations/${route.id}`} />;
  return (
    <>
      <ConnectorsPage />
      <RouteDrawer
        ariaLabel={t("console.apps.install.pageTitle")}
        kind="app-install"
        prev={APPS_PATH}
        size="md"
      >
        {route.kind === "addOn" ? <InstallFlow addOn={route.addOn} /> : <NotInStore />}
      </RouteDrawer>
    </>
  );
}

function NotInStore() {
  const t = useT();
  return (
    <ResourceDrawer
      cancelLabel={t("console.apps.install.close")}
      title={t("console.apps.install.pageTitle")}
    >
      <EmptyState
        title={t("console.apps.install.notFound.title")}
        why={t("console.apps.install.notFound.why")}
      />
    </ResourceDrawer>
  );
}

// --- the flow ----------------------------------------------------------------------------------

type Done = { kind: "installed" } | { kind: "requested" } | null;

function InstallFlow({ addOn }: { addOn: AddOnId }) {
  const t = useT();
  const quote = useAddOnInstallQuote(addOn);
  const { tenant } = useTenant();
  const tenantId = tenant?.id ?? null;
  const refetch = quote.refetch;
  // The session's academy changed (Switch academy): ask again for the academy now in the session.
  const seen = useRef(tenantId);
  useEffect(() => {
    if (tenantId === null || seen.current === tenantId) return;
    seen.current = tenantId;
    void refetch();
  }, [tenantId, refetch]);

  const title = t("console.apps.install.title", { name: appName(t, addOn) });
  if (quote.isPending)
    return (
      <ResourceDrawer cancelLabel={t("console.apps.install.close")} title={title}>
        <DetailSkeleton label={t("console.apps.install.loading")} rows={6} />
      </ResourceDrawer>
    );
  if (quote.isError)
    return (
      <ResourceDrawer cancelLabel={t("console.apps.install.close")} title={title}>
        <ErrorNote error={quote.error} onRetry={() => void quote.refetch()} />
      </ResourceDrawer>
    );
  return <InstallSteps q={quote.data} />;
}

function InstallSteps({ q }: { q: AddOnInstallQuoteView }) {
  const t = useT();
  const overlay = useRouteOverlay();
  const install = useInstallAddOn();
  const request = useRequestAddOn();
  const [done, setDone] = useState<Done>(null);
  // The step lives in the address (`?step=`), so a reload on Access stays on Access.
  const [index, setIndex] = useDrawerStep(INSTALL_STEPS.length);
  const step = shownStep(INSTALL_STEPS[index] ?? "academy", q.decision, done !== null);
  const setStep = (s: InstallStep) => setIndex(INSTALL_STEPS.indexOf(s));
  const name = appName(t, q.addOn);
  const category = storeCategoryOfAddOn(q.addOn);
  const CategoryIcon = category ? CATEGORY_ICON[category] : Palette;
  const price = priceParts(q.offer, q.firstPartialMinor);
  const action = primaryAction(q, step);
  const statuses = stepStatuses(step);
  const current = INSTALL_STEPS.indexOf(step);

  const primaryLabel =
    action === "continue"
      ? t("console.apps.install.continue")
      : action === "install"
        ? price?.amount
          ? t("console.apps.install.addFor", { price: formatMoney(price.amount) })
          : t("console.apps.install.add", { name })
        : action === "request"
          ? t("console.apps.install.request")
          : null;

  const onPrimary = () => {
    if (action === "continue") setStep("access");
    else if (action === "install")
      install.mutate(
        { addOn: q.addOn },
        {
          onSuccess: () => {
            setDone({ kind: "installed" });
            setStep("on");
            notify.success(t("console.apps.install.done.toast", { name }));
          },
          onError: (e) => notify.apiError(e),
        },
      );
    else if (action === "request")
      request.mutate(
        { addOn: q.addOn },
        {
          onSuccess: () => {
            setDone({ kind: "requested" });
            setStep("on");
            notify.success(t("console.apps.install.requested.toast", { name }));
          },
          onError: (e) => notify.apiError(e),
        },
      );
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.apps.install.cancel")}
      closeLabel={t("console.apps.install.close")}
      footerStart={
        step === "access" ? (
          <Button variant="secondary" onPress={() => setStep("academy")}>
            <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.apps.install.back")}
          </Button>
        ) : undefined
      }
      hideCancel={step === "on"}
      primary={
        step === "on"
          ? { label: t("console.apps.install.finish"), onPress: () => overlay.handleSuccess() }
          : primaryLabel
            ? {
                label: primaryLabel,
                icon:
                  action === "continue" ? (
                    <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                  ) : undefined,
                isPending: install.isPending || request.isPending,
                onPress: onPrimary,
              }
            : undefined
      }
      subtitle={
        category
          ? t("console.apps.install.subtitle", { category: t(CATEGORY_NAME[category]) })
          : undefined
      }
      title={
        <span className="flex items-center gap-3">
          {/* The board's app tile: the illustration panel in its dark form (lime on near-black,
              in both themes), its glyph in the illustration primary, one inset ring. */}
          <span
            aria-hidden
            className="dark inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-app-tile)] bg-(--illustration-panel) text-(--illustration-primary) ring-1 ring-(--illustration-primary)/35 ring-inset"
          >
            <CategoryIcon className="size-6" />
          </span>
          <span className="min-w-0 truncate">{t("console.apps.install.title", { name })}</span>
        </span>
      }
      toolbar={
        <ProgressTabs
          current={current}
          label={t("console.apps.install.stepsLabel")}
          steps={INSTALL_STEPS.map((id, i) => ({
            id,
            title: t(STEP_TITLE[id]),
            status: statuses[i] ?? "not-started",
          }))}
          onSelect={(i) => {
            // Only back to a step before the current one, and never out of a finished install.
            const target = INSTALL_STEPS[i];
            if (target && done === null && i < current) setStep(target);
          }}
        />
      }
    >
      <div className="space-y-5">
        {step === "on" ? (
          <OnStep done={done} name={name} q={q} />
        ) : (
          <>
            <NoticeSlot name={name} q={q} />
            <AcademyCard q={q} />
            {step === "access" ? (
              <>
                <AccessRows q={q} />
                {price ? <PriceBlock price={price} q={q} /> : null}
                {action === "request" ? (
                  <p className="type-small text-muted">
                    {t("console.apps.install.requestWhy", { academy: q.academy.name })}
                  </p>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>
    </ResourceDrawer>
  );
}

// --- the parts ---------------------------------------------------------------------------------

/** The drawer's one notice: why it can't be added, a request already sent, or where it came from. */
function NoticeSlot({ q, name }: { q: AddOnInstallQuoteView; name: string }) {
  const t = useT();
  if (q.refusal) {
    const minimum = q.offer.minimumPlan;
    return (
      <Notice kind={REFUSAL_KIND[q.refusal]}>
        {q.refusal === "not_sold" && minimum
          ? t("console.apps.install.refused.not_sold_needs", { name, plan: t(PLAN[minimum]) })
          : t(REFUSAL[q.refusal], { name })}
      </Notice>
    );
  }
  if (q.pendingRequest)
    return (
      <Notice kind="info">
        {t("console.apps.install.requestPending", {
          date: formatDate(q.pendingRequest.createdAt),
        })}
      </Notice>
    );
  return <Notice kind="info">{t("console.apps.install.opened")}</Notice>;
}

function AcademyCard({ q }: { q: AddOnInstallQuoteView }) {
  const t = useT();
  const { memberships, branding } = useTenant();
  const [switching, setSwitching] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const m = memberships.find((x) => x.tenant.id === q.academy.id);
  const role = shownRole(q.roles);
  const plan = q.academy.plan;
  const status = q.academy.planStatus;
  const line = [
    role ? t("console.apps.install.youAre", { role: t(ROLE[role]) }) : null,
    plan ? t("console.apps.install.planName", { plan: t(PLAN[plan]) }) : null,
    status ? t(PLAN_STATUS[status]) : null,
  ]
    .filter((x): x is string => x !== null)
    .join(" · ");
  return (
    <section aria-labelledby="install-academy" className="space-y-2">
      <h3 className="type-small font-semibold" id="install-academy">
        {t("console.apps.install.installsInto")}
      </h3>
      <div className="flex items-center gap-3 rounded-surface border border-separator bg-surface p-3">
        <WorkspaceLogo
          size={36}
          workspace={{
            name: q.academy.name,
            logoUrl: m?.tenant.logoUrl ?? null,
            brandColor: m?.tenant.brandColor ?? branding?.color ?? "var(--accent)",
          }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{q.academy.name}</span>
          {line ? <span className="type-small block text-muted">{line}</span> : null}
        </span>
        {memberships.length > 1 ? (
          <Button
            ref={anchor}
            aria-label={t("console.apps.install.switchAcademyNamed", { academy: q.academy.name })}
            size="sm"
            variant="ghost"
            onPress={() => setSwitching(true)}
          >
            {t("console.apps.install.switchAcademy")}
          </Button>
        ) : null}
      </div>
      <WorkspaceSwitcher anchor={anchor} isOpen={switching} onOpenChange={setSwitching} />
    </section>
  );
}

const ACCESS_ROW: {
  part: "reads" | "changes" | "never";
  icon: Icon;
  label: AcademorixMessageKey;
  tone: "default" | "success";
}[] = [
  { part: "reads", icon: Eye, label: "console.apps.install.reads", tone: "default" },
  { part: "changes", icon: Pencil, label: "console.apps.install.changes", tone: "success" },
  { part: "never", icon: Ban, label: "console.apps.install.never", tone: "default" },
];

function AccessRows({ q }: { q: AddOnInstallQuoteView }) {
  const t = useT();
  const access = q.access;
  if (!access) return null;
  return (
    <section aria-labelledby="install-access" className="space-y-2">
      <h3 className="type-small font-semibold" id="install-access">
        {t("console.apps.install.readsTitle")}
      </h3>
      <dl className="divide-y divide-separator rounded-surface border border-separator">
        {ACCESS_ROW.filter((r) => access[r.part].length > 0).map((r) => {
          const I = r.icon;
          return (
            <div key={r.part} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
              <dt className="shrink-0 sm:w-28">
                <Chip color={r.tone} size="sm" variant="soft">
                  <I aria-hidden className="size-3.5" />
                  <Chip.Label>{t(r.label)}</Chip.Label>
                </Chip>
              </dt>
              <dd className="type-small min-w-0">
                {access[r.part].map((k) => t(DATA_KIND[k])).join(" · ")}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function PriceBlock({ q, price }: { q: AddOnInstallQuoteView; price: PriceParts }) {
  const t = useT();
  const plan = q.academy.plan ? t(PLAN[q.academy.plan]) : "";
  const big = price.amount ?? price.unit;
  const periodLine = price.amount
    ? price.period === "year"
      ? t("console.apps.install.perYear", { plan })
      : price.period === "once"
        ? t("console.apps.install.once", { plan })
        : t("console.apps.install.perMonth", { plan })
    : t("console.apps.install.perUse", { plan });
  const included = includedPlans(q.includedOn).map((p) => t(PLAN[p]));
  return (
    <section aria-labelledby="install-price" className="space-y-1">
      <h3 className="type-small font-semibold" id="install-price">
        {t("console.apps.install.priceTitle")}
      </h3>
      {big ? (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-heading text-3xl tabular-nums">{formatMoney(big)}</span>
          <span className="type-small text-muted">{periodLine}</span>
        </p>
      ) : null}
      {price.amount && price.unit ? (
        <p className="type-small text-muted">
          {price.includedUnits
            ? t("console.apps.install.unitMore", {
                count: price.includedUnits,
                price: formatMoney(price.unit),
              })
            : t("console.apps.install.unitEach", { price: formatMoney(price.unit) })}
        </p>
      ) : null}
      {price.setup ? (
        <p className="type-small text-muted">
          {t("console.apps.install.setup", { price: formatMoney(price.setup) })}
        </p>
      ) : null}
      <p className="type-small text-muted">
        {price.firstPartial && q.firstInvoiceOn
          ? t("console.apps.install.invoiceFirst", {
              date: formatDate(q.firstInvoiceOn),
              amount: formatMoney(price.firstPartial),
            })
          : t("console.apps.install.invoice")}
        {included.length > 0 ? ` ${includedLine(t, included)}` : ""}
      </p>
    </section>
  );
}

function includedLine(t: T, plans: readonly string[]): string {
  const [a = "", b = "", c = ""] = plans;
  if (plans.length >= 3) return t("console.apps.install.includedBy3", { a, b, c });
  if (plans.length === 2) return t("console.apps.install.includedBy2", { a, b });
  return t("console.apps.install.includedBy1", { a });
}

/** The last step: what was done and what comes next ("Ask for consent", for every app). */
function OnStep({ q, name, done }: { q: AddOnInstallQuoteView; name: string; done: Done }) {
  const t = useT();
  if (done?.kind === "requested")
    return (
      <SuccessState
        autoDismissSeconds={0}
        next={t("console.apps.install.requested.next", { academy: q.academy.name })}
        title={t("console.apps.install.requested.title")}
      />
    );
  const setUp = SET_UP_HREF[q.addOn];
  // "Ask for consent" is next after every install (ACA-2606); the line says why for children's data.
  const links = [
    { label: t("console.apps.install.next.consent"), to: CONSENT_HREF },
    ...(setUp ? [{ label: t("console.apps.install.next.setUp"), to: setUp }] : []),
  ];
  return (
    <SuccessState
      autoDismissSeconds={0}
      links={links}
      next={
        q.asksFamilyConsent
          ? t("console.apps.install.next.consentWhy", { name })
          : t("console.apps.install.done.next")
      }
      title={t("console.apps.install.done.title", { name })}
    />
  );
}
