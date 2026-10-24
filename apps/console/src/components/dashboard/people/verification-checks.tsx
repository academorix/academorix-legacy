import { isApiError, type VerificationStatus } from "@academorix/api";
import {
  useAdminStaff,
  useAppealVerificationCheck,
  useBusinessVerification,
  useMe,
  useMyVerificationChecks,
  useOpenBusinessVerification,
  useStartVerificationCheck,
} from "@academorix/api/react";
import { CircleCheck, CircleExclamation, CircleInfo, ShieldCheck } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsRow, SettingsRows } from "../settings/kit";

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
  if (s === "not_started") return <StatusChip icon={CircleInfo} label={label} tone="default" />;
  return <StatusChip icon={CircleInfo} label={label} tone="warning" />;
}

/** Consent + provider session, then leave for the provider's page (it sends the person back). */
function useLaunch(kind: keyof typeof NOTICE) {
  const { locale } = useI18n();
  const start = useStartVerificationCheck();
  return {
    isPending: start.isPending,
    run: async (caseId: string, back: string) => {
      try {
        const r = await start.mutateAsync({
          caseId,
          noticeVersion: NOTICE[kind],
          locale,
          returnUrl: `${window.location.origin}${back}`,
        });
        window.location.assign(r.launchUrl);
      } catch (e) {
        notify.apiError(e);
      }
    },
  };
}

export function BusinessVerificationRows() {
  const { t } = useI18n();
  const me = useMe().data?.user.id;
  const q = useBusinessVerification();
  // Display only: names for party rows from the staff directory; unknown users keep the role.
  const staff = useAdminStaff().data;
  const nameOf = (userId: string) =>
    staff?.find((r) => r.staff.userId === userId)?.staff.displayName;
  const open = useOpenBusinessVerification();
  const business = useLaunch("business");
  const person = useLaunch("person");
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
            : t("console.verification.business.notice")
        }
        label={t("console.verification.business.title")}
        trailing={
          <span className="flex flex-wrap items-center justify-end gap-2">
            {c ? statusChip(t, c.status) : statusChip(t, "not_started")}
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
        .filter((p) => p.required)
        .map((p) => {
          const mine = p.userId === me;
          const role = t.dynamic(`console.verification.role.${p.role}`, p.role);
          const name = nameOf(p.userId);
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
      <SettingsRow
        description={t("console.verification.business.noRoleBody")}
        label={t("console.verification.business.noRoleTitle")}
      />
    </SettingsRows>
  );
}

export function MyVerificationChecks() {
  const { t } = useI18n();
  const q = useMyVerificationChecks();
  const launch = useLaunch("person");
  const appeal = useAppealVerificationCheck();
  const askReview = (caseId: string) =>
    appeal
      .mutateAsync({ caseId })
      .then(() => notify.success(t("console.verification.appealed")))
      .catch((e: unknown) => notify.apiError(e));
  // No active academy (or the service is off): nothing to ask of this person here.
  if (q.isError || (q.data && q.data.items.length === 0)) return null;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-secondary">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">{t("console.verification.mine.title")}</h2>
          <p className="type-small text-muted">{t("console.verification.mine.notice")}</p>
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
                {STARTABLE.includes(c.status) && c.attemptsLeft > 0 ? (
                  <Button
                    isPending={launch.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() => void launch.run(c.id, "/me/security")}
                  >
                    {c.consented
                      ? t("console.verification.continue")
                      : t("console.verification.verifyMe")}
                  </Button>
                ) : c.status === "rejected" ? (
                  <Button
                    isPending={appeal.isPending}
                    size="sm"
                    variant="secondary"
                    onPress={() => void askReview(c.id)}
                  >
                    {t("console.verification.appeal")}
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
