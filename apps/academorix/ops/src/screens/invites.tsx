import type { OperatorAcademyInvite } from "@academorix/api";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import {
  useIssueAcademyInvite,
  useOperatorAcademyInvites,
  useOperatorFoundingPlaces,
  useReleaseFoundingOfferPlace,
  useRevokeAcademyInvite,
} from "@academorix/api/react";
import { ACADEMY_PLANS, FOUNDING_OFFER_KEYS, isAcademyPlanId } from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { ArrowRotateRight } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import { matchesText } from "@/functions/filter.function";
import { reasonOk } from "@/functions/go-live.function";
import { grantableKeys, placesLine } from "@/functions/founding-offer.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  canReleaseOfferPlace,
  canRevoke,
  EMAIL_LANGUAGES,
  EXPIRY_DAYS,
  EXPIRY_DEFAULT,
  INVITE_FILTERS,
  inviteProblem,
  issueInput,
  NOTE_MAX,
  signUpLink,
  visibleInvites,
  type EmailLanguage,
  type ExpiryDays,
  type InviteFilter,
} from "@/functions/invites.function";
import {
  ActionError,
  Choice,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  SearchBox,
  Section,
  Toolbar,
} from "@/components/ui";

/*
 * Academy invites (invite-only sign-up, roster `support`; the server answers `not_found` to
 * anyone else). An operator issues an invite bound to a founder's email, with a note and an
 * expiry. The code comes back once: it is shown in the success state only, with a copy button and
 * the console sign-up link, and is never stored, logged or put in a URL. The list shows every
 * invite's state; an open one can be revoked.
 */
export function InvitesScreen() {
  const { t } = useI18n();
  const issue = useIssueAcademyInvite();
  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.invites.note")} title={t("ops.invites.title")} />
      {issue.data ? (
        // Leaving this state drops the answer (and the code) from memory: `reset()`, gcTime 0.
        <Issued
          code={issue.data.code}
          emailSent={issue.data.emailSent}
          invite={issue.data.invite}
          onDone={() => issue.reset()}
        />
      ) : (
        <IssueForm
          error={issue.error}
          isPending={issue.isPending}
          onIssue={(input) => issue.mutate(input)}
        />
      )}
      <InviteList />
    </div>
  );
}

function IssueForm({
  isPending,
  error,
  onIssue,
}: {
  isPending: boolean;
  error: unknown;
  onIssue: (input: ReturnType<typeof issueInput>) => void;
}) {
  const { t, locale } = useI18n();
  // ACA-2135: places used / total; while every place is taken no offer can be picked.
  const places = useOperatorFoundingPlaces().data ?? null;
  const line = placesLine(places);
  const [language, setLanguage] = useState<EmailLanguage>(
    locale === "ar" || locale === "ru" ? locale : "en",
  );
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [ttlDays, setTtlDays] = useState<ExpiryDays>(EXPIRY_DEFAULT);
  // Backlog L13: the founding offer the academy is charged (none = the price book's list price).
  const [offer, setOffer] = useState("");
  const [tried, setTried] = useState(false);
  // With every place taken, the form never sends an offer (the server would refuse it).
  const offerPicked = places?.full ? "" : offer;
  const form = { email, note, ttlDays, language, offer: offerPicked };
  const problem = inviteProblem(form);
  // The terms are the server's (Ops-global settings); none is computed here.
  const offerLabel = (key: string) =>
    places
      ? t(
          places.monthlyPriceMinor === 0
            ? "ops.invites.offer.label"
            : "ops.invites.offer.labelPaid",
          {
            plan: isAcademyPlanId(places.plan) ? ACADEMY_PLANS[places.plan].name : places.plan,
            months: places.freeMonths,
          },
        )
      : key;
  return (
    <Section title={t("ops.invites.issue.title")}>
      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (!problem && !isPending) onIssue(issueInput(form));
        }}
      >
        <TextField
          className="max-w-md"
          isInvalid={tried && problem === "email"}
          isRequired
          name="email"
          type="email"
          value={email}
          onChange={setEmail}
        >
          <Label>{t("ops.invites.email")}</Label>
          <Input autoComplete="off" dir="ltr" />
          <Description>{t("ops.invites.emailHint")}</Description>
          <FieldError>{t("ops.invites.emailInvalid")}</FieldError>
        </TextField>
        <TextField
          className="max-w-md"
          isInvalid={tried && problem === "note"}
          name="note"
          value={note}
          onChange={setNote}
        >
          <Label>{t("ops.invites.noteLabel")}</Label>
          <Input maxLength={NOTE_MAX} />
          <Description>{t("ops.invites.noteHint")}</Description>
          <FieldError>{t("ops.invites.noteLong")}</FieldError>
        </TextField>
        <Picker
          isRequired
          className="max-w-md"
          label={t("ops.invites.expiry")}
          options={EXPIRY_DAYS.map((d) => ({
            id: String(d),
            label: t("ops.invites.expiryDays", { count: d }),
          }))}
          value={String(ttlDays)}
          onChange={(v) => {
            if (v !== null) setTtlDays(Number(v) as ExpiryDays);
          }}
        />
        <Picker
          isRequired
          className="max-w-md"
          label={t("ops.invites.language")}
          options={EMAIL_LANGUAGES.map((l) => ({ id: l, label: t(`ops.invites.language.${l}`) }))}
          value={language}
          onChange={(v) => {
            if (v !== null) setLanguage(v as EmailLanguage);
          }}
        />
        <p className="text-xs text-muted">{t("ops.invites.languageHint")}</p>
        <Choice
          label={t("ops.invites.offer")}
          options={[
            { id: "", label: t("ops.invites.offer.none") },
            ...grantableKeys(FOUNDING_OFFER_KEYS, places).map((k) => ({
              id: k,
              label: offerLabel(k),
            })),
          ]}
          value={offerPicked}
          onChange={setOffer}
        />
        {line ? (
          <p
            className={`text-sm ${line.key === "ops.offer.placesFull" ? "text-warning" : "text-muted"}`}
            role="status"
          >
            {t(line.key, { used: line.used, total: line.total })}
          </p>
        ) : null}
        <p className="text-xs text-muted">{t("ops.invites.offerHint")}</p>
        <ActionError error={error} />
        <Button isPending={isPending} type="submit" variant="primary">
          {t("ops.invites.submit")}
        </Button>
      </form>
    </Section>
  );
}

