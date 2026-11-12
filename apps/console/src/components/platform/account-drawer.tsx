import { useRegisterPushDevice, useSupportSession, useTenantContext } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { useTenant } from "@academorix/tenancy";
import {
  ArrowDownToSquare,
  ArrowRightArrowLeft,
  ArrowRightFromSquare,
  Bell,
  ChevronRight,
  CircleQuestion,
  Keyboard,
  Lock,
  Person,
  Shield,
  ShieldKeyhole,
  Sliders,
  Smartphone,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { useNavigate } from "react-router";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { MyNotificationsPanel } from "@/components/dashboard/my-notifications-view";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { RoleAvatar } from "@/components/dashboard/role-avatar";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { APP_VERSION } from "@/lib/config";
import { useConsoleSession } from "@/lib/console-session";
import { promptInstall, useCanInstall } from "@/lib/install-prompt";
import { useT } from "@/lib/i18n";
import { currentWebPushToken, subscribeWebPush, webPushAvailable } from "@/lib/web-push";

import { OPEN_HELP_EVENT, OPEN_SHORTCUTS_EVENT } from "./events";
import { notify } from "./notify";
import { PreferencesView } from "./preferences-view";
import { PrivacyChoicesView } from "./privacy-choices";

/*
 * The account drawer (UX backlog B1-B6; reverses the old account popover). A root list opens
 * sub-views inside the same drawer, each with a back control:
 *
 *   identity block, then My profile and Sign-in and security (pages, kept as deep links),
 *   Preferences, My notifications, Privacy choices (views here), Switch academy, Help,
 *   Keyboard shortcuts, Sign out (danger colour).
 *
 * Light/dark and language live in the Preferences view only. Phones get the same content as a
 * bottom sheet (OverlaySheet decides the placement); the shortcuts row is hidden there.
 */

export type AccountView = "root" | "preferences" | "notifications" | "privacy";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** "Coach" for `coach`: the iam role label (the catalog may not name every role). */
const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

interface Entry {
  id: string;
  label: string;
  icon: Icon;
  /** "view" and "page" rows end in a chevron; actions do not. */
  kind: "view" | "page" | "action";
  danger?: boolean;
}

export function AccountDrawer({
  isOpen,
  onOpenChange,
  view,
  onViewChange,
  phone,
  onSwitchAcademy,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  view: AccountView;
  onViewChange: (view: AccountView) => void;
  phone: boolean;
  onSwitchAcademy: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const ctx = useTenantContext();
  const { tenant } = useTenant();
  // The operator console entry: only when the server's Operator Flag is set (spec 046, 3.1).
  const support = useSupportSession().data;
  const operator = support?.operator === true && !support.actingFor;
  const canInstall = useCanInstall();
  // Browser push (11.17): offered until this browser is subscribed; refused means never offered again.
  const registerPush = useRegisterPushDevice();
  const [pushOn, setPushOn] = useState(true);
  useEffect(() => {
    void currentWebPushToken()
      .then((token) => setPushOn(token !== null))
      .catch(() => undefined);
  }, []);

  if (!me) return null;
  const name = fullName(me.user);
  const academy = tenant ?? ctx.data?.tenant ?? null;
  const role = me.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
    : "";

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

  const close = () => onOpenChange(false);
  /** Leave the drawer, then do the thing (pages, dialogs and other overlays take over). */
  const leave = (action: () => void) => {
    close();
    action();
  };
  const run = (id: string) => {
    if (id === "preferences" || id === "notifications" || id === "privacy") onViewChange(id);
    else if (id === "profile") leave(() => void navigate("/me"));
    else if (id === "security") leave(() => void navigate("/me/security"));
    else if (id === "operator") leave(() => void navigate("/operator"));
    else if (id === "switch") leave(onSwitchAcademy);
    else if (id === "help") leave(() => window.dispatchEvent(new Event(OPEN_HELP_EVENT)));
    else if (id === "apps")
      leave(() =>
        window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT, { detail: { view: "apps" } })),
      );
    else if (id === "shortcuts") leave(() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT)));
    else if (id === "install") leave(() => void promptInstall());
    else if (id === "push") void turnOnPush();
    else if (id === "sign-out")
      leave(() => void signOut().then(() => navigate("/signed-out", { replace: true })));
  };

  const entries: Entry[] = [
    { id: "profile", label: t("console.shell.myProfile"), icon: Person, kind: "page" },
    { id: "security", label: t("auth.security.title"), icon: Lock, kind: "page" },
    { id: "preferences", label: t("console.prefs.title"), icon: Sliders, kind: "view" },
    {
      id: "notifications",
      label: t("console.me.notifications.title"),
      icon: Bell,
      kind: "view",
    },
    { id: "privacy", label: t("console.shell.privacyChoices"), icon: Shield, kind: "view" },
    {
      id: "switch",
      label: t("console.shell.switchAcademyItem"),
      icon: ArrowRightArrowLeft,
      kind: "action",
    },
    ...(operator
      ? ([
          { id: "operator", label: t("support.operator.title"), icon: ShieldKeyhole, kind: "page" },
        ] as Entry[])
      : []),
    { id: "help", label: t("console.shell.helpItem"), icon: CircleQuestion, kind: "action" },
    { id: "apps", label: t("console.apps.menu"), icon: Smartphone, kind: "action" },
    // Phones rarely have a keyboard.
    ...(phone
      ? []
      : ([
          {
            id: "shortcuts",
            label: t("console.shell.shortcutsItem"),
            icon: Keyboard,
            kind: "action",
          },
        ] as Entry[])),
    ...(canInstall
      ? ([
          {
            id: "install",
            label: t("console.shell.installApp"),
            icon: ArrowDownToSquare,
            kind: "action",
          },
        ] as Entry[])
      : []),
    ...(!pushOn && webPushAvailable()
      ? ([
          { id: "push", label: t("console.shell.enablePush"), icon: Bell, kind: "action" },
        ] as Entry[])
      : []),
    {
      id: "sign-out",
      label: t("console.shell.signOut"),
      // rtl-mirrored: the row renders the sign-out arrow with rtl:-scale-x-100
      icon: ArrowRightFromSquare,
      kind: "action",
      danger: true,
    },
  ];

  const subTitle: Record<Exclude<AccountView, "root">, string> = {
    preferences: t("console.prefs.title"),
    notifications: t("console.me.notifications.title"),
    privacy: t("console.shell.privacyChoices"),
  };
  const subHint: Record<Exclude<AccountView, "root">, string> = {
    preferences: t("console.prefs.description"),
    notifications: t("console.me.notifications.description"),
    privacy: t("consent.title"),
  };

  return (
    <OverlaySheet
      ariaLabel={t("console.shell.account")}
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
    >
      {view === "root" ? (
        <ResourceDrawer hideCancel subtitle={me.user.email} title={name}>
          <div className="flex flex-col gap-3" data-testid="account-root">
            <div className="flex items-center gap-3" data-testid="account-identity">
              <RoleAvatar
                className="size-12"
                name={name}
                role={avatarRoleFor(me.consoleRole ?? "viewer")}
                seed={me.user.id}
                avatar={me.user.avatar}
              />
              <div className="min-w-0">
                <p className="type-body-lg truncate font-semibold">{name}</p>
                <p className="type-small truncate text-muted">{me.user.email}</p>
                {role ? <p className="type-small text-muted">{role}</p> : null}
              </div>
            </div>
            {academy ? (
              <div
                className="flex items-center gap-3 rounded-lg bg-accent-soft px-3 py-3 text-accent-soft-foreground"
                data-testid="account-brand-banner"
              >
                <BrandLogo fallback={<WorkspaceLogo size={40} workspace={academy} />} size={40} />
                <span
                  className="bidi-name block min-w-0 flex-1 truncate type-body font-semibold"
                  dir="auto"
                >
                  {academy.name}
                </span>
              </div>
            ) : null}
            <ul aria-label={t("console.shell.account")} className="flex flex-col gap-0.5">
              {entries.map((e) => {
                const Icon = e.icon;
                return (
                  <li key={e.id}>
                    {e.id === "sign-out" ? (
                      <div className="my-1 border-t border-separator" role="presentation" />
                    ) : null}
                    <Button
                      className={`h-11 w-full justify-start gap-3 ${e.danger ? "text-danger" : ""}`}
                      data-testid={`account-row-${e.id}`}
                      variant="ghost"
                      onPress={() => run(e.id)}
                    >
                      <Icon
                        aria-hidden
                        className={`size-4 ${e.id === "sign-out" ? "rtl:-scale-x-100" : ""}`}
                      />
                      <span className="flex-1 text-start">{e.label}</span>
                      {e.kind === "action" ? null : (
                        <ChevronRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
            <p className="type-caption px-3 py-1 text-muted">
              {t("console.shell.version", { version: APP_VERSION })}
            </p>
          </div>
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          hideCancel
          subtitle={subHint[view]}
          title={subTitle[view]}
          onBack={() => onViewChange("root")}
        >
          {view === "preferences" ? (
            <PreferencesView onOpenDefaults={(to) => leave(() => void navigate(to))} />
          ) : null}
          {view === "notifications" ? (
            <MyNotificationsPanel onOpenDefaults={(to) => leave(() => void navigate(to))} />
          ) : null}
          {view === "privacy" ? <PrivacyChoicesView /> : null}
        </ResourceDrawer>
      )}
    </OverlaySheet>
  );
}
