import {
  isApiError,
  newIdempotencyKey,
  type CustomDomainPurpose,
  type CustomDomainStage,
  type CustomDomainView,
} from "@academorix/api";
import {
  useAddCustomDomain,
  useCustomDomains,
  useDomainConnectOffer,
  useEmailCustomDomainSteps,
  useRemoveCustomDomain,
  useVerifyCustomDomain,
} from "@academorix/api/react";
import { CircleCheck, CircleDashed, Clock, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import {
  ActivityTimeline,
  CopyValue,
  EmptyState,
  LifecycleChip,
  notify,
  type ActivityEntry,
} from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Settings → Domains → Custom domain, Resend-style (S.12, BL 3.1, rows 20.15 / 20.27, ADR 0014
 * §7): add a subdomain the academy owns (`POST /tenancy/domains`), copy the DNS records it needs
 * — a TXT record proving ownership and a CNAME to Academorix — each with its own status, then
 * "Check DNS" (`PUT …/verify`); the server also re-checks in the background. The timeline shows
 * Added → DNS verified → Certificate issued → Live. Remove it any time (`DELETE`). Owners and
 * admins (`settings.tenant.edit`) manage domains. A domain serves the console or the academy
 * website (ADR-0021 §4); each purpose has its own CNAME target, shown in its records.
 */

const STAGES: readonly CustomDomainStage[] = [
  "added",
  "dns_verified",
  "certificate_issued",
  "live",
];

function StageChip({ stage }: { stage: CustomDomainStage }) {
  const { t } = useI18n();
  if (stage === "live")
    return <LifecycleChip label={t("console.settings.domains.status.live")} status="active" />;
  if (stage === "added")
    return <LifecycleChip label={t("console.settings.domains.status.pending")} status="pending" />;
  return <LifecycleChip label={t("console.settings.domains.status.issuing")} status="processing" />;
}

function DomainTimeline({ d, format }: { d: CustomDomainView; format: (iso: string) => string }) {
  const { t } = useI18n();
  const reached = STAGES.indexOf(d.stage);
  const at: Record<CustomDomainStage, string | null> = {
    added: d.createdAt,
    dns_verified: d.verifiedAt,
    certificate_issued: d.certificateIssuedAt,
    live: d.liveAt,
  };
  const entries: ActivityEntry[] = STAGES.map((s, i) => {
    const done = i <= reached;
    const when = at[s];
    return {
      id: s,
      icon: done ? <CircleCheck /> : i === reached + 1 ? <Clock /> : <CircleDashed />,
      status: done ? "success" : i === reached + 1 ? "current" : "muted",
      title: t.dynamic(`console.settings.domains.stage.${s}`, s),
      meta: done && when ? format(when) : undefined,
    };
  });
  return (
    <ActivityTimeline
      entries={entries}
      label={t("console.settings.domains.timeline", { host: d.hostname })}
    />
  );
}

/*
 * One-click DNS setup (E15): when the domain's DNS provider supports Domain Connect and is on the
 * platform's allow-list, the server answers an apply URL; the member approves the two records at
 * the provider, then presses "Check DNS". The manual records below stay for everyone.
 */
function ConnectOffer({ d }: { d: CustomDomainView }) {
  const { t } = useI18n();
  const offer = useDomainConnectOffer(d.id, d.stage === "added");
  const data = offer.data;
  if (d.stage !== "added" || !data?.offered || !data.applyUrl) return null;
  const url = data.applyUrl;
  return (
    <div className="space-y-2 rounded-surface border border-separator bg-surface p-3">
      <p className="type-small">
        {data.providerName
          ? t("console.settings.domains.connect.titleNamed", { provider: data.providerName })
          : t("console.settings.domains.connect.title")}
      </p>
      <p className="type-small text-muted">{t("console.settings.domains.connect.help")}</p>
      <Button
        size="sm"
        variant="primary"
        onPress={() => window.open(url, "_blank", "noopener,noreferrer")}
      >
        {t("console.settings.domains.connect.action")}
      </Button>
    </div>
  );
}

/**
 * A live domain's daily check (the server reads the DNS and the certificate every morning): what
 * it found, in words with an icon, never colour alone. A domain that needs attention keeps
 * opening until the date shown, then visitors see the free address.
 */
function DailyCheck({
  d,
  day,
  format,
}: {
  d: CustomDomainView;
  day: Intl.DateTimeFormat;
  format: (iso: string) => string;
}) {
  const { t } = useI18n();
  const h = d.health;
  if (!h) return null;
  const dns =
    h.dns === "found"
      ? t("console.settings.domains.health.recordsFound")
      : h.dns === "changed"
        ? h.foundCname
          ? t("console.settings.domains.health.recordsChangedTo", { found: h.foundCname })
          : t("console.settings.domains.health.recordsChanged")
        : t("console.settings.domains.health.recordsMissing");
  const cert =
    h.certificate === "valid"
      ? d.certificateValidUntil
        ? t("console.settings.domains.health.certValidUntil", {
            date: day.format(new Date(d.certificateValidUntil)),
          })
        : t("console.settings.domains.health.certValid")
      : t("console.settings.domains.health.certFailed");
  const ok = h.status === "healthy";
  const Icon = ok ? CircleCheck : TriangleExclamation;
  return (
    <div className="space-y-1 rounded-lg border border-separator bg-surface-secondary p-3">
      <p className="type-small flex items-center gap-2 font-medium">
        <Icon aria-hidden className={ok ? "size-4 text-success" : "size-4 text-warning"} />
        {ok
          ? t("console.settings.domains.health.healthy")
          : t("console.settings.domains.health.attention")}
      </p>
      <p className="type-caption text-muted">
        {t("console.settings.domains.health.checked", { when: format(h.checkedAt) })}
      </p>
      <ul className="type-small space-y-0.5">
        <li>{dns}</li>
        <li>{cert}</li>
      </ul>
      {h.opensUntil ? (
        <p className="type-caption text-muted">
          {t("console.settings.domains.health.opensUntil", {
            date: day.format(new Date(h.opensUntil)),
          })}
        </p>
      ) : null}
    </div>
  );
}

export function CustomDomainsBody() {
  const { t, formatLocale } = useI18n();
  const list = useCustomDomains();
  const add = useAddCustomDomain();
  const verify = useVerifyCustomDomain();
  const remove = useRemoveCustomDomain();
  const emailSteps = useEmailCustomDomainSteps();
  const [hostname, setHostname] = useState("");
  const [purpose, setPurpose] = useState<CustomDomainPurpose>("console");
  const [hostError, setHostError] = useState<string | null>(null);
  const [idem, setIdem] = useState(newIdempotencyKey);
  const [confirm, setConfirm] = useState<CustomDomainView | null>(null);
  const time = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const format = (iso: string) => time.format(new Date(iso));
  const day = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });

  if (list.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.domains.loading")} rows={2} />
      </div>
    );
  if (list.isError) return <ErrorNote error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data.canManage)
    return (
      <p className="type-small px-4 py-3 text-muted">{t("console.settings.domains.ownersOnly")}</p>
    );

  const submit = async () => {
    try {
      await add.mutateAsync({
        hostname: hostname.trim(),
        purpose,
        // One key per purpose: switching the choice after a failed add is a different request.
        idempotencyKey: `${idem}:${purpose}`,
      });
      setHostname("");
      setIdem(newIdempotencyKey());
    } catch (e) {
      // The server names the field (`invalid` / `apex` / `duplicate`): show it on the input.
      const field = isApiError(e) ? e.details.find((d) => d.field === "hostname") : undefined;
      if (field)
        setHostError(
          field.message === "duplicate"
            ? t("console.settings.domains.hostnameDuplicate")
            : field.message === "apex"
              ? t("console.settings.domains.hostnameApex")
              : t("console.settings.domains.hostnameInvalid"),
        );
      else notify.apiError(e);
    }
  };

  const check = async (d: CustomDomainView) => {
    try {
      const r = await verify.mutateAsync({ domainId: d.id });
      if (r.stage === "live")
        notify.success(t("console.settings.domains.live", { host: r.hostname }));
      else if (r.status === "verified")
        notify.success(t("console.settings.domains.verified", { host: r.hostname }));
      else
        notify.warning(
          t.dynamic(`console.settings.domains.problem.${r.lastProblem ?? "txt_missing"}`, ""),
        );
    } catch (e) {
      notify.apiError(e);
    }
  };

  const sendSteps = async (d: CustomDomainView) => {
    try {
      const r = await emailSteps.mutateAsync({ domainId: d.id });
      notify.success(t("console.settings.domains.stepsSent", { to: r.sentTo }));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="divide-y divide-separator">
      <p className="type-small px-4 py-3 text-muted sm:px-5">
        {t("console.settings.domains.explain")}
      </p>
      {list.data.domains.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="venue"
          title={t("console.settings.domains.none")}
          why={t("console.settings.domains.noneWhy")}
        />
      ) : (
        list.data.domains.map((d) => (
          <section key={d.id} aria-label={d.hostname} className="space-y-4 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium" dir="ltr">
                {d.hostname}
              </span>
              <span className="type-small text-muted">
                {t.dynamic(`console.settings.domains.serves.${d.purpose}`, d.purpose)}
              </span>
              <StageChip stage={d.stage} />
            </div>
            {d.stage === "live" && d.liveAt ? (
              <p className="type-small -mt-2 text-muted">
                {t("console.settings.domains.activeSince", {
                  date: day.format(new Date(d.liveAt)),
                })}
              </p>
            ) : null}
            {d.createdByName ? (
              <p className="type-small -mt-2 text-muted">
                {t("console.settings.domains.addedBy", {
                  when: format(d.createdAt),
                  name: d.createdByName,
                })}
              </p>
            ) : d.addedByFormerMember === true ? (
              // The member erased their account: the name is gone, so the line says so plainly.
              <p className="type-small -mt-2 text-muted">
                {t("console.settings.domains.addedByFormer", { when: format(d.createdAt) })}
              </p>
            ) : null}

            <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
              <div className="min-w-0 space-y-3">
                {d.stage === "added" ? <ConnectOffer d={d} /> : null}
                {d.stage !== "live" ? (
                  <p className="type-small text-muted">
                    {t("console.settings.domains.instructions")}
                  </p>
                ) : null}
                <ul aria-label={t("console.settings.domains.records")} className="space-y-3">
                  {d.records.map((r) => (
                    <li
                      key={r.purpose}
                      className="space-y-2 rounded-surface border border-separator p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-small rounded-control bg-surface-secondary px-1.5 py-0.5 font-mono">
                          {r.type}
                        </span>
                        <span className="type-small min-w-0 flex-1 text-muted">
                          {t.dynamic(`console.settings.domains.purpose.${r.purpose}`, r.purpose)}
                        </span>
                        <LifecycleChip
                          label={t.dynamic(`console.settings.domains.record.${r.status}`, r.status)}
                          status={r.status === "verified" ? "active" : "pending"}
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <CopyValue
                          label={t("console.settings.domains.recordName")}
                          value={r.name}
                        />
                        <CopyValue
                          label={t("console.settings.domains.recordValue")}
                          value={r.value}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
                {d.stage === "added" && d.lastProblem ? (
                  <p className="type-small text-warning" role="status">
                    {t.dynamic(`console.settings.domains.problem.${d.lastProblem}`, d.lastProblem)}
                    {d.lastCheckedAt
                      ? ` ${t("console.settings.domains.checkedAt", {
                          time: format(d.lastCheckedAt),
                        })}`
                      : ""}
                  </p>
                ) : null}
                {d.stage === "added" && d.foundCname ? (
                  <p className="type-small text-warning" role="status">
                    {t("console.settings.domains.foundCname", { found: d.foundCname })}
                  </p>
                ) : null}
                {d.health ? <DailyCheck d={d} day={day} format={format} /> : null}
                {d.certificateProblem ? (
                  <p className="type-small text-warning" role="status">
                    {t("console.settings.domains.certificateProblem", {
                      reason: d.certificateProblem,
                    })}
                  </p>
                ) : d.stage === "dns_verified" && !list.data.certificatesConfigured ? (
                  <p className="type-small text-warning" role="status">
                    {t("console.settings.domains.certificatesOff")}
                  </p>
                ) : d.stage === "dns_verified" || d.stage === "certificate_issued" ? (
                  <p className="type-small text-muted" role="status">
                    {t("console.settings.domains.certificatePending")}
                  </p>
                ) : null}
                {d.stage !== "live" ? (
                  <p className="type-small text-muted">
                    {d.checkingPaused
                      ? t("console.settings.domains.checkPaused")
                      : d.checkingUntil
                        ? t("console.settings.domains.checkEvery", {
                            minutes: d.checkEveryMinutes,
                            until: day.format(new Date(d.checkingUntil)),
                          })
                        : t("console.settings.domains.checkNow")}
                  </p>
                ) : null}
              </div>
              <DomainTimeline d={d} format={format} />
            </div>

            <div className="flex flex-wrap gap-2">
              {d.stage !== "live" ? (
                <Button
                  isPending={emailSteps.isPending && emailSteps.variables?.domainId === d.id}
                  size="sm"
                  variant="ghost"
                  onPress={() => void sendSteps(d)}
                >
                  {t("console.settings.domains.sendSteps")}
                </Button>
              ) : null}
              {d.stage !== "live" ? (
                <Button
                  isPending={verify.isPending && verify.variables?.domainId === d.id}
                  size="sm"
                  variant="secondary"
                  onPress={() => void check(d)}
                >
                  {t("console.settings.domains.check")}
                </Button>
              ) : null}
              <Button
                aria-label={t("console.settings.domains.removeLabel", { host: d.hostname })}
                size="sm"
                variant="tertiary"
                onPress={() => setConfirm(d)}
              >
                {t("console.settings.domains.remove")}
              </Button>
            </div>
          </section>
        ))
      )}

      <form
        className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-start sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (hostname.trim()) void submit();
        }}
      >
        <RadioGroup
          className="sm:col-span-2"
          value={purpose}
          onChange={(v) => setPurpose(v === "website" ? "website" : "console")}
        >
          <Label>{t("console.settings.domains.purposeLabel")}</Label>
          {(["console", "website"] as const).map((k) => (
            <Radio key={k} value={k}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t.dynamic(`console.settings.domains.serves.${k}`, k)}</Label>
                <Description>
                  {t.dynamic(`console.settings.domains.servesHelp.${k}`, k)}
                </Description>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
        <TextField
          isRequired
          isInvalid={hostError !== null}
          value={hostname}
          onChange={(v) => {
            setHostname(v);
            setHostError(null);
          }}
        >
          <Label>{t("console.settings.domains.hostname")}</Label>
          <Input
            dir="ltr"
            inputMode="url"
            placeholder={t("console.settings.domains.hostnamePlaceholder")}
          />
          <Description>{t("console.settings.domains.hostnameHelp")}</Description>
          <FieldError>{hostError}</FieldError>
        </TextField>
        <Button
          className="sm:mt-6"
          isDisabled={!hostname.trim()}
          isPending={add.isPending}
          type="submit"
        >
          {t("console.settings.domains.add")}
        </Button>
      </form>

      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm
            ? {
                title: t("console.settings.domains.removeTitle", { host: confirm.hostname }),
                body: t("console.settings.domains.removeBody"),
                confirmLabel: t("console.settings.domains.remove"),
              }
            : null
        }
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await remove.mutateAsync({ domainId: confirm.id });
            notify.success(t("console.settings.domains.removed", { host: confirm.hostname }));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </div>
  );
}
