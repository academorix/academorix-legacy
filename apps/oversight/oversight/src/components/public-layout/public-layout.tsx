import type { RegisterContext } from "@academorix/oversight-api";
import { usePortalHome, useRegisterContext } from "@academorix/oversight-api/react";
import { clsx } from "clsx";
import { Bars } from "@gravity-ui/icons";
import { Dropdown, Label, Tabs } from "@heroui/react";
import { Suspense, useEffect, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import {
  EnvironmentChip,
  EnvironmentStrip,
} from "@/components/environment-strip/environment-strip";
import { PersonAvatar, Loading, LoadError } from "@/components/kit/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { OfflineStrip, useOfflineBanner } from "@/components/offline-strip/offline-strip";
import {
  PortalSessionNotice,
  PortalSignOut,
  usePortalAccess,
} from "@/components/portal-sign-in/portal-sign-in";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { OfflineState } from "@/components/stale-line/stale-line";
import { Pressable } from "@/components/pressable/pressable";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useMode } from "@/components/brand/brand";
import { NO_TAB } from "@/functions/no-tab.function";
import { isCode } from "@/functions/record-code.function";
import { useI18n, usePublishProfile } from "@/components/i18n/i18n";
import { usePublicWords } from "@/functions/public.function";

/*
 * The layout of the two public surfaces (design canvas, boards PubRegister, PubAcademy,
 * PubPhoneAr, PortalHome and CcBrandSystem "Where the brand appears"): ONE strip (the register's
 * "child in danger" line, which always stays, with the beta notice as a chip in the header; on
 * the portal, which has no such line, the beta strip), the authority's name and initials tile
 * in its brand, the language switch and light / dark, and a
 * footer whose last line is "Powered by Academorix Oversight". No session: everything it shows
 * is the public answer of `getRegisterContext`. Built for a phone first, with 44px targets.
 */

/** A text link in the footer: muted, the foreground colour and an underline when pointed at. */
export function PublicLink({
  to,
  children,
  className,
  label,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <Pressable
      className={clsx("inline-flex min-h-11 items-center text-muted", className)}
      href={to}
      label={label}
      look="text"
    >
      {children}
    </Pressable>
  );
}

/**
 * A phone number, an address or a reference: Latin, never mirrored. A code or reference (a
 * licence number, a case, a request) is Geist Mono, as the cross-surface rules say.
 */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  const code = isCode(children);
  return (
    <span
      className={clsx(
        "whitespace-nowrap",
        code && "font-mono text-[length:max(0.92em,12px)]",
        className,
      )}
      dir="ltr"
    >
      {children}
    </span>
  );
}

/** A code or reference in running text or a cell, whatever it looks like: Geist Mono, left to right. */
export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi
      className={clsx("font-mono text-[length:max(0.92em,12px)] whitespace-nowrap", className)}
      dir="ltr"
    >
      {children}
    </bdi>
  );
}

/** "A child in danger now? Call 000." with the profile's numbers, never a literal. */
export function DangerLine({ context }: { context: RegisterContext }) {
  const { t, text } = useI18n();
  return (
    <span>
      {t("oversight.public.danger.ask")} {t("oversight.public.danger.call")}{" "}
      {context.emergencyNumbers.map((e, i) => (
        <span key={e.number}>
          {i > 0 ? " · " : ""}
          <b className="font-semibold">
            <Ltr>{e.number}</Ltr>
          </b>{" "}
          ({text(e.label)})
        </span>
      ))}
    </span>
  );
}

