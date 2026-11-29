import type { CustomDomainStage, CustomDomainView } from "@academorix/api";
import {
  useAddOrgHubDomain,
  useOrgHubDomains,
  useEmailOrgHubDomainSteps,
  useRemoveOrgHubDomain,
  useSetOrgHubDomainMain,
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

import { OverlaySheet } from "@/components/dashboard/drawer";
import { formatDate, formatDateTime, formatTime } from "@/components/dashboard/format";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { Toggle } from "./fields";
import { PublishConfirm } from "./publish-confirm";
import { useOwnDomainLine } from "./publish-words";
import { EditorDrawer } from "./editor-bits";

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

// The hub domain hooks add the idempotency key themselves (`withIdempotencyKey`); their input type
// asks for one by mistake, so the three calls below say what the hook takes (reported to the lead).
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
      className="grid gap-4 rounded-surface border border-separator bg-surface p-5"
    >
      <header className="grid gap-1">
        <h2 className="type-h3" id="hub-address-title">
          {t("console.website.hubDomain.title")}
        </h2>
        <span className="type-caption text-muted">
          {t("console.website.hubDomain.subtitle", { name: view.organization.name })}
        </span>
      </header>
      <ul className="grid divide-y divide-separator">
        <li className={row}>
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="type-small break-all font-mono!" dir="ltr">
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
        <Skeleton className="h-24 w-full rounded-surface" />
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
  const [main, setMain] = useState(true);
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
      { organizationId, hostname: clean, main },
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
      <EditorDrawer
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
            <Label className="type-small font-semibold!">
              {t("console.website.hubDomain.domain")}
            </Label>
            <Input
              autoCapitalize="none"
              autoComplete="off"
              dir="ltr"
              placeholder={`www.${slug}.example`} /* i18n-ignore: example address */
              spellCheck={false}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <Description>{t("console.website.hubDomain.domainHelp")}</Description>
            )}
          </TextField>
          <fieldset className="grid gap-2">
            <legend className="type-small mb-1 font-semibold!">
              {t("console.website.hubDomain.useFor")}
            </legend>
            <Checkbox isDisabled isSelected>
              <Checkbox.Content className="flex items-start gap-3">
                <Checkbox.Control className="mt-0.5">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="grid gap-1">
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
            isSelected={main}
            label={t("console.website.hubDomain.main")}
            onChange={setMain}
          />
        </div>
      </EditorDrawer>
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
  const setMain = useSetOrgHubDomainMain();
  const emailSteps = useEmailOrgHubDomainSteps();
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
      { organizationId, domainId: d.id },
      {
        onError: (e) => notify.apiError(e),
      },
    );

  // How long the server keeps looking by itself (it checks in the background, then pauses until
  // the person presses Check again).
  const checkLine = d.checkingPaused
    ? t("console.website.hubDomain.step.checkPaused")
    : d.checkingUntil
      ? t("console.website.hubDomain.step.checkUntil", { date: formatDate(d.checkingUntil) })
      : t("console.website.hubDomain.step.checkAgainHint");

  const sub = (s: CustomDomainStage): string => {
    const when = at[s];
    const done = STAGES.indexOf(s) <= reached && !(failedAt === s);
    const waitingDns = standing === "waiting" || standing === "failed";
    if (s === "added")
      return when
        ? d.createdByName
          ? t("console.website.hubDomain.step.addedBy", {
              when: formatDateTime(when),
              name: d.createdByName,
            })
          : d.addedByFormerMember === true
            ? t("console.website.hubDomain.step.addedByFormer", { when: formatDateTime(when) })
            : formatDateTime(when)
        : "";
    if (s === "dns_verified")
      return done && when
        ? formatDateTime(when)
        : failedAt === s
          ? `${t("console.website.hubDomain.step.dnsFailed")}. ${checkLine}`
          : d.lastCheckedAt
            ? t("console.website.hubDomain.step.dnsWaitingEvery", {
                minutes: d.checkEveryMinutes,
                time: formatTime(d.lastCheckedAt),
              })
            : t("console.website.hubDomain.step.dnsWaitingFirst", {
                minutes: d.checkEveryMinutes,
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

  const reason = fixFor(d, t);
  const kindLine = d.isMain
    ? t("console.website.hubDomain.kind")
    : t("console.website.hubDomain.kindNotMain");
  const sendSteps = () =>
    emailSteps.mutate(
      { organizationId, domainId: d.id },
      {
        onSuccess: (r) =>
          notify.success(t("console.website.hubDomain.stepsSent", { to: r.sentTo })),
        onError: (e) => notify.apiError(e),
      },
    );

  return (
    <article
      aria-label={d.hostname}
      className="grid gap-5 rounded-surface border border-separator bg-surface-secondary p-5"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid min-w-0 flex-1 gap-1">
          <b className="type-small break-all font-mono!" dir="ltr">
            {d.hostname}
          </b>
          <span className="type-caption text-muted">
            {standing === "live" || standing === "attention"
              ? d.lastCheckedAt
                ? t("console.website.hubDomain.checkedDaily", {
                    when: formatDateTime(d.lastCheckedAt),
                  })
                : kindLine
              : kindLine}
          </span>
        </span>
        {chip}
      </header>

      {standing === "attention" || standing === "failed" ? (
        <Notice kind="danger">
          <span className="grid gap-2">
            <span>{reason.what}</span>
            <b className="font-semibold">{t("console.website.hubDomain.howToFix")}</b>
            <ol className="grid list-decimal gap-1 ps-5">
              {reason.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </span>
        </Notice>
      ) : null}

      <ol className="grid gap-3">
        {STAGES.map((s) => {
          const i = STAGES.indexOf(s);
          const done = i <= reached && failedAt !== s;
          const current = !done && i === reached + 1 && failedAt !== s && standing !== "attention";
          return (
            <li key={s} className="flex items-start gap-3">
              <StepMark current={current} done={done} failed={failedAt === s} />
              <span className="grid gap-1">
                <b className="type-small">{t.dynamic(`console.settings.domains.stage.${s}`, s)}</b>
                <span className="type-caption text-muted">{sub(s)}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {d.stage === "added" ? (
        <div className="grid gap-3">
          <b className="type-small font-semibold!">{t("console.website.hubDomain.addRecords")}</b>
          <ul className="grid divide-y divide-separator">
            {d.records.map((r) => (
              <li key={`${r.type}:${r.name}`} className="grid gap-2 py-3">
                <span className="flex items-center gap-3">
                  <code className="type-caption rounded-control bg-default px-2 py-1 font-semibold!">
                    {r.type}
                  </code>
                  <span className="grid min-w-0 flex-1 gap-1">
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
                  <span className="grid min-w-0 flex-1 gap-1">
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
            value={
              d.liveAt
                ? formatDate(d.liveAt)
                : activeSince
                  ? formatDate(activeSince)
                  : t("console.website.hubDomain.fact.sinceNone")
            }
          />
          <Fact
            help={t("console.website.hubDomain.fact.freeHelp")}
            label={t("console.website.hubDomain.fact.free")}
            mono
            value={free}
          />
        </dl>
      ) : null}

      {(standing === "live" || standing === "attention") && d.health ? (
        <section aria-label={t("console.website.hubDomain.health.title")} className="grid gap-2">
          <ul className="grid divide-y divide-separator rounded-surface border border-separator bg-surface">
            <li className="flex items-start justify-between gap-3 p-3">
              <span className="grid min-w-0 gap-1">
                <b className="type-small">{t("console.website.hubDomain.health.records")}</b>
                <span className="type-caption text-muted">
                  {d.health.dns === "found"
                    ? t("console.website.hubDomain.health.recordsFound")
                    : d.health.dns === "changed"
                      ? t("console.website.hubDomain.health.recordsChanged")
                      : t("console.website.hubDomain.health.recordsMissing")}
                </span>
              </span>
              <StatusChip
                icon={d.health.dns === "found" ? CircleCheck : TriangleExclamation}
                label={
                  d.health.dns === "found"
                    ? t("console.website.hubDomain.found")
                    : t("console.website.hubDomain.health.changed")
                }
                tone={d.health.dns === "found" ? "success" : "danger"}
              />
            </li>
            <li className="flex items-start justify-between gap-3 p-3">
              <span className="grid min-w-0 gap-1">
                <b className="type-small">{t("console.website.hubDomain.health.certificate")}</b>
                <span className="type-caption text-muted">
                  {d.health.certificate === "valid" && d.certificateValidUntil
                    ? t("console.website.hubDomain.health.validUntilRenews", {
                        date: formatDate(d.certificateValidUntil),
                      })
                    : d.health.certificate === "valid"
                      ? t("console.website.hubDomain.step.renews")
                      : t("console.website.hubDomain.step.certFailed")}
                </span>
              </span>
              <StatusChip
                icon={d.health.certificate === "valid" ? CircleCheck : TriangleExclamation}
                label={
                  d.health.certificate === "valid"
                    ? t("console.website.hubDomain.health.valid")
                    : t("console.website.hubDomain.chip.failed")
                }
                tone={d.health.certificate === "valid" ? "success" : "danger"}
              />
            </li>
          </ul>
          {d.health.opensUntil ? (
            <p className="type-caption text-muted">
              {t("console.website.hubDomain.health.opensUntil", {
                date: formatDate(d.health.opensUntil),
              })}
            </p>
          ) : null}
        </section>
      ) : null}

      {canManage && standing === "live" ? (
        <Toggle
          help={t("console.website.hubDomain.mainHelp", { free })}
          isDisabled={setMain.isPending}
          isSelected={d.isMain}
          label={t("console.website.hubDomain.main")}
          onChange={(main) =>
            setMain.mutate(
              { organizationId, domainId: d.id, main },
              { onError: (e) => notify.apiError(e) },
            )
          }
        />
      ) : null}

      {canManage ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
          {standing === "live" || standing === "attention" ? (
            standing === "live" ? (
              <span className="grid gap-1">
                <b className="type-small">{t("console.website.hubDomain.removeTitle")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.hubDomain.removeHelp")}
                </span>
              </span>
            ) : (
              <span />
            )
          ) : (
            <Button isPending={emailSteps.isPending} size="sm" variant="ghost" onPress={sendSteps}>
              {t("console.website.hubDomain.sendSteps")}
            </Button>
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
            await remove.mutateAsync({ organizationId, domainId: d.id });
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
        ? d.foundCname
          ? t("console.website.hubDomain.fix.changedFound", {
              type: missing?.type ?? "CNAME",
              label,
              found: d.foundCname,
            })
          : t("console.website.hubDomain.fix.changed", { type: missing?.type ?? "CNAME", label })
        : d.foundCname
          ? t("console.website.hubDomain.fix.missingFound", {
              type: missing?.type ?? "CNAME",
              label,
              found: d.foundCname,
            })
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
        "mt-0.5 grid size-6 shrink-0 place-items-center rounded-control border-2",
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
      <dd className="grid gap-1">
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