/**
 * The one time the code is on screen. Nothing here writes it anywhere but the clipboard. Also shown
 * by a sales lead's Send invitation (`leads.tsx`, ACA-2636).
 */
export function Issued({
  invite,
  code,
  emailSent,
  onDone,
}: {
  invite: OperatorAcademyInvite;
  code: string;
  emailSent: boolean;
  onDone: () => void;
}) {
  const { t, format } = useI18n();
  const link = signUpLink(window.location.hostname);
  return (
    <Section title={t("ops.invites.issued.title")}>
      <p className="text-sm" role="status">
        {t("ops.invites.issued.for", {
          email: invite.email ?? "",
          date: format.date(invite.expiresAt),
        })}
      </p>
      {emailSent ? (
        <p className="text-sm" role="status">
          {t("ops.invites.issued.emailed", { email: invite.email ?? "" })}
        </p>
      ) : (
        <p className="text-sm font-medium text-warning" role="alert">
          {t("ops.invites.issued.notEmailed", { email: invite.email ?? "" })}
        </p>
      )}
      <p className="text-sm font-medium text-warning">{t("ops.invites.issued.once")}</p>
      <Copyable
        copyLabel={t("ops.invites.copyCode")}
        label={t("ops.invites.issued.code")}
        value={code}
      />
      {link ? (
        <Copyable
          copyLabel={t("ops.invites.copyLink")}
          label={t("ops.invites.issued.link")}
          value={link}
        />
      ) : null}
      <p className="text-xs text-muted">
        {t(link ? "ops.invites.issued.linkHint" : "ops.invites.issued.noLink")}
      </p>
      <Button variant="secondary" onPress={onDone}>
        {t("ops.invites.done")}
      </Button>
    </Section>
  );
}