function Header({
  context,
  kind,
  aside,
}: {
  context: RegisterContext;
  kind: "register" | "portal";
  aside?: ReactNode;
}) {
  const { t, text } = useI18n();
  const { authority } = context;
  // The register's one strip is the safety line: the beta notice is a chip here.
  const previewChip = kind === "register" && context.environment === "beta";
  const page = t(
    kind === "register" ? "oversight.public.registerName" : "oversight.public.portalName",
  );
  return (
    <header className="border-b border-separator bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
        <Pressable
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5"
          href={kind === "register" ? "/register" : "/portal"}
          label={t("oversight.public.home", { authority: authority.shortName, page })}
        >
          <AuthorityMark authority={authority} tone="brand" />
          {/* On a phone the name may take two lines; from 640 px it is one line and ends in an ellipsis. */}
          <span className="min-w-0 leading-tight">
            <span className="block text-sm font-semibold sm:truncate sm:text-base">
              {text(authority.name)}
            </span>
            <span className="block text-xs text-muted wrap-break-word sm:text-sm">{page}</span>
          </span>
        </Pressable>
        {aside}
        {previewChip ? (
          <div className="order-last basis-full sm:order-none sm:basis-auto">
            <EnvironmentChip environment={context.environment} />
          </div>
        ) : null}
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <LanguageMenu />
          <PublicMenu />
        </div>
      </div>
    </header>
  );
}

/** The phone's menu button (board PubPhoneArP1): the footer's links, which a phone has no row for. */
function PublicMenu() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const items = [
    { id: "/register", label: t("oversight.public.footer.check") },
    { id: "/register#words", label: t("oversight.public.footer.words") },
    { id: "/portal", label: t("oversight.public.footer.portal") },
    { id: "/", label: t("oversight.public.footer.officials") },
  ];
  return (
    <span className="sm:hidden">
      <MenuButton
        label={t("oversight.public.menu")}
        renderTrigger={(open) => (
          <IconButton label={t("oversight.public.menu")} onPress={open}>
            <Bars aria-hidden className="size-4" />
          </IconButton>
        )}
        onAction={(key) => void navigate(String(key))}
      >
        {items.map((item) => (
          <Dropdown.Item key={item.id} id={item.id} textValue={item.label}>
            <Label>{item.label}</Label>
          </Dropdown.Item>
        ))}
      </MenuButton>
    </span>
  );
}

function Footer({ context }: { context: RegisterContext }) {
  const { t, text } = useI18n();
  const words = usePublicWords(context);
  const { authority, contact, profile } = context;
  return (
    <footer className="mt-10 border-t border-separator bg-surface">
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <AuthorityMark authority={authority} tone="brand" />
            <div className="min-w-0 leading-tight">
              <p className="font-semibold">{text(authority.name)}</p>
              <p className="text-sm text-muted">{t("oversight.public.registerName")}</p>
            </div>
          </div>
          <p className="max-w-prose text-sm text-muted">
            {t("oversight.public.footer.about", {
              authority: words.authority,
              from: profile.ages.from,
              to: profile.ages.to,
            })}
          </p>
        </div>
        <nav aria-label={t("oversight.public.footer.links")} className="text-sm">
          <p className="font-semibold">{t("oversight.public.footer.register")}</p>
          <ul>
            <li>
              <PublicLink to="/register">{t("oversight.public.footer.check")}</PublicLink>
            </li>
            <li>
              <PublicLink to="/register#words">{t("oversight.public.footer.words")}</PublicLink>
            </li>
          </ul>
          <p className="mt-3 font-semibold">{t("oversight.public.footer.academies")}</p>
          <ul>
            <li>
              <PublicLink to="/portal">{t("oversight.public.footer.portal")}</PublicLink>
            </li>
            <li>
              <PublicLink to="/portal/api">{t("oversight.public.footer.importApi")}</PublicLink>
            </li>
          </ul>
        </nav>
        <div className="space-y-1 text-sm">
          <p className="font-semibold">{t("oversight.public.footer.contact")}</p>
          <p>
            <Ltr>{contact.phone}</Ltr>
          </p>
          <p>
            <Ltr>{contact.email}</Ltr>
          </p>
          <p className="text-muted">{words.hours}</p>
        </div>
      </div>
      <div className="border-t border-separator">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs text-muted sm:px-6">
          <p>
            {t("oversight.public.footer.rights", {
              year: context.updatedAt.slice(0, 4),
              name: text(authority.name),
            })}{" "}
            · <Ltr>{authority.hosts.register}</Ltr>
          </p>
          <div className="flex flex-wrap items-center gap-x-5">
            <PublicLink to="/">{t("oversight.public.footer.officials")}</PublicLink>
            <PoweredBy />
          </div>
        </div>
      </div>
    </footer>
  );
}

