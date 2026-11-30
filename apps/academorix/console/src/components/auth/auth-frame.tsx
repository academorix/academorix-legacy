import { readTenantTheme, realmBandColour } from "@academorix/theming";
import { initialOf } from "@academorix/ui/web";
import { Lock } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useEffect, useState, type ReactNode } from "react";

import { LanguageMenu } from "@/components/platform/language-menu";
import { Mark } from "@/components/platform/mark";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { PoweredBy as ThemePoweredBy } from "@/components/appearance/powered-by";
import { Wordmark } from "@academorix/web-ui";
import { useAuthRealm } from "@/functions/auth-realm.function";
import { useI18n } from "@/components/i18n/i18n";
import type { RealmView } from "@/functions/sign-in-realm.function";
import { useTheme } from "@/components/theme/theme";
import { BRAND_RESET_EVENT } from "@/functions/theme-reset.function";

import { Carousel } from "./carousel";
import { RealmAcademies } from "./realm-academies";
import { useSignInSlides, type AuthContextKind } from "./slides";
import { TipLine } from "./tip-line";

/*
 * The Auth Frame (spec 044, Requirement 2) — every authentication screen of the console:
 *
 *   ≥ 1280 px   5/12 form column on the reading-start side, 7/12 Brand Panel (the carousel, or
 *               the academy when a Workspace Hint names one);
 *   1024–1279   half and half;
 *   < 1024 px   one column, the Tip Line above the form.
 *
 * The form content is a real column (≈ 440 px, wider for a dense step), centred both ways in its
 * half; the panel is an inset, lit stage (`.auth-stage` in styles.css) whose content width is
 * capped, so ultra-wide screens add air, not stretch.
 *
 * The brand programme field stays behind the form column on every width (2.4). With Academy
 * Context the academy's logo and name lead the form column and the Academorix wordmark gives way
 * to the Powered-by mark (2.6). Right-to-left needs no special case: the grid follows `dir`, so
 * the form column sits on the right in Arabic (2.5).
 *
 * The academy's theme on these pages is spec 043's: the bootstrap payload's `academy` (logo,
 * brand colour) is fed to the theme runtime, so buttons, focus rings and links wear the academy's
 * colour before anyone signs in. Once signed in, `<ThemeSync>` replaces it with the full theme.
 *
 * Sign-in by realm (ADR 0056, ui.md 5e "Sign-in by realm"): the page's realm (lib/auth-realm.ts)
 * brands it the same way for an academy, an organization or an authority: an academy's logo and
 * name lead the form column (an organization's "<name> members" and an authority's host on wide
 * screens), the panel shows its lock-up, heading and welcome line with "Powered by Academorix"
 * ("… Oversight" for an authority), and its accent is fed to the theme. An organization's and an
 * authority's panel is a band in the realm's colour (boards AuthRealmSignIn B and D) at a share the
 * theming package keeps readable (`realmBandColour`); an academy keeps the Night stage with its
 * colour as the accent bar (board A). An unknown host keeps Academorix's own look; a
 * realm still loading, or whose context could not be read, shows a quiet stage: no tip, no slide,
 * no kind (it may be an organization's or an authority's).
 */

/** The realm a frame is drawn for: a found one, never an unknown host. */
type Realm = Extract<RealmView, { status: "found" }>;

export type AuthFrameContext = AuthContextKind | "recovery";

