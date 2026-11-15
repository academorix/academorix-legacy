import { newIdempotencyKey, type CustomDomainStage, type CustomDomainView } from "@academorix/api";
import {
  useAddOrgHubDomain,
  useOrgHubDomains,
  useRemoveOrgHubDomain,
  useVerifyOrgHubDomain,
} from "@academorix/api/react";
import type { OrgHubSettingsWire } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { Check, CircleCheck, Clock, Copy, Plus, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Input,
  Label,
  Skeleton,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { formatDate, formatDateTime, formatTime } from "@/components/dashboard/format";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { Toggle } from "./fields";
import { PublishConfirm } from "./publish-confirm";
import { useOwnDomainLine } from "./publish-words";

/*
 * The hub on its own domain (canvas EditorHubDomain): the organisation's hub page on a domain it
 * owns, from added to live and every day after. The same steps and records as an academy's own
 * domain (ADR 0014 §7), here under the hub's Address card:
 *   Address              the free hub address (always on), "Use your own domain" with the add-on
 *                        line from the price book, "Add a domain"
 *   Add a domain         a drawer: the domain (a subdomain), what it is for (the hub page, the
 *                        only choice), "Make it the main address"
 *   One card per domain  the four steps with their times (added · DNS records found · certificate
 *                        issued · live), the two records to add with Found / Not yet and Copy,
 *                        Check now, the steps by email; or why it failed and how to fix it; or,
 *                        once live, what it serves and since when, and Remove
 * The server reads the DNS and the certificate (`useVerifyOrgHubDomain`, and its own checks every
 * few minutes); nothing here decides that a domain works. An owner or admin of the organisation
 * adds it (`canManage`, the server's answer) and the Own domain add-on must run for it.
 */

const STAGES: readonly CustomDomainStage[] = [
  "added",
  "dns_verified",
  "certificate_issued",
  "live",
];

export function HubAddress({ view }: { view: OrgHubSettingsWire }) {
  const t = useT();
  const q = useOrgHubDomains(view.organization.id);
  const [adding, setAdding] = useState(false);
  const line = useOwnDomainLine();
  const free = `${view.slug}.${view.apex}`;
  const live = view.enabled && view.publishedAt !== null;
  const data = q.data;
  const domains = data?.domains ?? [];
  const addOn = data?.addOn;
  const canManage = data?.canManage ?? view.canEdit;
  const price =
    line.kind === "price"
      ? formatMoney({ amountMinor: line.amountMinor, currency: line.currency })
      : null;
  const example = `www.${view.slug}.example`;
  const row = "flex items-start gap-3 py-3 first:pt-0 last:pb-0";
  return (
    <section
      aria-labelledby="hub-address-title"
      className="grid gap-4 rounded-xl border border-separator bg-surface p-5"
    >
      <header className="grid gap-0.5">
        <h2 className="type-h3" id="hub-address-title">
          {t("console.website.hubDomain.title")}
        </h2>
        <span className="type-caption text-muted">
          {t("console.website.hubDomain.subtitle", { name: view.organization.name })}
        </span>
      </header>
      <ul className="grid divide-y divide-separator">
        <li className={row}>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="type-small break-all font-mono" dir="ltr">
              {free}
            </span>
            <span className="type-caption text-muted">
              {t("console.website.hubDomain.freeAddress")}
            </span>
          </span>
          {live ? (
            <StatusChip
              icon={CircleCheck}
              label={t("console.website.settings.live")}
              tone="success"
            />
          ) : (
            <StatusChip icon={Clock} label={t("console.website.settings.notLive")} tone="default" />
          )}
        </li>
        <li className={row}>
          <span className="grid min-w-0 flex-1 gap-1">
            <b className="type-small">{t("console.website.settings.useOwnDomain")}</b>
            <span className="type-caption text-muted">
              {t("console.website.hubDomain.ownLike", { example })}
            </span>
          </span>
          {domains.length === 0 ? (
            <Button
              isDisabled={!canManage || !addOn?.active}
              size="sm"
              variant="secondary"
              onPress={() => setAdding(true)}
            >
              <Plus aria-hidden className="size-4" />
              {t("console.website.hubDomain.add")}
            </Button>
          ) : null}
        </li>
      </ul>
      {q.isPending ? (
        <Skeleton className="h-24 w-full rounded-lg" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          {!addOn?.active && domains.length === 0 ? (
            <Notice kind="info">
              {canManage
                ? price
                  ? t("console.website.hubDomain.needsAddOn", {
                      price,
                      name: view.organization.name,
                    })
                  : t("console.website.hubDomain.needsAddOnApps", { name: view.organization.name })
                : t("console.website.hubDomain.needsAddOnOwner", {
                    name: view.organization.name,
                  })}
            </Notice>
          ) : null}
          {domains.map((d) => (
            <HubDomainCard
              key={d.id}
              activeSince={addOn?.since ?? null}
              canManage={canManage}
              domain={d}
              free={free}
              listed={view.academies.filter((a) => a.listed).length}
              organizationId={view.organization.id}
            />
          ))}
        </>
      )}
      <AddHubDomainDrawer
        free={free}
        isOpen={adding}
        organizationId={view.organization.id}
        slug={view.slug}
        onOpenChange={setAdding}
      />
    </section>
  );
}

// --- Add a domain (drawer) -----------------------------------------------------------------------------

/** A hostname the server will accept: a subdomain with at least one dot, letters / digits / hyphens. */
const looksLikeHost = (v: string): boolean =>
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v);