function Copyable({
  label,
  value,
  copyLabel,
}: {
  label: string;
  value: string;
  copyLabel: string;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code
          className="max-w-full rounded-control border border-separator bg-background px-3 py-2 text-sm break-all select-all"
          dir="ltr"
        >
          {value}
        </code>
        <Button size="sm" variant="secondary" onPress={() => void copy()}>
          {copyLabel}
        </Button>
        <span aria-live="polite" className="text-xs text-muted">
          {state === "copied"
            ? t("ops.invites.copied")
            : state === "failed"
              ? t("ops.invites.copyFailed")
              : ""}
        </span>
      </div>
    </div>
  );
}

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function inviteColumns({
  t,
  format,
  who,
  setRevoking,
  setReleasing,
  setViewing,
}: Pick<I18n, "t" | "format"> & {
  who: (i: OperatorAcademyInvite) => string;
  setRevoking: (i: OperatorAcademyInvite) => void;
  setReleasing: (i: OperatorAcademyInvite) => void;
  setViewing: (i: OperatorAcademyInvite) => void;
}): DataGridColumn<OperatorAcademyInvite>[] {
  return [
    {
      id: "email",
      header: t("ops.invites.col.email"),
      isRowHeader: true,
      cell: (i) =>
        i.email ? (
          <span className="font-medium" dir="ltr">
            {i.email}
          </span>
        ) : (
          <span className="text-muted">{t("ops.invites.anyone")}</span>
        ),
    },
    {
      id: "note",
      header: t("ops.invites.noteLabel"),
      cell: (i) => <span dir="auto">{i.note || "—"}</span>,
    },
    {
      id: "offer",
      header: t("ops.invites.offer"),
      cell: (i) => (i.offer ? i.offer : <span className="text-muted">—</span>),
    },
    {
      id: "status",
      header: t("ops.invites.col.status"),
      cell: (i) => t(`ops.invites.status.${i.status}`),
    },
    { id: "created", header: t("ops.invites.col.created"), cell: (i) => format.date(i.createdAt) },
    { id: "expires", header: t("ops.invites.col.expires"), cell: (i) => format.date(i.expiresAt) },
    {
      id: "by",
      header: t("ops.invites.col.by"),
      cell: (i) => (
        <code className="text-xs text-muted" dir="ltr">
          {i.createdBy}
        </code>
      ),
    },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      cell: (i) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={t("ops.invites.detailsOf", { email: who(i) })}
            size="sm"
            variant="secondary"
            onPress={() => setViewing(i)}
          >
            {t("ops.drawer.details")}
          </Button>
          {canRevoke(i) ? (
            <Button
              aria-label={t("ops.invites.revokeOf", { email: who(i) })}
              size="sm"
              variant="danger-soft"
              onPress={() => setRevoking(i)}
            >
              {t("ops.invites.revoke")}
            </Button>
          ) : null}
          {canReleaseOfferPlace(i) ? (
            <Button
              aria-label={t("ops.invites.releaseOf", { email: who(i) })}
              size="sm"
              variant="secondary"
              onPress={() => setReleasing(i)}
            >
              {t("ops.invites.release")}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];
}

function InviteList() {
  const { t, format } = useI18n();
  const q = useOperatorAcademyInvites();
  const [filter, setFilter] = useState<InviteFilter>("all");
  const [search, setSearch] = useState("");
  const [revoking, setRevoking] = useState<OperatorAcademyInvite | null>(null);
  const [releasing, setReleasing] = useState<OperatorAcademyInvite | null>(null);
  const [viewing, setViewing] = useState<OperatorAcademyInvite | null>(null);
  const who = (i: OperatorAcademyInvite) => i.email ?? t("ops.invites.anyone");

  const columns = inviteColumns({ t, format, who, setRevoking, setReleasing, setViewing });

  const shown = (q.data ? visibleInvites(q.data, filter) : []).filter((i) =>
    matchesText(search, i.email, i.note),
  );
  return (
    <Section
      actions={
        <Button
          isIconOnly
          aria-label={t("ops.health.refresh")}
          isPending={q.isFetching}
          size="sm"
          variant="secondary"
          onPress={() => void q.refetch()}
        >
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      }
      title={t("ops.invites.list.title")}
    >
      <Toolbar>
        <SearchBox label={t("ops.invites.search")} value={search} onChange={setSearch} />
        <Choice
          label={t("ops.invites.col.status")}
          options={INVITE_FILTERS.map((f) => ({
            id: f,
            label:
              f === "all"
                ? t("ops.invites.filter.all")
                : f === "expiring"
                  ? t("ops.invites.filter.expiring")
                  : t(`ops.invites.status.${f}`),
          }))}
          value={filter}
          onChange={setFilter}
        />
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : shown.length === 0 ? (
        <Empty>{t(q.data.length === 0 ? "ops.invites.empty" : "ops.invites.emptyFilter")}</Empty>
      ) : (
        <OpsGrid<OperatorAcademyInvite>
          aria-label={t("ops.invites.list.title")}
          columns={columns}
          contentClassName="min-w-[900px]"
          data={shown}
          getRowId={(i) => i.id}
        />
      )}
      <DetailDrawer
        eyebrow={viewing ? t(`ops.invites.status.${viewing.status}`) : undefined}
        footer={
          viewing && canRevoke(viewing) ? (
            <Button
              size="sm"
              variant="danger-soft"
              onPress={() => {
                setRevoking(viewing);
                setViewing(null);
              }}
            >
              {t("ops.invites.revoke")}
            </Button>
          ) : viewing && canReleaseOfferPlace(viewing) ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setReleasing(viewing);
                setViewing(null);
              }}
            >
              {t("ops.invites.release")}
            </Button>
          ) : null
        }
        isOpen={!!viewing}
        title={viewing ? who(viewing) : ""}
        onClose={() => setViewing(null)}
      >
        {viewing ? (
          <>
            <Facts
              single
              items={[
                {
                  label: t("ops.invites.col.status"),
                  value: t(`ops.invites.status.${viewing.status}`),
                },
                { label: t("ops.invites.col.created"), value: format.dateTime(viewing.createdAt) },
                { label: t("ops.invites.col.expires"), value: format.dateTime(viewing.expiresAt) },
                {
                  label: t("ops.invites.col.by"),
                  value: (
                    <code className="text-xs" dir="ltr">
                      {viewing.createdBy}
                    </code>
                  ),
                },
              ]}
            />
            <div className="space-y-1 text-sm">
              <p className="text-muted">{t("ops.invites.noteLabel")}</p>
              <p className="whitespace-pre-wrap" dir="auto">
                {viewing.note || "—"}
              </p>
            </div>
          </>
        ) : null}
      </DetailDrawer>
      {revoking ? (
        <RevokeDialog invite={revoking} who={who(revoking)} onClose={() => setRevoking(null)} />
      ) : null}
      {releasing ? (
        <ReleaseDialog invite={releasing} who={who(releasing)} onClose={() => setReleasing(null)} />
      ) : null}
    </Section>
  );
}

