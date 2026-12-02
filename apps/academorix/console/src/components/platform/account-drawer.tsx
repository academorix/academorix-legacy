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
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { useLocation, useNavigate } from "react-router";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { MyNotificationsPanel } from "@/components/dashboard/my-notifications-view";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { RowsSkeleton } from "@/components/dashboard/ui";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { APP_VERSION } from "@/functions/config.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { promptInstall, useCanInstall } from "@/functions/install-prompt.function";
import { useT, useTn } from "@/components/i18n/i18n";
import {
  currentWebPushToken,
  subscribeWebPush,
  webPushAvailable,
} from "@/functions/web-push.function";

import { OPEN_HELP_EVENT, OPEN_SHORTCUTS_EVENT } from "./events";
import { notify } from "./notify";
import { PreferencesView } from "./preferences-view";
import { PrivacyChoicesView } from "./privacy-choices";

/*
 * The account drawer (UX backlog B1-B6; reverses the old account popover). A root list opens
 * sub-views inside the same drawer, each with a back control:
 *
 *   identity block, then My profile, Sign-in and security, Preferences, My notifications,
 *   Privacy choices and Get the apps (views here, each back to this list), Switch academy,
 *   Help, Keyboard shortcuts, Sign out (danger colour).
 *
 * Everything about the person's own account opens here, never as a page that leaves what they
 * were doing; /me, /me/security and /apps stay as deep links (emails, onboarding) and show the
 * same panels. The wide views (profile, security, apps) widen the drawer. A link inside a view
 * that goes to a page closes the drawer.
 *
 * Light/dark and language live in the Preferences view only. Phones get the same content as a
 * bottom sheet (OverlaySheet decides the placement); the shortcuts row is hidden there.
 */

export type AccountView =
  | "root"
  | "profile"
  | "security"
  | "preferences"
  | "notifications"
  | "privacy"
  | "apps";

type SubView = Exclude<AccountView, "root">;
const SUB_VIEWS: readonly string[] = [
  "profile",
  "security",
  "preferences",
  "notifications",
  "privacy",
  "apps",
] satisfies SubView[];
/** The views that hold cards or a builder need the record-detail width. */
const WIDE: ReadonlySet<AccountView> = new Set(["profile", "security", "apps"]);

// Loaded when first opened: the avatar builder, the passkey cards and the QR code are not part
// of the console's first load.
const ProfilePanel = lazy(() =>
  import("@/components/dashboard/my-profile-view").then((m) => ({ default: m.MyProfilePanel })),
);
const SecurityPanel = lazy(() =>
  import("@/routes/me-security").then((m) => ({ default: m.MySecurityPanel })),
);
const AppsPanel = lazy(() =>
  import("@/components/dashboard/apps/apps-page").then((m) => ({ default: m.AppsPanel })),
);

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
  const tn = useTn();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // A link inside a view went to a page: the drawer gives way to it.
  const openedAt = useRef(pathname);
  useEffect(() => {
    if (!isOpen) openedAt.current = pathname;
    else if (openedAt.current !== pathname) onOpenChange(false);
  }, [isOpen, pathname, onOpenChange]);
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
    if (SUB_VIEWS.includes(id)) onViewChange(id as SubView);
    else if (id === "operator") leave(() => void navigate("/operator"));
    else if (id === "switch") leave(onSwitchAcademy);
    else if (id === "help") leave(() => window.dispatchEvent(new Event(OPEN_HELP_EVENT)));
    else if (id === "shortcuts") leave(() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT)));
    else if (id === "install") leave(() => void promptInstall());
    else if (id === "push") void turnOnPush();
    else if (id === "sign-out")
      leave(() => void signOut().then(() => navigate("/sign-in", { replace: true })));
  };

  const entries: Entry[] = [
    { id: "profile", label: t("console.shell.myProfile"), icon: Person, kind: "view" },
    { id: "security", label: t("auth.security.title"), icon: Lock, kind: "view" },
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
    { id: "apps", label: t("console.apps.menu"), icon: Smartphone, kind: "view" },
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

  const subTitle: Record<SubView, string> = {
    profile: t("console.shell.myProfile"),
    security: t("auth.security.title"),
    apps: t("console.apps.title"),
    preferences: t("console.prefs.title"),
    notifications: t("console.me.notifications.title"),
    privacy: t("console.shell.privacyChoices"),
  };
  const subHint: Record<SubView, ReactNode> = {
    profile: t("console.myProfile.yourOwnDetailsInThis"),
    security: t("auth.security.subtitle"),
    apps: t("console.appsPage.lead"),
    preferences: t("console.prefs.description"),
    notifications: t("console.me.notifications.description"),
    privacy: tn("consent.title"),
  };

  return (
    <OverlaySheet
      ariaLabel={t("console.shell.account")}
      isOpen={isOpen}
      size={WIDE.has(view) ? "lg" : "md"}
      onOpenChange={onOpenChange}
    >
      {view === "root" ? (
        <ResourceDrawer hideCancel subtitle={me.user.email} title={name}>
          <div className="flex flex-col gap-3" data-testid="account-root">
            <div className="flex items-center gap-3" data-testid="account-identity">
              <StaffAvatar
                className="size-12"
                name={name}
                role={avatarRoleFor(me.consoleRole ?? "viewer")}
                seed={me.user.id}
                avatar={me.user.avatar}
                userId={me.user.id}
              />
              <div className="min-w-0">
                <p className="type-body-lg truncate font-semibold">{name}</p>
                <p className="type-small truncate text-muted">{me.user.email}</p>
                {role ? <p className="type-small text-muted">{role}</p> : null}
              </div>
            </div>
            {academy ? (
              <div
                className="flex items-center gap-3 rounded-surface bg-accent-soft px-3 py-3 text-accent-soft-foreground"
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
          <Suspense fallback={<RowsSkeleton label={subTitle[view]} rows={6} />}>
            {view === "profile" ? <ProfilePanel /> : null}
            {view === "security" ? <SecurityPanel /> : null}
            {view === "apps" ? <AppsPanel /> : null}
          </Suspense>
        </ResourceDrawer>
      )}
    </OverlaySheet>
  );
}