function AddHubDomainDrawer({
  isOpen,
  onOpenChange,
  organizationId,
  slug,
  free,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  slug: string;
  free: string;
}) {
  const t = useT();
  const add = useAddOrgHubDomain();
  const [host, setHost] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const clean = host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  const close = (open: boolean) => {
    if (!open) {
      setHost("");
      setProblem(null);
    }
    onOpenChange(open);
  };
  const submit = () => {
    if (!looksLikeHost(clean)) return setProblem(t("console.website.hubDomain.hostShape"));
    setProblem(null);
    add.mutate(
      { organizationId, hostname: clean, idempotencyKey: newIdempotencyKey() },
      {
        onSuccess: () => {
          notify.success(t("console.website.hubDomain.added"));
          close(false);
        },
        onError: (e) =>
          setProblem(
            e instanceof Error && e.message ? e.message : t("console.website.hubDomain.addFailed"),
          ),
      },
    );
  };
  return (
    <OverlaySheet
      ariaLabel={t("console.website.hubDomain.addTitle")}
      isOpen={isOpen}
      size="md"
      onOpenChange={close}
    >
      <ResourceDrawer
        cancelLabel={t("console.website.hubDomain.cancel")}
        primary={{
          label: t("console.website.hubDomain.addButton"),
          onPress: submit,
          isPending: add.isPending,
          isDisabled: clean === "",
        }}
        title={t("console.website.hubDomain.addTitle")}
      >
        <div className="grid gap-6">
          <TextField isInvalid={!!problem} name="hostname" value={host} onChange={setHost}>
            <Label className="type-small font-semibold">
              {t("console.website.hubDomain.domain")}
            </Label>
            <Input
              autoCapitalize="none"
              autoComplete="off"
              dir="ltr"
              placeholder={`www.${slug}.example`}
              spellCheck={false}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <Description>{t("console.website.hubDomain.domainHelp")}</Description>
            )}
          </TextField>
          <fieldset className="grid gap-2">
            <legend className="type-small mb-1 font-semibold">
              {t("console.website.hubDomain.useFor")}
            </legend>
            <Checkbox isDisabled isSelected>
              <Checkbox.Content className="flex items-start gap-3">
                <Checkbox.Control className="mt-0.5">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="grid gap-0.5">
                  <span className="type-small">{t("console.website.hubDomain.forHub")}</span>
                  <span className="type-caption text-muted">
                    {t("console.website.hubDomain.forHubHelp")}
                  </span>
                </span>
              </Checkbox.Content>
            </Checkbox>
          </fieldset>
          <Toggle
            help={t("console.website.hubDomain.mainHelp", { free })}
            isDisabled
            isSelected
            label={t("console.website.hubDomain.main")}
            onChange={() => undefined}
          />
        </div>
      </ResourceDrawer>
    </OverlaySheet>
  );
}