function RevokeDialog({
  invite,
  who,
  onClose,
}: {
  invite: OperatorAcademyInvite;
  who: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const revoke = useRevokeAcademyInvite();
  return (
    <OpsDialogFrame
      cancelLabel={t("ops.tenants.cancel")}
      canConfirm
      confirmLabel={t("ops.invites.revoke")}
      danger
      isOpen
      isPending={revoke.isPending}
      maxWidth="sm:max-w-[460px]"
      title={t("ops.invites.revokeOf", { email: who })}
      onClose={onClose}
      onConfirm={() => revoke.mutate(invite.id, { onSuccess: onClose })}
    >
      <p className="text-sm text-muted">{t("ops.invites.revokeBody")}</p>
      <ActionError error={revoke.error} />
    </OpsDialogFrame>
  );
}

/** Frees the founding place of a redeemed invite whose academy was never created. */
function ReleaseDialog({
  invite,
  who,
  onClose,
}: {
  invite: OperatorAcademyInvite;
  who: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const release = useReleaseFoundingOfferPlace();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const rule = useReasonRule();
  const valid = reasonOk(reason, rule);
  const answer = release.data;
  return (
    <AlertDialog.Backdrop isOpen onOpenChange={(open) => (open ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="warning" />
            <AlertDialog.Heading>{t("ops.invites.releaseOf", { email: who })}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {answer ? (
              <p className="text-sm" role="status">
                {t(answer.released ? "ops.invites.releaseDone" : "ops.invites.releaseNone")}
              </p>
            ) : (
              <>
                <p className="text-sm text-muted">{t("ops.invites.releaseBody")}</p>
                <TextField
                  className="w-full"
                  isInvalid={tried && !valid}
                  isRequired
                  name="reason"
                  value={reason}
                  onChange={setReason}
                >
                  <Label>{t("ops.invites.releaseReason")}</Label>
                  <TextArea className="w-full" maxLength={rule.max} rows={3} />
                  <Description>
                    {t("ops.invites.releaseReasonHint", { min: rule.min, max: rule.max })}
                  </Description>
                  <FieldError>
                    {t("ops.invites.releaseReasonRequired", { min: rule.min, max: rule.max })}
                  </FieldError>
                </TextField>
                <ActionError error={release.error} />
              </>
            )}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {answer ? (
              <Button slot="close" variant="primary">
                {t("ops.invites.releaseClose")}
              </Button>
            ) : (
              <>
                <Button slot="close" variant="secondary">
                  {t("ops.tenants.cancel")}
                </Button>
                <Button
                  isPending={release.isPending}
                  variant="primary"
                  onPress={() => {
                    setTried(true);
                    if (valid) release.mutate({ id: invite.id, reason: reason.trim() });
                  }}
                >
                  {t("ops.invites.release")}
                </Button>
              </>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
