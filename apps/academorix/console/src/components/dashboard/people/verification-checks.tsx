import {
  BUSINESS_PARTY_ROLES,
  isApiError,
  type BusinessPartyRole,
  type BusinessVerificationParty,
  type VerificationCaseSummary,
  type VerificationStatus,
} from "@academorix/api";
import {
  useAddBusinessVerificationParty,
  useAdminStaff,
  useAppealVerificationCase,
  useLinkBusinessVerificationParty,
  useBusinessVerification,
  useMe,
  useMyVerificationChecks,
  useOpenBusinessVerification,
  useStartVerificationCheck,
} from "@academorix/api/react";
import { CircleCheck, CircleExclamation, CircleInfo, ShieldCheck } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n, useTn } from "@/components/i18n/i18n";

import { EntityCombobox, EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "../settings/kit";
import { isProviderUnavailable } from "../settings/pay-model";
import { flowReturnUrl } from "@/functions/return-origin.function";

/*
 * Identity checks, the person's side (row 17.6):
 *
 *   BusinessVerificationRows   Settings → Payments: the academy's business check (KYB). With the
 *                              `pay.requireBusinessVerification` flag on, the server refuses the
 *                              first Stripe onboarding until it is verified. Owner / admin only.
 *   MyVerificationChecks       /me/security: the checks asked of me (staff onboarding, guardian
 *                              step-up) and my part in the business check — consent + start;
 *                              a resubmission request reopens "start"; a rejection offers one
 *                              appeal (the server enforces once + the window).
 *
 * "Start" records consent to the notice shown (its version goes with it), then opens the
 * provider's hosted page. A verified result never grants a role; the server decides everything.
 */

/** Bump with the notice wording (en / ar / ru) so the consent record names what was shown. */
const NOTICE = { person: "kyc-notice-2026-10", business: "kyb-notice-2026-10" } as const;

const STARTABLE: readonly VerificationStatus[] = [
  "not_started",
  "session_created",
  "provider_error",
];

function statusChip(t: ReturnType<typeof useI18n>["t"], s: VerificationStatus) {
  const label = t.dynamic(`console.verification.status.${s}`, s);
  if (s === "verified") return <StatusChip icon={CircleCheck} label={label} tone="success" />;
  if (s === "rejected" || s === "expired" || s === "cancelled" || s === "provider_error")
    return <StatusChip icon={CircleExclamation} label={label} tone="danger" />;
  // Not started is a step still to take: a warning with an icon, never a grey chip (S7).
  if (s === "not_started")
    return <StatusChip icon={CircleExclamation} label={label} tone="warning" />;
  return <StatusChip icon={CircleInfo} label={label} tone="warning" />;
}

/** Consent + provider session, then leave for the provider's page (it sends the person back). */
function useLaunch(kind: keyof typeof NOTICE) {
  const { locale, t } = useI18n();
  const start = useStartVerificationCheck();
  return {
    isPending: start.isPending,
    run: async (caseId: string, back: string) => {
      try {
        // The server takes https return URLs only; plain-http dev origins use the provider's page.
        const returnUrl = flowReturnUrl(back);
        const r = await start.mutateAsync({
          caseId,
          noticeVersion: NOTICE[kind],
          locale,
          returnUrl: returnUrl.startsWith("https://") ? returnUrl : undefined,
        });
        window.location.assign(r.launchUrl);
      } catch (e) {
        // The server said `unavailable`: the verification service did not answer. The browser did
        // reach the server, so it is not the person's connection (S8). Any `failed_precondition`
        // sentence from the server is shown as it is, by `notify.apiError`.
        if (isProviderUnavailable(e)) notify.danger(t("console.verification.unavailable"));
        else notify.apiError(e);
      }
    },
  };
}

/** A rejected case: ask a reviewer to look again (once, within 30 days — the server decides). */
function AppealButton({ c }: { c: VerificationCaseSummary }) {
  const { t } = useI18n();
  const appeal = useAppealVerificationCase();
  if (c.status !== "rejected") return null;
  return (
    <Button
      isPending={appeal.isPending}
      size="sm"
      variant="ghost"
      onPress={() =>
        void appeal
          .mutateAsync({ caseId: c.id })
          .then(() => notify.success(t("console.verification.appealed")))
          .catch((e: unknown) => notify.apiError(e))
      }
    >
      {t("console.verification.appeal")}
    </Button>
  );
}

/** Start / continue label: a reviewer asked for a new attempt when a startable case has a reason. */
function startLabel(t: ReturnType<typeof useI18n>["t"], c: VerificationCaseSummary) {
  if (c.reason && c.status === "not_started") return t("console.verification.tryAgain");
  return c.consented ? t("console.verification.continue") : t("console.verification.verifyMe");
}

/** Owner / admin links an academy member to the open business check in a role. */
function AddPartyRow({ staffNames }: { staffNames: Map<string, string> }) {
  const { t } = useI18n();
  const add = useAddBusinessVerificationParty();
  const [userId, setUserId] = useState<string | null>(null);
  const [role, setRole] = useState<BusinessPartyRole | null>(null);
  const people = useMemo(() => [...staffNames].map(([id, label]) => ({ id, label })), [staffNames]);
  const roles = BUSINESS_PARTY_ROLES.map((r) => ({
    id: r,
    label: t.dynamic(`console.verification.role.${r}`, r),
  }));
  const submit = () => {
    if (!userId || !role) return;
    void add
      .mutateAsync({ subjectUserId: userId, role })
      .then(() => {
        notify.success(
          t("console.verification.business.added", { name: staffNames.get(userId) ?? "" }),
        );
        setUserId(null);
        setRole(null);
      })
      .catch((e: unknown) => notify.apiError(e));
  };
  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <div>
        <p className="font-medium">{t("console.verification.business.addTitle")}</p>
        <p className="type-small text-muted">
          {t("console.verification.business.addBody")}{" "}
          <Link
            className="text-accent underline"
            state={{ returnTo: "/settings/payments" }}
            to="/settings/users/invite"
          >
            {t("console.verification.business.invite")}
          </Link>{" "}
          <span className="text-muted">{t("console.verification.business.inviteWhy")}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <EntityCombobox
          className="min-w-56 flex-1"
          label={t("console.verification.business.person")}
          options={people}
          value={userId}
          onChange={setUserId}
        />
        <EnumCombobox
          className="w-56"
          label={t("console.verification.business.role")}
          options={roles}
          value={role}
          onChange={(v) => setRole(v as BusinessPartyRole | null)}
        />
        <Button
          isDisabled={!userId || !role}
          isPending={add.isPending}
          size="sm"
          variant="secondary"
          onPress={submit}
        >
          {t("console.verification.business.add")}
        </Button>
      </div>
    </div>
  );
}

