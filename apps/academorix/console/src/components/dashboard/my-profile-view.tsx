import { EmptyState } from "@/components/platform/empty-state";
import { OPEN_ACCOUNT_EVENT, OPEN_PREFERENCES_EVENT } from "@/components/platform";
import { Button } from "@heroui/react";
import { useMyTeams } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { Link } from "react-router";

import { useCanOpen, useIsTeamScoped } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { WebsitePresence } from "@/components/profile/website-presence";

import { AvatarPicker } from "./avatar-picker";
import { PageShell } from "./layout";
import { StaffAvatar } from "./staff-avatar";
import { OfficialPhotoPanel } from "./staff/official-photo-panel";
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

/** Open a view of the account drawer: the one place a person's own settings live. */
const openAccountView = (view: "notifications" | "privacy" | "security") =>
  window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT, { detail: { view } }));

/** Me (#52 A): the person's own settings, the same in every academy. */
function MySettings() {
  const t = useT();
  const canOpen = useCanOpen();
  const link = "type-small shrink-0 font-semibold underline-offset-4 hover:underline";
  return (
    <Panel description={t("console.me.hub.description")} title={t("console.me.hub.title")}>
      <ul className="divide-y divide-separator">
        <li className="flex min-h-11 items-center justify-between gap-3 py-2">
          <span className="font-medium">{t("console.me.notifications.title")}</span>
          <Button size="sm" variant="ghost" onPress={() => openAccountView("notifications")}>
            {t("console.me.hub.open")}
          </Button>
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
          <Button size="sm" variant="ghost" onPress={() => openAccountView("privacy")}>
            {t("console.me.hub.open")}
          </Button>
        </li>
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
  return (
    <PageShell
      description={t("console.myProfile.yourOwnDetailsInThis")}
      title={t("console.shell.myProfile")}
      variant="document"
    >
      <MyProfilePanel />
    </PageShell>
  );
}

/** The panels alone: the account drawer shows them; the page wraps them in its shell. */
export function MyProfilePanel() {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const coach = useIsTeamScoped();
  if (!me) return null;
  const role = me.consoleRole ? fromDomainRole(me.consoleRole) : null;
  const avatarRole = avatarRoleFor(me.consoleRole ?? "viewer");
  return (
    <div className="space-y-6">
      <Panel title={t("mobile.cases.detail.you")}>
        <div className="flex items-center gap-4">
          <StaffAvatar
            className="size-14"
            name={fullName(me.user)}
            role={avatarRole}
            seed={me.user.id}
            avatar={me.user.avatar}
            userId={me.user.id}
          />
          <dl className="grid min-w-0 gap-1 type-small">
            <dt className="sr-only">{t("console.onb.staff.name")}</dt>
            <dd className="truncate type-body font-semibold">{fullName(me.user)}</dd>
            <dt className="sr-only">{t("console.onb.channel.email")}</dt>
            <dd className="truncate text-muted">{me.user.email}</dd>
            <dt className="sr-only">{t("console.onb.staff.role")}</dt>
            <dd className="text-muted">
              {role ? ACADEMORIX_ROLES[role].label : "Staff"}
              {role ? ` — ${ACADEMORIX_ROLES[role].description}` : ""}
            </dd>
          </dl>
        </div>
      </Panel>
      {/* The official photo is its own slot; the character builder below never changes it. */}
      <OfficialPhotoPanel
        avatar={me.user.avatar}
        name={fullName(me.user)}
        role={avatarRole}
        seed={me.user.id}
      />
      <AvatarPicker />
      {coach || me.personas.includes("coach") ? (
        <Panel
          description={t("console.myProfile.whatYouSeeInThe")}
          title={t("console.myProfile.myTeams")}
        >
          <MyTeams />
        </Panel>
      ) : null}
      <WebsitePresence />
      <Panel
        action={
          <Button size="sm" variant="ghost" onPress={() => openAccountView("security")}>
            {t("auth.security.link")}
          </Button>
        }
        description={t("auth.security.subtitle")}
        title={t("auth.security.title")}
      >
        <p className="type-small text-muted">{t("auth.security.passkeysBody")}</p>
      </Panel>
      <MySettings />
      <p className="type-small text-muted">{t("console.me.hub.nameHint")}</p>
    </div>
  );
}
