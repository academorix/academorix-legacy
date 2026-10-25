import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { OPEN_PREFERENCES_EVENT } from "@/components/platform";
import { useConsent } from "@academorix/analytics/react";
import { Button } from "@heroui/react";
import { useDataExportStatus, useMyTeams, useRequestDataExport } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { Link } from "react-router";

import { useCanOpen, useIsTeamScoped } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT, word } from "@/lib/i18n";

import { formatDateTime } from "./format";
import { PageShell } from "./layout";
import { RoleAvatar } from "./role-avatar";
import { Panel, RowsSkeleton } from "./ui";

/*
 * "My profile" (/me) — the signed-in person's own details, open to every console role.
 * Coaches have no Settings; this is their one personal page. Language, digits and theme
 * live in the account menu (top right).
 */

function MyTeams() {
  const t = useT();
  const teams = useMyTeams();
  if (teams.isPending)
    return <RowsSkeleton label={t("console.common.loading.yourTeams")} rows={3} />;
  if (teams.isError || !teams.data?.length)
    return (
      <EmptyState
        title={t("mobile.coach.roster.emptyTitle")}
        why={t("console.myProfile.anAdminAssignsCoachesTo")}
      />
    );
  return (
    <ul className="divide-y divide-separator">
      {teams.data.map((tm) => (
        <li key={tm.team.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block truncate font-medium">{tm.team.name}</span>
            <span className="type-small block text-muted">
              {t("console.myProfile.teamLine", {
                branch: tm.branchName,
                role:
                  tm.role === "head_coach"
                    ? t("console.labels.staffTitle.head_coach")
                    : t("console.labels.staffTitle.assistant_coach"),
                athletes: t("console.myProfile.athletesCount", { count: tm.athleteCount }),
              })}
            </span>
          </span>
          <Link
            className="type-small shrink-0 font-semibold underline-offset-4 hover:underline"
            to="/teams"
          >
            {t("console.athletes.rosters.roster")}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/*
 * "Email me a copy of my data" (F-13): the same self-service export as the mobile app's Privacy
 * and data row. The server builds the file, emails a signed link and decides how often one may ask.
 */
function DataExportRow() {
  const t = useT();
  const status = useDataExportStatus();
  const request = useRequestDataExport();
  const s = status.data;
  const hint =
    s?.last?.status === "sent" && s.last.expiresAt
      ? t("mobile.dataExport.sent", { date: formatDateTime(s.last.expiresAt) })
      : s?.last?.status === "queued"
        ? t("mobile.dataExport.queued")
        : s?.nextAllowedAt
          ? t("mobile.dataExport.again", { date: formatDateTime(s.nextAllowedAt) })
          : t("mobile.dataExport.hint");
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block font-medium">{t("mobile.dataExport.title")}</span>
        <span className="type-small block text-muted">{hint}</span>
      </span>
      <Button
        data-testid="me-data-export"
        isDisabled={!!s?.nextAllowedAt || s?.last?.status === "queued"}
        isPending={request.isPending}
        size="sm"
        variant="ghost"
        onPress={() =>
          void request.mutateAsync({}).then(
            () => notify.success(t("mobile.dataExport.requested")),
            (e: unknown) => notify.apiError(e),
          )
        }
      >
        {t("console.me.hub.export")}
      </Button>
    </li>
  );
}

/** Me (#52 A): the person's own settings, the same in every academy. */
function MySettings() {
  const t = useT();
  const canOpen = useCanOpen();
  const { openSettings: openPrivacyChoices } = useConsent();
  const link = "type-small shrink-0 font-semibold underline-offset-4 hover:underline";
  return (
    <Panel description={t("console.me.hub.description")} title={t("console.me.hub.title")}>
      <ul className="divide-y divide-separator">
        <li className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="font-medium">{t("console.me.notifications.title")}</span>
          <Link className={link} to="/me/notifications">
            {t("console.me.hub.open")}
          </Link>
        </li>
        <li className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="font-medium">{t("console.prefs.title")}</span>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT))}
          >
            {t("console.me.hub.open")}
          </Button>
        </li>
        <li className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="font-medium">{t("console.shell.privacyChoices")}</span>
          <Button size="sm" variant="ghost" onPress={() => openPrivacyChoices()}>
            {t("console.me.hub.open")}
          </Button>
        </li>
        <DataExportRow />
        {canOpen("/settings/calendar") ? (
          <li className="flex min-h-11 items-center justify-between gap-3 py-2">
            <span className="font-medium">{t("console.me.hub.calendars")}</span>
            <Link className={link} to="/settings/calendar">
              {t("console.me.hub.open")}
            </Link>
          </li>
        ) : null}
      </ul>
    </Panel>
  );
}

export function MyProfileView() {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const coach = useIsTeamScoped();
  if (!me) return null;
  const role = me.consoleRole ? fromDomainRole(me.consoleRole) : null;
  return (
    <PageShell
      description={t("console.myProfile.yourOwnDetailsInThis")}
      title={t("console.shell.myProfile")}
      variant="document"
    >
      <div className="space-y-6">
        <Panel title={t("mobile.cases.detail.you")}>
          <div className="flex items-center gap-4">
            <RoleAvatar
              className="size-14"
              name={fullName(me.user)}
              role={avatarRoleFor(me.consoleRole ?? "viewer")}
            />
            <dl className="grid min-w-0 gap-1 text-sm">
              <dt className="sr-only">{t("console.onb.staff.name")}</dt>
              <dd className="truncate text-base font-semibold">{fullName(me.user)}</dd>
              <dt className="sr-only">{t("console.onb.channel.email")}</dt>
              <dd className="truncate text-muted">{me.user.email}</dd>
              <dt className="sr-only">{t("console.onb.staff.role")}</dt>
              <dd className="text-muted">
                {role ? word(ACADEMORIX_ROLES[role].label) : "Staff"}
                {role ? ` — ${ACADEMORIX_ROLES[role].description}` : ""}
              </dd>
            </dl>
          </div>
        </Panel>
        {coach || me.personas.includes("coach") ? (
          <Panel
            description={t("console.myProfile.whatYouSeeInThe")}
            title={t("console.myProfile.myTeams")}
          >
            <MyTeams />
          </Panel>
        ) : null}
        <Panel
          action={
            <Link
              className="type-small shrink-0 font-semibold underline-offset-4 hover:underline"
              to="/me/security"
            >
              {t("auth.security.link")}
            </Link>
          }
          description={t("auth.security.subtitle")}
          title={t("auth.security.title")}
        >
          <p className="type-small text-muted">{t("auth.security.passkeysBody")}</p>
        </Panel>
        <MySettings />
        <p className="type-small text-muted">{t("console.me.hub.nameHint")}</p>
      </div>
    </PageShell>
  );
}
