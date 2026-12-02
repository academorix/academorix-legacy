import { lazy, Suspense, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { MyNotificationsPanel } from "@/components/dashboard/my-notifications-view";
import { RowsSkeleton } from "@/components/dashboard/ui";
import { useT, useTn } from "@/components/i18n/i18n";

import { PreferencesView } from "../preferences-view";
import { PrivacyChoicesView } from "../privacy-choices";

import { SettingsBannerSlot } from "./banner-slot";
import type { YouPageId } from "./model";

// Loaded when first opened: the avatar builder, the passkey cards and the QR code are not part of the
// console's first load (as in the account drawer these pages replace).
const ProfilePanel = lazy(() =>
  import("@/components/dashboard/my-profile-view").then((m) => ({ default: m.MyProfilePanel })),
);
const SecurityPanel = lazy(() =>
  import("@/routes/me-security").then((m) => ({ default: m.MySecurityPanel })),
);
const AppsPanel = lazy(() =>
  import("@/components/dashboard/apps/apps-page").then((m) => ({ default: m.AppsPanel })),
);
// Connected apps: the chats linked to the Academorix Assistant here, with Remove (ACA-2718).
const ConnectedChats = lazy(() =>
  import("@/components/dashboard/apps/connected-chats").then((m) => ({
    default: m.ConnectedChats,
  })),
);

/**
 * "Your settings": the person's own pages, the same in every academy, open to every console role. They
 * are today's panels, unchanged (profile, sign-in and security, preferences, my notifications, get the
 * apps, privacy choices); each already saves as the person goes. Nothing here is academy data.
 */
export function YouBody({ page }: { page: YouPageId }) {
  const t = useT();
  const tn = useTn();
  const navigate = useNavigate();
  const title = t.dynamic(`settingsWindow.page.you.${page}`, page);
  const hint: Record<YouPageId, ReactNode> = {
    profile: t("console.myProfile.yourOwnDetailsInThis"),
    security: t("auth.security.subtitle"),
    appearance: t("console.prefs.description"),
    notifications: t("console.me.notifications.description"),
    apps: t("console.appsPage.lead"),
    privacy: tn("consent.title"),
  };
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6">
      <SettingsBannerSlot page={page} />
      <header>
        <h1 className="type-h2">{title}</h1>
        <p className="type-small mt-1 max-w-prose text-muted">{hint[page]}</p>
      </header>
      <Suspense fallback={<RowsSkeleton label={title} rows={6} />}>
        {page === "profile" ? <ProfilePanel /> : null}
        {page === "security" ? <SecurityPanel /> : null}
        {page === "appearance" ? (
          <PreferencesView onOpenDefaults={(to) => void navigate(to)} />
        ) : null}
        {page === "notifications" ? (
          <MyNotificationsPanel onOpenDefaults={(to) => void navigate(to)} />
        ) : null}
        {page === "apps" ? <ConnectedChats /> : null}
        {page === "apps" ? <AppsPanel /> : null}
        {page === "privacy" ? <PrivacyChoicesView /> : null}
      </Suspense>
    </div>
  );
}