export function AuthFrame({
  context,
  docTitle,
  wide,
  realmHost,
  children,
}: {
  /** Which slides the panel shows: sign-in tips (also recovery) or the sign-up offers. */
  context: AuthFrameContext;
  docTitle: string;
  /** A denser step (sign-up's academy step) gets a wider form column. */
  wide?: boolean;
  /** The realm host when the page's address does not carry it (the single sign-on return). */
  realmHost?: string | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { realm: view } = useAuthRealm(realmHost);
  const realm = view.status === "found" ? view : null;
  const quiet = view.status === "pending" || view.status === "unavailable";
  const { feed } = useTheme();
  // A brand reset (sign-out, expiry) must not strip a legitimate workspace brand: feed it again.
  const [resets, setResets] = useState(0);
  useEffect(() => {
    const on = () => setResets((n) => n + 1);
    window.addEventListener(BRAND_RESET_EVENT, on);
    return () => window.removeEventListener(BRAND_RESET_EVENT, on);
  }, []);
  useEffect(() => {
    if (!realm) return;
    feed({
      tenantInput: readTenantTheme({
        logo: realm.brand.logo,
        primary: realm.brand.accent,
      }),
    });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `resets` is the trigger: a brand reset feeds the realm theme again (auth: logic left as it is)
  }, [realm, feed, resets]);
  const slides = useSignInSlides(context === "signup" ? "signup" : "signin");
  const [interacted, setInteracted] = useState(false);
  // Focus inside the form holds the carousel (it resumes when focus leaves the form).
  const [formFocused, setFormFocused] = useState(false);
  const touch = () => {
    if (!interacted) setInteracted(true);
  };

  return (
    <>
      <title>{docTitle}</title>
      <main
        className={clsx(
          "min-h-dvh bg-background lg:grid",
          // 1024–1279: half and half; ≥ 1280: 5/12 form, 7/12 panel. A denser step leans the
          // split towards the form until there is room for both.
          wide
            ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-cols-2 2xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
            : "lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
        )}
        data-auth-frame={realm ? realm.kind : context}
        id="main"
      >
        {/* Desktop app, macOS: the empty top edge drags the window (hidden everywhere else). */}
        <div aria-hidden className="titlebar-strip" data-tauri-drag-region />
        <div className="relative isolate flex min-h-dvh min-w-0 flex-col px-4 py-6 sm:px-8 lg:px-10 lg:py-8 xl:px-14">
          {/* Brand programme field behind the form column: a faint texture at the top corner. */}
          <div
            aria-hidden
            className="brand-pattern-programme-field pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_80%_45%_at_0%_0%,black,transparent_75%)] rtl:[mask-image:radial-gradient(ellipse_80%_45%_at_100%_0%,black,transparent_75%)]"
            data-testid="auth-pattern"
          />
          <header className="flex items-center justify-between gap-3">
            {realm ? <RealmTopBar realm={realm} /> : <Wordmark className="h-7 text-[28px]" />}
            <LanguageMenu />
          </header>
          <div
            className={clsx(
              "mx-auto flex w-full min-w-0 flex-1 flex-col justify-center gap-6 py-10",
              wide ? "max-w-xl" : "max-w-[27.5rem]",
            )}
            // The Tip Line stops on the first interaction with the form (3.7).
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFormFocused(false);
            }}
            onFocus={() => setFormFocused(true)}
            onKeyDownCapture={touch}
            onPointerDownCapture={touch}
          >
            {realm || quiet ? null : (
              <div className="lg:hidden" data-testid="auth-tip-line">
                <TipLine slides={slides} stopped={interacted} />
              </div>
            )}
            {children}
          </div>
          {/* Spec 043, 4.1: without Academy Context the last academy's stored theme decides
              whether the themed "Powered by" mark shows (it renders nothing for the baseline). */}
          {realm ? (
            <PoweredBy
              product={realm.kind === "authority" ? t("auth.realm.authority.product") : null}
            />
          ) : (
            <ThemePoweredBy className="self-center" signedOut />
          )}
        </div>
        <BrandPanel
          realm={realm}
          quiet={quiet}
          context={context === "signup" ? "signup" : "signin"}
          held={formFocused}
        />
      </main>
    </>
  );
}