// --- One domain, whatever its state ------------------------------------------------------------------

type Standing = "waiting" | "issuing" | "failed" | "live" | "attention";

/** Where a domain stands: waiting for DNS, a certificate on the way, needs action, live, live but changed. */
function standingOf(d: CustomDomainView): Standing {
  if (d.stage === "live") return d.lastProblem ? "attention" : "live";
  if (d.certificateProblem && d.stage === "dns_verified") return "failed";
  if (d.stage === "added") return d.lastProblem && d.lastCheckedAt ? "failed" : "waiting";
  return "issuing";
}

function HubDomainCard({
  domain: d,
  organizationId,
  canManage,
  free,
  listed,
  activeSince,
}: {
  domain: CustomDomainView;
  organizationId: string;
  canManage: boolean;
  free: string;
  listed: number;
  activeSince: string | null;
}) {
  const t = useT();
  const verify = useVerifyOrgHubDomain();
  const remove = useRemoveOrgHubDomain();
  const [removing, setRemoving] = useState(false);
  const standing = standingOf(d);
  const reached = STAGES.indexOf(d.stage);
  const at: Record<CustomDomainStage, string | null> = {
    added: d.createdAt,
    dns_verified: d.verifiedAt,
    certificate_issued: d.certificateIssuedAt,
    live: d.liveAt,
  };
  const failedAt: CustomDomainStage | null =
    standing === "failed" ? (d.stage === "added" ? "dns_verified" : "certificate_issued") : null;

  const check = () =>
    verify.mutate(
      { organizationId, domainId: d.id, idempotencyKey: newIdempotencyKey() },
      { onError: (e) => notify.apiError(e) },
    );

  const sub = (s: CustomDomainStage): string => {
    const when = at[s];
    const done = STAGES.indexOf(s) <= reached && !(failedAt === s);
    const waitingDns = standing === "waiting" || standing === "failed";
    if (s === "added") return when ? formatDateTime(when) : "";
    if (s === "dns_verified")
      return done && when
        ? formatDateTime(when)
        : failedAt === s
          ? t("console.website.hubDomain.step.dnsFailed")
          : t("console.website.hubDomain.step.dnsWaiting", {
              time: d.lastCheckedAt ? formatTime(d.lastCheckedAt) : "—",
            });
    if (s === "certificate_issued")
      return done && when
        ? `${formatDateTime(when)} · ${t("console.website.hubDomain.step.renews")}`
        : failedAt === s
          ? t("console.website.hubDomain.step.certFailed")
          : waitingDns
            ? t("console.website.hubDomain.step.certNext")
            : t("console.website.hubDomain.step.certSoon");
    return done && when ? formatDateTime(when) : t("console.website.hubDomain.step.liveNext");
  };

  const chip =
    standing === "live" ? (
      <StatusChip icon={CircleCheck} label={t("console.website.settings.live")} tone="success" />
    ) : standing === "waiting" ? (
      <StatusChip icon={Clock} label={t("console.website.hubDomain.chip.waiting")} tone="warning" />
    ) : standing === "issuing" ? (
      <StatusChip icon={Clock} label={t("console.website.hubDomain.chip.issuing")} tone="warning" />
    ) : (
      <StatusChip
        icon={TriangleExclamation}
        label={
          standing === "attention"
            ? t("console.website.hubDomain.chip.attention")
            : t("console.website.hubDomain.chip.failed")
        }
        tone="danger"
      />
    );

  const mail = () => {
    const body = d.records.map((r) => `${r.type}\t${r.name}\t${r.value}`).join("\n");
    return `mailto:?subject=${encodeURIComponent(
      t("console.website.hubDomain.mailSubject", { host: d.hostname }),
    )}&body=${encodeURIComponent(`${t("console.website.hubDomain.mailBody", { host: d.hostname })}\n\n${body}`)}`;
  };

  const reason = fixFor(d, t);

  return (
    <article
      aria-label={d.hostname}
      className="grid gap-5 rounded-xl border border-separator bg-surface-secondary p-5"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid min-w-0 flex-1 gap-0.5">
          <b className="type-small break-all font-mono" dir="ltr">
            {d.hostname}
          </b>
          <span className="type-caption text-muted">
            {standing === "live" || standing === "attention"
              ? d.lastCheckedAt
                ? t("console.website.hubDomain.checkedDaily", {
                    when: formatDateTime(d.lastCheckedAt),
                  })
                : t("console.website.hubDomain.kind")
              : t("console.website.hubDomain.kind")}
          </span>
        </span>
        {chip}
      </header>

      {standing === "attention" || standing === "failed" ? (
        <div
          className="grid gap-2 rounded-lg bg-danger-soft p-3 text-danger-soft-foreground"
          role="alert"
        >
          <span className="flex items-start gap-2">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="type-small">{reason.what}</span>
          </span>
          <b className="type-small font-semibold">{t("console.website.hubDomain.howToFix")}</b>
          <ol className="type-small grid list-decimal gap-1 ps-5">
            {reason.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      ) : null}

      <ol className="grid gap-3">
        {STAGES.map((s) => {
          const i = STAGES.indexOf(s);
          const done = i <= reached && failedAt !== s;
          const current = !done && i === reached + 1 && failedAt !== s && standing !== "attention";
          return (
            <li key={s} className="flex items-start gap-3">
              <StepMark current={current} done={done} failed={failedAt === s} />
              <span className="grid gap-0.5">
                <b className="type-small">{t.dynamic(`console.settings.domains.stage.${s}`, s)}</b>
                <span className="type-caption text-muted">{sub(s)}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {d.stage === "added" ? (
        <div className="grid gap-3">
          <b className="type-small font-semibold">{t("console.website.hubDomain.addRecords")}</b>
          <ul className="grid divide-y divide-separator">
            {d.records.map((r) => (
              <li key={`${r.type}:${r.name}`} className="grid gap-2 py-3">
                <span className="flex items-center gap-3">
                  <code className="type-caption rounded-md bg-default px-2 py-1 font-semibold">
                    {r.type}
                  </code>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="type-caption text-muted">
                      {t("console.website.hubDomain.recName")}
                    </span>
                    <code className="type-caption break-all" dir="ltr">
                      {r.name}
                    </code>
                  </span>
                  {r.status === "verified" ? (
                    <StatusChip
                      icon={Check}
                      label={t("console.website.hubDomain.found")}
                      tone="success"
                    />
                  ) : (
                    <StatusChip
                      icon={Clock}
                      label={t("console.website.hubDomain.notYet")}
                      tone="default"
                    />
                  )}
                </span>
                <span className="flex items-end gap-3">
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="type-caption text-muted">
                      {t("console.website.hubDomain.recValue")}
                    </span>
                    <code className="type-caption break-all" dir="ltr">
                      {r.value}
                    </code>
                  </span>
                  <CopyButton
                    label={t("console.website.hubDomain.copyRecord", {
                      type: r.type,
                      name: r.name,
                    })}
                    value={r.value}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="type-caption text-muted">{t("console.website.hubDomain.dnsTakes")}</p>
        </div>
      ) : null}

      {standing === "live" || standing === "attention" ? (
        <dl className="type-small grid gap-2">
          <Fact label={t("console.website.hubDomain.fact.page")} mono value={d.hostname} />
          <Fact
            label={t("console.website.hubDomain.fact.academies")}
            value={t("console.website.hubDomain.fact.academiesValue", { count: listed })}
          />
          <Fact
            label={t("console.website.hubDomain.fact.since")}
            value={d.liveAt ? formatDate(d.liveAt) : activeSince ? formatDate(activeSince) : "—"}
          />
          <Fact
            help={t("console.website.hubDomain.fact.freeHelp")}
            label={t("console.website.hubDomain.fact.free")}
            mono
            value={free}
          />
        </dl>
      ) : null}

      {canManage ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
          {standing === "live" || standing === "attention" ? (
            standing === "live" ? (
              <span className="grid gap-0.5">
                <b className="type-small">{t("console.website.hubDomain.removeTitle")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.hubDomain.removeHelp")}
                </span>
              </span>
            ) : (
              <span />
            )
          ) : (
            <a
              className="type-small font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={mail()}
            >
              {t("console.website.hubDomain.sendSteps")}
            </a>
          )}
          <span className="flex flex-wrap items-center gap-2">
            {standing !== "live" ? (
              <Button isPending={verify.isPending} size="sm" variant="secondary" onPress={check}>
                {standing === "failed"
                  ? t(
                      d.stage === "added"
                        ? "console.website.hubDomain.checkAgain"
                        : "console.website.hubDomain.tryAgain",
                    )
                  : t("console.website.hubDomain.checkNow")}
              </Button>
            ) : null}
            <Button size="sm" variant="danger-soft" onPress={() => setRemoving(true)}>
              {t("console.website.hubDomain.remove")}
            </Button>
          </span>
        </footer>
      ) : null}

      <PublishConfirm
        isOpen={removing}
        spec={{
          title: t("console.website.hubDomain.removeAsk", { host: d.hostname }),
          body: t("console.website.hubDomain.removeBody", { free }),
          note: t("console.website.hubDomain.removeNote"),
          cancelLabel: t("console.website.hubDomain.keep"),
          confirmLabel: t("console.website.hubDomain.remove"),
          tone: "danger",
        }}
        onConfirm={async () => {
          try {
            await remove.mutateAsync({
              organizationId,
              domainId: d.id,
              idempotencyKey: newIdempotencyKey(),
            });
            notify.success(t("console.website.hubDomain.removed"));
          } catch (e) {
            notify.apiError(e);
            throw e;
          }
        }}
        onOpenChange={setRemoving}
      />
    </article>
  );
}

/** What went wrong and how to fix it, in words, from what the server found on its last check. */
function fixFor(
  d: CustomDomainView,
  t: ReturnType<typeof useT>,
): { what: string; steps: string[] } {
  const routing = d.records.find((r) => r.purpose === "routing");
  const root = d.hostname.split(".").slice(-2).join(".");
  const label = d.hostname.split(".")[0] ?? d.hostname;
  if (d.stage !== "added" && d.certificateProblem)
    return {
      what: t("console.website.hubDomain.fix.cert", { reason: d.certificateProblem }),
      steps: [t("console.website.hubDomain.fix.certStep", { root })],
    };
  const missing = d.records.find((r) => r.status !== "verified") ?? routing;
  return {
    what:
      d.stage === "live"
        ? t("console.website.hubDomain.fix.changed", { type: missing?.type ?? "CNAME", label })
        : t("console.website.hubDomain.fix.missing", { type: missing?.type ?? "CNAME", label }),
    steps: [
      t("console.website.hubDomain.fix.step1", { root }),
      t("console.website.hubDomain.fix.step2", {
        type: missing?.type ?? "CNAME",
        label,
        value: missing?.value ?? "",
      }),
      t("console.website.hubDomain.fix.step3", { label }),
    ],
  };
}

function StepMark({ done, current, failed }: { done: boolean; current: boolean; failed: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2",
        done && "border-success/30 bg-success-soft text-success",
        current && "border-accent bg-transparent",
        failed && "border-danger/40 bg-danger-soft text-danger",
        !done && !current && !failed && "border-separator bg-surface text-muted",
      )}
    >
      {done ? (
        <Check className="size-3.5" />
      ) : failed ? (
        <TriangleExclamation className="size-3.5" />
      ) : null}
    </span>
  );
}

function Fact({
  label,
  value,
  mono,
  help,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
  help?: string;
}) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="grid gap-0.5">
        <span
          className={clsx("font-semibold", mono && "break-all font-mono")}
          dir={mono ? "ltr" : undefined}
        >
          {value}
        </span>
        {help ? <span className="type-caption text-muted">{help}</span> : null}
      </dd>
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const t = useT();
  return (
    <Button
      isIconOnly
      aria-label={label}
      size="sm"
      variant="ghost"
      onPress={async () => {
        try {
          await navigator.clipboard.writeText(value);
          notify.success(t("console.website.hubDomain.copied"));
        } catch {
          notify.danger(t("console.settings.copy.failed"));
        }
      }}
    >
      <Copy aria-hidden className="size-4" />
    </Button>
  );
}