/** The portal's own bar: its built sections, and the adult signed in, drawn as the server says. */
function PortalBar() {
  const { t, text } = useI18n();
  const { pathname } = useLocation();
  const home = usePortalHome();
  const items = [
    { to: "/portal", label: t("oversight.portal.nav.home") },
    { to: "/portal/report", label: t("oversight.portal.nav.report") },
    { to: "/portal/cases", label: t("oversight.portal.nav.cases") },
  ];
  return (
    <div className="border-b border-separator bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6">
        <Tabs
          selectedKey={items.find((item) => pathname.replace(/\/$/, "") === item.to)?.to ?? NO_TAB}
        >
          <Tabs.ListContainer className="max-w-full overflow-x-auto">
            <Tabs.List aria-label={t("oversight.portal.nav.label")}>
              {items.map((item) => (
                <Tabs.Tab key={item.to} href={item.to} id={item.to}>
                  {item.label}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        {home.data ? (
          <div className="flex min-h-11 min-w-0 items-center gap-2">
            <PersonAvatar person={home.data.owner} size="sm" />
            <p className="min-w-0 truncate text-sm">
              <span className="font-semibold">{text(home.data.owner.name)}</span>{" "}
              <span className="text-muted">
                · {t("oversight.portal.owner", { academy: text(home.data.academy.name) })}
              </span>
            </p>
            <PortalSignOut />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The portal's body: its bar and the page for a signed-in academy; the sign-in, a wait or a failure
 * (`components/portal-sign-in.tsx`) for anyone else. A build on sample data opens as the sample owner.
 */
function PortalSection({ children }: { children: ReactNode }) {
  const access = usePortalAccess();
  return access.open ? (
    <>
      <PortalBar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PortalSessionNotice />
        <Suspense fallback={<Loading rows={8} />}>{children}</Suspense>
      </main>
    </>
  ) : (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      {access.screen}
    </main>
  );
}

export function PublicLayout({ kind }: { kind: "register" | "portal" }) {
  const { t } = useI18n();
  const { preferMode } = useMode();
  const context = useRegisterContext();
  const offline = useOfflineBanner() !== null;
  const { pathname } = useLocation();

  // Public pages open light unless the person chose a mode on this browser.
  useEffect(() => preferMode("light"), [preferMode]);

  const data = context.data;
  // The register and the portal read the authority's words from their own public profile.
  usePublishProfile(data?.profile);
  const shortName = data?.authority.shortName;
  useEffect(() => {
    if (!shortName) return;
    const page = t(
      kind === "register" ? "oversight.public.registerName" : "oversight.public.portalName",
    );
    document.title = `${page} · ${shortName}`;
  }, [kind, shortName, t]);

  // A new page starts at its top; a link to a part of a page (`#words`) keeps its place.
  useEffect(() => {
    if (pathname && !window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);

  if (!data)
    return (
      <div className="flex min-h-screen flex-col">
        {offline ? <OfflineStrip /> : <EnvironmentStrip />}
        <div className="mx-auto w-full max-w-xl flex-1 px-4 py-16">
          {context.isError ? (
            <LoadError error={context.error} onRetry={() => void context.refetch()} />
          ) : context.fetchStatus === "paused" ? (
            <OfflineState onRetry={() => void context.refetch()} />
          ) : (
            <Loading rows={4} />
          )}
        </div>
      </div>
    );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* The register already carries its safety strip (one strip per screen); the portal says no connection. */}
      {kind === "portal" && offline ? (
        <OfflineStrip />
      ) : kind === "portal" && data.environment === "beta" ? (
        <EnvironmentStrip environment={data.environment} />
      ) : null}
      {kind === "register" ? (
        <Notice strip kind="danger" role="note" title={<DangerLine context={data} />} />
      ) : null}
      <Header context={data} kind={kind} />
      {kind === "portal" ? (
        <PortalSection>
          <Outlet context={data} />
        </PortalSection>
      ) : (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <Suspense fallback={<Loading rows={8} />}>
            <Outlet context={data} />
          </Suspense>
        </main>
      )}
      <Footer context={data} />
    </div>
  );
}
