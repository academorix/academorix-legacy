import type { RegisterContext } from "@academorix/oversight-api";
import { usePortalHome, useRegisterContext } from "@academorix/oversight-api/react";
import { clsx } from "clsx";
import { Suspense, useEffect, type ReactNode } from "react";
import { Link, Outlet, useLocation } from "react-router";

import { BetaStrip } from "@/components/beta-strip";
import { InitialsTile, Loading, LoadError } from "@/components/kit";
import { Notice } from "@/components/notice";
import { PoweredBy } from "@/components/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { useMode } from "@/lib/brand";
import { useI18n } from "@/lib/i18n";
import { usePublicWords } from "@/lib/public";

/*
 * The layout of the two public surfaces (design canvas, boards PubRegister, PubAcademy,
 * PubPhoneAr, PortalHome and CcBrandSystem "Where the brand appears"): the beta strip, the
 * authority's name and initials tile in its brand, the language switch and light / dark, and a
 * footer whose last line is "Powered by Academorix Oversight". No session: everything it shows
 * is the public answer of `getRegisterContext`. Built for a phone first, with 44px targets.
 */

/** A text link inside the app (a real anchor, so it opens in a new tab like any link). */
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
    <Link
      aria-label={label}
      className={clsx(
        "inline-flex min-h-11 items-center rounded-sm underline underline-offset-2 outline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-focus",
        className,
      )}
      to={to}
    >
      {children}
    </Link>
  );
}

/** A link that leaves the product. It says, in words, that it opens in a new tab. */
export function ExternalLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <a
      className={clsx(
        "inline-flex min-h-11 flex-wrap items-center gap-x-1.5 rounded-sm underline underline-offset-2 outline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-focus",
        className,
      )}
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
      <span className="text-sm text-muted">({t("oversight.public.newTab")})</span>
    </a>
  );
}

/** A phone number, an address or a reference: Latin, never mirrored. */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={clsx("whitespace-nowrap", className)} dir="ltr">
      {children}
    </span>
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
  const page = t(
    kind === "register" ? "oversight.public.registerName" : "oversight.public.portalName",
  );
  return (
    <header className="border-b border-separator bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
        <Link
          aria-label={t("oversight.public.home", { authority: authority.shortName, page })}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus"
          to={kind === "register" ? "/register" : "/portal"}
        >
          <InitialsTile initials={authority.brand.markInitials} tone="brand" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{text(authority.name)}</span>
            <span className="block truncate text-sm text-muted">{page}</span>
          </span>
        </Link>
        {aside}
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <LanguageMenu />
        </div>
      </div>
    </header>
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
            <InitialsTile initials={authority.brand.markInitials} tone="brand" />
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

/** The portal's own bar: its built sections, and the adult signed in (initials, never a photo). */
function PortalBar() {
  const { t, text } = useI18n();
  const { pathname } = useLocation();
  const home = usePortalHome();
  const items = [
    { to: "/portal", label: t("oversight.portal.nav.home") },
    { to: "/portal/report", label: t("oversight.portal.nav.report") },
  ];
  return (
    <div className="border-b border-separator bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6">
        <nav aria-label={t("oversight.portal.nav.label")} className="flex gap-1">
          {items.map((item) => {
            const current = pathname.replace(/\/$/, "") === item.to;
            return (
              <Link
                key={item.to}
                aria-current={current ? "page" : undefined}
                className={clsx(
                  "inline-flex min-h-11 items-center border-b-2 px-2 text-sm font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus",
                  current
                    ? "border-accent text-foreground"
                    : "border-transparent text-muted hover:text-foreground",
                )}
                to={item.to}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        {home.data ? (
          <div className="flex min-h-11 min-w-0 items-center gap-2">
            <InitialsTile initials={home.data.owner.initials} size="sm" />
            <p className="min-w-0 truncate text-sm">
              <span className="font-semibold">{text(home.data.owner.name)}</span>{" "}
              <span className="text-muted">
                · {t("oversight.portal.owner", { academy: text(home.data.academy.name) })}
              </span>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function PublicLayout({ kind }: { kind: "register" | "portal" }) {
  const { t } = useI18n();
  const { preferMode } = useMode();
  const context = useRegisterContext();
  const { pathname } = useLocation();

  // Public pages open light unless the person chose a mode on this browser.
  useEffect(() => preferMode("light"), [preferMode]);

  const data = context.data;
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
        <BetaStrip />
        <div className="mx-auto w-full max-w-xl flex-1 px-4 py-16">
          {context.isError ? (
            <LoadError onRetry={() => void context.refetch()} />
          ) : (
            <Loading rows={4} />
          )}
        </div>
      </div>
    );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {data.environment === "beta" ? <BetaStrip /> : null}
      {kind === "register" ? (
        <Notice strip kind="danger" role="note" title={<DangerLine context={data} />} />
      ) : null}
      <Header context={data} kind={kind} />
      {kind === "portal" ? <PortalBar /> : null}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Suspense fallback={<Loading rows={8} />}>
          <Outlet context={data} />
        </Suspense>
      </main>
      <Footer context={data} />
    </div>
  );
}