/**
 * A person the provider's registry / document result named that no academy member matched: the
 * owner / admin links them to a member (invite them first when they are outside the academy).
 * Shows the role and where it came from only; the provider's result names no one here.
 */
function UnmatchedPartyRow({
  party,
  staffNames,
}: {
  party: BusinessVerificationParty;
  staffNames: Map<string, string>;
}) {
  const { t } = useI18n();
  const link = useLinkBusinessVerificationParty();
  const [userId, setUserId] = useState<string | null>(null);
  const people = useMemo(() => [...staffNames].map(([id, label]) => ({ id, label })), [staffNames]);
  const role = t.dynamic(`console.verification.role.${party.role}`, party.role);
  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <div>
        <p className="font-medium">{t("console.verification.business.unmatchedTitle", { role })}</p>
        <p className="type-small text-muted">
          {t("console.verification.business.unmatchedBody", {
            source: t.dynamic(`console.verification.source.${party.source}`, party.source),
          })}{" "}
          <Link className="text-accent underline" to="/settings/users/invite">
            {t("console.verification.business.invite")}
          </Link>
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <EntityCombobox
          className="min-w-56 flex-1"
          label={t("console.verification.business.person")}
          options={people}
          value={userId}
          onChange={setUserId}
        />
        <Button
          isDisabled={!userId}
          isPending={link.isPending}
          size="sm"
          variant="secondary"
          onPress={() => {
            if (!userId) return;
            void link
              .mutateAsync({ partyId: party.id, subjectUserId: userId })
              .then(() => {
                notify.success(
                  t("console.verification.business.added", { name: staffNames.get(userId) ?? "" }),
                );
                setUserId(null);
              })
              .catch((e: unknown) => notify.apiError(e));
          }}
        >
          {t("console.verification.business.link")}
        </Button>
      </div>
    </div>
  );
}