/** The desktop column beside the form: the carousel, or the realm (3.3). */
function BrandPanel({
  realm,
  quiet,
  context,
  held,
}: {
  realm: Realm | null;
  /** The realm is not known yet: the stage stays empty. */
  quiet: boolean;
  context: AuthContextKind;
  held: boolean;
}) {
  const { t } = useI18n();
  const slides = useSignInSlides(context);
  // An organization's and an authority's band: their colour mixed into Night (boards B and D) at
  // the largest share that keeps the foreground and muted text at 4.5:1, computed by the theming
  // package (`realmBandColour`) and only written here. An academy keeps the Night stage (board A),
  // and so does a colour that allows no share.
  const bandColour =
    realm && realm.kind !== "academy" && realm.brand.accent
      ? realmBandColour(realm.brand.accent, realm.kind)
      : null;
  const band = bandColour ? { background: bandColour } : undefined;
  return (
    <aside
      aria-label={t("auth.frame.panel")}
      className="sticky top-0 hidden h-dvh min-h-[40rem] min-w-0 self-start p-3 lg:block"
      data-testid="auth-brand-panel"
    >
      {/* The stage: an inset card, 12 px from the edge (the aside's padding), 6 px corners (the
          surface radius), Night in both themes (the dark theme scope, so the words on it follow);
          the aside is sticky so a long form scrolls past it. */}
      <div
        className="dark auth-stage flex h-full overflow-hidden rounded-surface text-foreground ring-1 ring-foreground/5"
        data-band={band ? realm?.kind : undefined}
        data-theme="dark"
        style={band}
      >
        <div
          aria-hidden
          className="brand-pattern-slash-field pointer-events-none absolute inset-0 -z-10 opacity-50 [mask-image:radial-gradient(ellipse_60%_50%_at_88%_0%,black,transparent_80%)] rtl:[mask-image:radial-gradient(ellipse_60%_50%_at_12%_0%,black,transparent_80%)]"
        />
        <div className="relative mx-auto flex w-full max-w-[52rem] min-w-0 flex-col px-10 py-10 xl:px-16 xl:py-14">
          {realm ? (
            <RealmPanel realm={realm} />
          ) : quiet ? null : (
            <>
              <p className="mb-8 flex items-center gap-2.5 type-small font-semibold text-muted">
                <Mark className="block h-4 w-1.5 -skew-x-12 bg-accent" />
                {t("auth.panel.kicker")}
              </p>
              <Carousel context={context} held={held} slides={slides} />
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function RealmLogo({ realm, size }: { realm: Realm; size: number }) {
  // Per-mode logo; a lone logo on a tile that contrasts with it, never a forced white (#16).
  return (
    <BrandLogo
      fallback={<RealmInitial realm={realm} size={size} />}
      logo={realm.brand.logo}
      size={size}
    />
  );
}

function RealmInitial({ realm, size }: { realm: Realm; size: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-surface bg-surface-secondary font-semibold text-surface-secondary-foreground"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initialOf(realm.name)}
    </span>
  );
}

function RealmHeading({ realm }: { realm: Realm }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <RealmLogo realm={realm} size={36} />
      <span className="truncate type-body-lg font-semibold">{realm.name}</span>
    </div>
  );
}

/**
 * The form column's top bar (boards AuthRealmSignIn A, B and D): an academy's logo and name; an
 * organization's "<name> members" and an authority's host, each after a lock. Below 1024 px the art
 * panel is hidden, so there an organization and an authority keep their logo and name instead.
 */
function RealmTopBar({ realm }: { realm: Realm }) {
  const { t } = useI18n();
  if (realm.kind === "academy") return <RealmHeading realm={realm} />;
  const label =
    realm.kind === "organization" ? (
      t("auth.realm.organization.members", { name: realm.name })
    ) : realm.host ? (
      <bdi dir="ltr">{realm.host}</bdi>
    ) : (
      realm.name
    );
  return (
    <div className="min-w-0">
      <div className="lg:hidden">
        <RealmHeading realm={realm} />
      </div>
      <p
        className="hidden min-w-0 items-center gap-1.5 type-small text-muted lg:flex"
        data-testid="auth-realm-top"
      >
        <Lock aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </p>
    </div>
  );
}

/**
 * The realm on the panel: its lock-up (logo, name, what it is), its own heading and welcome line
 * (or ours for its kind), its colour as an accent bar, and "Powered by Academorix" at the foot.
 */
function RealmPanel({ realm }: { realm: Realm }) {
  const { t } = useI18n();
  const named = realm.shortName ?? realm.name;
  const kind =
    realm.kind === "organization"
      ? t("auth.realm.kind.organization")
      : realm.kind === "authority"
        ? t("auth.realm.kind.authority")
        : null;
  const heading =
    realm.heading ??
    (realm.kind === "academy"
      ? t("auth.frame.academyWelcome", { name: realm.name })
      : realm.kind === "organization"
        ? t("auth.realm.organization.heading")
        : realm.name);
  const welcome =
    realm.welcome ??
    (realm.kind === "academy"
      ? t("auth.frame.academyBody")
      : realm.kind === "organization"
        ? t("auth.realm.organization.body")
        : t("auth.realm.authority.body", { name: named }));
  // An authority's lock-up is its short name over its full name (board D, "NYSA / National Youth
  // Sport Authority"); without a short name, its name over "Officials".
  const lockName = realm.kind === "authority" && realm.shortName ? realm.shortName : realm.name;
  // An organization's lock-up counts its academies ("Organization · 3 academies", board B).
  const lockLine =
    realm.kind === "authority" && realm.shortName
      ? realm.name
      : realm.kind === "organization" && realm.academies.length > 0
        ? t("auth.realm.organization.lockLine", {
            kind: kind ?? "",
            count: realm.academies.length,
          })
        : kind;
  return (
    <div
      className="flex h-full w-full flex-col justify-between gap-8"
      data-realm={realm.kind}
      data-testid="auth-academy-context"
    >
      <div className="flex min-w-0 items-center gap-5">
        <span className="rounded-surface bg-surface p-2 shadow-2xl shadow-black/25">
          <RealmLogo realm={realm} size={96} />
        </span>
        {realm.kind === "academy" && realm.brand.accent ? (
          <Mark
            className="block h-10 w-2.5 shrink-0 -skew-x-12"
            style={{ background: realm.brand.accent }}
          />
        ) : null}
        <div className="min-w-0">
          <p className="truncate type-h3 font-semibold">{lockName}</p>
          {lockLine ? <p className="truncate type-small text-muted">{lockLine}</p> : null}
        </div>
      </div>
      <div className="max-w-[40rem] space-y-4">
        {realm.kind === "authority" ? (
          // Officials' pages speak in the endorse face, upright (board D).
          <h2 className="font-endorse text-[clamp(2.5rem,min(4vw,7vh),3.25rem)] leading-[1.05] font-semibold">
            {heading}
          </h2>
        ) : (
          <h2 className="auth-hero text-[clamp(2.75rem,min(4.4vw,7.5vh),4.75rem)]">{heading}</h2>
        )}
        <p className="max-w-[34rem] type-body-lg leading-relaxed text-muted xl:type-h3">
          {welcome}
        </p>
        {realm.kind === "organization" ? (
          <div className="pt-2">
            <RealmAcademies academies={realm.academies} organization={realm.name} />
          </div>
        ) : null}
      </div>
      {realm.kind === "authority" && realm.host ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <bdi className="truncate type-small text-muted" dir="ltr">
            {realm.host}
          </bdi>
          <PoweredBy product={t("auth.realm.authority.product")} testId="auth-panel-powered-by" />
        </div>
      ) : (
        <PoweredBy
          product={realm.kind === "authority" ? t("auth.realm.authority.product") : null}
          testId="auth-panel-powered-by"
        />
      )}
    </div>
  );
}

/**
 * "Powered by Academorix": replaces the wordmark under a realm (2.6), and closes its panel. An
 * authority's names the product after it ("Powered by Academorix Oversight", board D).
 */
function PoweredBy({
  testId = "auth-powered-by",
  product = null,
}: {
  testId?: string;
  product?: string | null;
}) {
  const { t } = useI18n();
  return (
    <p
      className="type-caption flex items-center justify-center gap-1.5 text-muted"
      data-testid={testId}
    >
      {t("auth.frame.poweredBy")}
      <Wordmark className="h-3.5 text-[14px]" />
      {product ? <span className="font-semibold">{product}</span> : null}
    </p>
  );
}
