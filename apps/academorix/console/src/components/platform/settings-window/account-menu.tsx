import { useRegisterPushDevice, useSupportSession } from "@academorix/api/react";
import { avatarRoleFor, CHANGELOG_PATH, fullName, STATUS_URL } from "@academorix/domain";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import {
  ArrowDownToSquare,
  ArrowRightFromSquare,
  Bell,
  CircleQuestion,
  Gear,
  Keyboard,
  Lock,
  Megaphone,
  Person,
  Pulse,
  ShieldKeyhole,
  Smartphone,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { useNavigate } from "react-router";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { ViewSegment } from "@/components/dashboard/layout";
import { settingsHref } from "@/components/dashboard/settings/registry";
import { useConsoleSession } from "@/components/console-session/console-session";
import { sessionLock } from "@/functions/session-lock.function";
import { useI18n } from "@/components/i18n/i18n";
import { promptInstall, useCanInstall } from "@/functions/install-prompt.function";
import { landingUrl } from "@/functions/landing.function";
import { useTheme } from "@/components/theme/theme";
import {
  currentWebPushToken,
  subscribeWebPush,
  webPushAvailable,
} from "@/functions/web-push.function";

import { OPEN_HELP_EVENT, OPEN_SHORTCUTS_EVENT } from "../events";
import { LanguageMenu } from "../language-menu";
import { notify } from "../notify";
import { useMediaQuery } from "@/components/dashboard/crud";

import { indexTarget, youHref } from "./model";
import { useSettingsAccess } from "./use-settings-access";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

const ITEM =
  "h-9 max-sm:h-11 w-full justify-start gap-2.5 px-2 type-small font-medium focus-visible:outline-2 focus-visible:outline-focus";

function Row({
  icon: Icon,
  label,
  onPress,
  danger,
  testId,
}: {
  icon: Icon;
  label: string;
  onPress: () => void;
  danger?: boolean;
  testId: string;
}) {
  return (
    <li>
      <Button
        className={`${ITEM} ${danger ? "text-danger" : ""}`}
        data-testid={testId}
        variant="ghost"
        onPress={onPress}
      >
        <Icon
          aria-hidden
          className={`size-4 shrink-0 ${danger ? "rtl:-scale-x-100" : "text-muted"}`}
        />
        <span className="flex-1 truncate text-start">{label}</span>
      </Button>
    </li>
  );
}

/**
 * The account menu (R1-06), opened from the account button at the foot of the rail. It holds what the
 * account drawer held, minus the pages that are now "Your settings": identity, Your settings, Academy
 * settings (only when the settings shell's own rule offers any section: `useSettingsAccess`), the theme
 * segment, language (`LanguageMenu`), Help, Keyboard shortcuts, What's new, System status (ACA-2938),
 * Get the apps and Sign out.
 * It is a popover rather than an action list because a segment and a language menu are controls, and a
 * menu may hold only actions. It loads on first open (the registry it reads is not part of the shell).
 */
export default function AccountMenuBody({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const access = useSettingsAccess();
  const { output, setAppearance, modeLocked } = useTheme();
  const phone = useMediaQuery("(max-width: 639px)");
  const canInstall = useCanInstall();
  // The operator console entry: only when the server's Operator Flag is set (spec 046, 3.1).
  const support = useSupportSession().data;
  const operator = support?.operator === true && !support.actingFor;
  const registerPush = useRegisterPushDevice();
  const [pushOn, setPushOn] = useState(true);
  useEffect(() => {
    void currentWebPushToken()
      .then((token) => setPushOn(token !== null))
      .catch(() => undefined);
  }, []);

  if (!me) return null;
  const name = fullName(me.user);
  const role = me.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
    : "";

  const go = (to: string) => {
    onClose();
    void navigate(to);
  };
  const leave = (action: () => void) => {
    onClose();
    action();
  };
  const academyTarget = access.first
    ? (indexTarget(access.showTenant, access.ids, access.first.id) ?? settingsHref(access.first))
    : null;

  const turnOnPush = async () => {
    try {
      const token = await subscribeWebPush();
      if (!token) {
        notify.danger(t("console.shell.pushRefused"));
        return;
      }
      await registerPush.mutateAsync({ platform: "web", token });
      setPushOn(true);
      notify.success(t("console.shell.pushOn"));
    } catch (e) {
      notify.danger(t("console.shell.pushFailed"), {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };

  const changelog = landingUrl(
    `${locale === "ar" || locale === "ru" ? `/${locale}` : ""}${CHANGELOG_PATH}`,
  );

  return (
    <div
      className="flex w-72 flex-col gap-2 p-2 max-sm:w-full max-sm:px-4"
      data-testid="account-menu"
    >
      <div className="flex items-center gap-3 px-2 py-1" data-testid="account-identity">
        <StaffAvatar
          avatar={me.user.avatar}
          className="size-10"
          name={name}
          role={avatarRoleFor(me.consoleRole ?? "viewer")}
          seed={me.user.id}
          userId={me.user.id}
        />
        <div className="min-w-0">
          <p className="truncate type-small font-semibold">{name}</p>
          <p className="truncate type-caption text-muted">{me.user.email}</p>
          {role ? <p className="truncate type-caption text-muted">{role}</p> : null}
        </div>
      </div>

      <ul aria-label={t("console.shell.account")} className="flex flex-col gap-0.5">
        <Row
          icon={Person}
          label={t("settingsWindow.switch.you")}
          testId="account-row-you"
          onPress={() => go(youHref("profile"))}
        />
        {access.academy && academyTarget ? (
          <Row
            icon={Gear}
            label={t("settingsWindow.switch.academy")}
            testId="account-row-academy"
            onPress={() => go(academyTarget)}
          />
        ) : null}
      </ul>

      <div className="flex flex-col gap-1.5 border-t border-separator px-2 pt-2">
        <span className="type-caption font-semibold text-muted">{t("theming.mode.label")}</span>
        <ViewSegment<"light" | "dark" | "system">
          ariaLabel={t("theming.mode.label")}
          className="w-full"
          fullWidth
          options={(["light", "dark", "system"] as const).map((id) => ({
            id,
            label: t(`theming.mode.${id}`),
            isDisabled: modeLocked,
          }))}
          value={output.mode}
          onChange={(mode) => setAppearance({ mode })}
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="type-caption font-semibold text-muted">
            {t("console.shell.language")}
          </span>
          <LanguageMenu variant="secondary" />
        </div>
      </div>

      <ul className="flex flex-col gap-0.5 border-t border-separator pt-2">
        {operator ? (
          <Row
            icon={ShieldKeyhole}
            label={t("support.operator.title")}
            testId="account-row-operator"
            onPress={() => go("/operator")}
          />
        ) : null}
        <Row
          icon={CircleQuestion}
          label={t("console.shell.helpItem")}
          testId="account-row-help"
          onPress={() => leave(() => window.dispatchEvent(new Event(OPEN_HELP_EVENT)))}
        />
        {/* Phones rarely have a keyboard. */}
        {phone ? null : (
          <Row
            icon={Keyboard}
            label={t("console.shell.shortcutsItem")}
            testId="account-row-shortcuts"
            onPress={() => leave(() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT)))}
          />
        )}
        <Row
          icon={Megaphone}
          label={t("whatsNew.title")}
          testId="account-row-whats-new"
          onPress={() => leave(() => void window.open(changelog, "_blank", "noopener"))}
        />
        {/* ACA-2938: the public status page (one shared address, STATUS_URL). */}
        <Row
          icon={Pulse}
          label={t("support.help.systemStatus")}
          testId="account-row-system-status"
          onPress={() => leave(() => void window.open(STATUS_URL, "_blank", "noopener"))}
        />
        <Row
          icon={Smartphone}
          label={t("console.apps.menu")}
          testId="account-row-apps"
          onPress={() => go(youHref("apps"))}
        />
        {canInstall ? (
          <Row
            icon={ArrowDownToSquare}
            label={t("console.shell.installApp")}
            testId="account-row-install"
            onPress={() => leave(() => void promptInstall())}
          />
        ) : null}
        {!pushOn && webPushAvailable() ? (
          <Row
            icon={Bell}
            label={t("console.shell.enablePush")}
            testId="account-row-push"
            onPress={() => void turnOnPush()}
          />
        ) : null}
      </ul>

      <ul className="flex flex-col gap-0.5 border-t border-separator pt-2">
        {/* ui.md "Lock screen": the session stays signed in; every tab locks (⌘L / Ctrl+L). */}
        <Row
          icon={Lock}
          label={t("lock.now")}
          testId="account-row-lock"
          onPress={() => leave(() => sessionLock.lock("manual"))}
        />
        <Row
          danger
          // rtl-mirrored: a danger row renders its icon with rtl:-scale-x-100
          icon={ArrowRightFromSquare}
          label={t("console.shell.signOut")}
          testId="account-row-sign-out"
          onPress={() =>
            leave(() => void signOut().then(() => navigate("/sign-in", { replace: true })))
          }
        />
      </ul>
    </div>
  );
}