export function BusinessVerificationRows() {
  const { t } = useI18n();
  const tn = useTn();
  const me = useMe().data?.user.id;
  const q = useBusinessVerification();
  const open = useOpenBusinessVerification();
  const business = useLaunch("business");
  const person = useLaunch("person");
  const staff = useAdminStaff();
  const staffNames = useMemo(
    () =>
      new Map<string, string>((staff.data ?? []).map((r) => [r.staff.userId, r.staff.displayName])),
    [staff.data],
  );
  const back = "/settings/payments";

  if (q.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.verification.business.loading")} rows={2} />
      </div>
    );
  if (q.isError)
    return isApiError(q.error, "permission_denied") ? (
      <p className="type-small px-4 py-4 text-muted sm:px-5">
        {t("console.verification.business.ownerOnly")}
      </p>
    ) : (
      <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
    );

  const c = q.data.businessCase;
  const closed =
    !c || c.status === "rejected" || c.status === "expired" || c.status === "cancelled";

  const begin = async () => {
    try {
      const r = await open.mutateAsync({});
      if (r.businessCase) await business.run(r.businessCase.id, back);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <SettingsRows>
      <SettingsRow
        description={
          c?.status === "verified"
            ? t("console.verification.business.verifiedBody")
            : tn("console.verification.business.notice")
        }
        label={t("console.verification.business.title")}
        trailing={
          <span className="flex flex-wrap items-center justify-end gap-2">
            {c ? statusChip(t, c.status) : statusChip(t, "not_started")}
            {c ? <AppealButton c={c} /> : null}
            {closed ? (
              <Button
                isPending={open.isPending || business.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void begin()}
              >
                {t("console.verification.business.start")}
              </Button>
            ) : STARTABLE.includes(c.status) && c.attemptsLeft > 0 ? (
              <Button
                isPending={business.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void business.run(c.id, back)}
              >
                {t("console.verification.business.continue")}
              </Button>
            ) : null}
          </span>
        }
      />
      {q.data.parties
        .filter((p) => p.required && p.userId !== null)
        .map((p) => {
          const mine = p.userId === me;
          const name = staffNames.get(p.userId!);
          const role = t.dynamic(`console.verification.role.${p.role}`, p.role);
          const canStart =
            mine && p.caseId !== null && STARTABLE.includes(p.status ?? "not_started");
          return (
            <SettingsRow
              key={p.id}
              description={
                mine
                  ? t("console.verification.business.partyYou")
                  : t("console.verification.business.partyOther")
              }
              label={name ? t("console.verification.business.partyName", { name, role }) : role}
              trailing={
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {statusChip(t, p.status ?? "not_started")}
                  {canStart ? (
                    <Button
                      isPending={person.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() => void person.run(p.caseId!, back)}
                    >
                      {t("console.verification.verifyMe")}
                    </Button>
                  ) : null}
                </span>
              }
            />
          );
        })}
      {c && !closed && c.status !== "verified"
        ? q.data.parties
            .filter((p) => p.userId === null)
            .map((p) => <UnmatchedPartyRow key={p.id} party={p} staffNames={staffNames} />)
        : null}
      {c && !closed && c.status !== "verified"
        ? q.data.missingRoles
            .filter((r) => !q.data.parties.some((p) => p.userId === null && p.role === r))
            .map((r) => (
              <SettingsRow
                key={r}
                description={t("console.verification.business.missingBody")}
                label={t("console.verification.business.missingTitle", {
                  role: t.dynamic(`console.verification.role.${r}`, r),
                })}
              />
            ))
        : null}
      {c && !closed && c.status !== "verified" ? <AddPartyRow staffNames={staffNames} /> : null}
      <SettingsRow
        description={t("console.verification.business.noRoleBody")}
        label={t("console.verification.business.noRoleTitle")}
      />
    </SettingsRows>
  );
}

export function MyVerificationChecks() {
  const { t } = useI18n();
  const tn = useTn();
  const q = useMyVerificationChecks();
  const launch = useLaunch("person");
  // No active academy (or the service is off): nothing to ask of this person here.
  if (q.isError || (q.data && q.data.items.length === 0)) return null;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">{t("console.verification.mine.title")}</h2>
          <p className="type-small text-muted">{tn("console.verification.mine.notice")}</p>
        </div>
      </div>
      {q.isPending ? (
        <RowsSkeleton label={t("console.verification.mine.loading")} rows={1} />
      ) : (
        <ul className="divide-y divide-separator">
          {q.data.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="type-small font-medium">
                {t.dynamic(`console.verification.purpose.${c.purpose}`, c.purpose)}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {statusChip(t, c.status)}
                <AppealButton c={c} />
                {STARTABLE.includes(c.status) && c.attemptsLeft > 0 ? (
                  <Button
                    isPending={launch.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() => void launch.run(c.id, "/me/security")}
                  >
                    {startLabel(t, c)}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
