import { useConsent } from "@academorix/analytics/react";
import { Bell, Check, Display, Rocket, ShieldCheck } from "@gravity-ui/icons";
import { Button, Kbd, Label, Switch } from "@heroui/react";
import { clsx } from "clsx";
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { SpotIllustration } from "@/components/dashboard/spot-illustration";
import {
  allowDesktopNotifications,
  desktopOpensAtLogin,
  openDesktopNotificationSettings,
  setDesktopOpensAtLogin,
} from "@/lib/desktop";
import { finishWelcome, useWelcomePending } from "@/lib/desktop-welcome";
import { useT } from "@/lib/i18n";

/*
 * The desktop app's first-run welcome (docs/standards/ui.md, "First-run welcome"): one idea per
 * page, a row of dashes for progress, one primary button with a Return hint, and Skip. Shown
 * once per install, before sign-in, only inside the desktop shell.
 *
 * It asks for nothing up front except what its pages explain: notifications (a button the
 * person presses, with "Not now"), the analytics choice (the same consent store as the web
 * banner, two equal buttons and no default) and "Open at login" (off). Camera, microphone
 * and location are never asked here.
 */

const PAGES = ["hello", "adds", "notifications", "privacy", "login"] as const;
type Page = (typeof PAGES)[number];

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function IconTile({ icon: IconSvg }: { icon: Icon }) {
  return (
    <span
      aria-hidden
      className="grid size-16 place-items-center rounded-2xl bg-accent-soft text-accent-soft-foreground"
    >
      <IconSvg className="size-8" />
    </span>
  );
}

function ReturnHint() {
  return (
    <Kbd aria-hidden className="ms-1">
      <Kbd.Abbr keyValue="enter" />
    </Kbd>
  );
}

/** Shows the welcome instead of the app until it is finished or skipped; a pass-through after. */
export function DesktopWelcomeGate({ children }: { children: ReactNode }) {
  const pending = useWelcomePending();
  return pending ? <DesktopWelcome /> : children;
}

function DesktopWelcome() {
  const t = useT();
  const consent = useConsent();
  const [index, setIndex] = useState(0);
  const [asking, setAsking] = useState(false);
  // The OS will not show its prompt (already refused, or it would not ask): said on the page.
  const [blocked, setBlocked] = useState<"denied" | "unavailable" | null>(null);
  const [atLogin, setAtLogin] = useState(false);
  const page: Page = PAGES[index]!;
  const last = index === PAGES.length - 1;
  const heading = useRef<HTMLHeadingElement>(null);

  // Each page starts at its heading, so a screen reader announces the new idea.
  useEffect(() => heading.current?.focus(), [index]);
  // A reinstall may find the login item already on: show the switch as it is.
  useEffect(() => {
    void desktopOpensAtLogin().then(setAtLogin);
  }, []);

  const next = () => (last ? finishWelcome() : setIndex((i) => i + 1));
  const allowNotifications = async () => {
    setAsking(true);
    const answer = await allowDesktopNotifications();
    setAsking(false);
    if (answer === "granted") next();
    else setBlocked(answer);
  };
  const primary: (() => void) | null =
    page === "notifications" && !blocked
      ? () => void allowNotifications()
      : page === "privacy"
        ? null
        : next;

  // Return runs the page's primary button, unless a control of its own has the focus.
  const latest = useRef(primary);
  useEffect(() => {
    latest.current = primary;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.("button, a, input, [role='switch']")) return;
      e.preventDefault();
      latest.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copy: Record<Page, { title: string; body: string }> = {
    hello: {
      title: t("console.desktop.welcome.hello.title"),
      body: t("console.desktop.welcome.hello.body"),
    },
    adds: {
      title: t("console.desktop.welcome.adds.title"),
      body: t("console.desktop.welcome.adds.body"),
    },
    notifications: {
      title: t("console.desktop.welcome.notifications.title"),
      body: t("console.desktop.welcome.notifications.body"),
    },
    privacy: {
      title: t("console.desktop.welcome.privacy.title"),
      body: t("console.desktop.welcome.privacy.body"),
    },
    login: {
      title: t("console.desktop.welcome.login.title"),
      body: t("console.desktop.welcome.login.body"),
    },
  };
  const art: Record<Page, ReactNode> = {
    hello: <SpotIllustration className="max-w-[280px]" name="onboarding" />,
    adds: <IconTile icon={Display} />,
    notifications: <IconTile icon={Bell} />,
    privacy: <IconTile icon={ShieldCheck} />,
    login: <IconTile icon={Rocket} />,
  };

  return (
    <main
      aria-label={t("console.desktop.welcome.label")}
      className="relative isolate flex min-h-dvh flex-col bg-background text-foreground"
    >
      <div
        aria-hidden
        className="brand-pattern-programme-field pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_55%)]"
      />
      <header className="flex items-center justify-between gap-4 px-6 pt-6">
        <ol
          aria-label={t("console.desktop.welcome.progress", {
            current: index + 1,
            total: PAGES.length,
          })}
          className="flex items-center gap-1.5"
        >
          {PAGES.map((id, i) => (
            <li
              key={id}
              aria-current={i === index ? "step" : undefined}
              className={clsx(
                "h-1 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none",
                i === index ? "w-8 bg-accent" : i < index ? "w-4 bg-accent/50" : "w-4 bg-default",
              )}
            />
          ))}
        </ol>
        {last ? null : (
          <Button size="sm" variant="ghost" onPress={finishWelcome}>
            {t("console.desktop.welcome.skip")}
          </Button>
        )}
      </header>

      <section className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-6 px-6 py-8 text-center">
        {art[page]}
        <div className="space-y-3">
          <h1 ref={heading} className="type-h1 text-balance outline-none" tabIndex={-1}>
            {copy[page].title}
          </h1>
          <p className="type-body-lg text-pretty text-muted">{copy[page].body}</p>
        </div>

        {page === "adds" ? (
          <ul className="w-full max-w-md space-y-2.5 text-start">
            {(
              [
                "console.desktop.welcome.adds.notifications",
                "console.desktop.welcome.adds.windows",
                "console.desktop.welcome.adds.files",
                "console.desktop.welcome.adds.links",
              ] as const
            ).map((key) => (
              <li key={key} className="flex items-start gap-3">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                <span className="type-body">{t(key)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {page === "notifications" && blocked ? (
          <div className="flex flex-col items-center gap-3" role="status">
            <p className="type-body max-w-md text-pretty">
              {t(
                blocked === "denied"
                  ? "console.desktop.welcome.notifications.denied"
                  : "console.desktop.welcome.notifications.unavailable",
              )}
            </p>
            <Button variant="secondary" onPress={() => void openDesktopNotificationSettings()}>
              {t("console.desktop.welcome.notifications.openSettings")}
            </Button>
          </div>
        ) : null}

        {page === "login" ? (
          <Switch
            isSelected={atLogin}
            onChange={(on) => {
              setAtLogin(on);
              void setDesktopOpensAtLogin(on).then(setAtLogin);
            }}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.desktop.welcome.login.toggle")}</Label>
            </Switch.Content>
          </Switch>
        ) : null}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-6 pb-6">
        <div>
          {index > 0 ? (
            <Button variant="ghost" onPress={() => setIndex((i) => i - 1)}>
              {t("console.desktop.welcome.back")}
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {page === "privacy" ? (
            <>
              {/* Two equal answers and no Return default: consent is never the easy key. */}
              <Button
                variant="secondary"
                onPress={() => {
                  consent.rejectAll();
                  next();
                }}
              >
                {t("consent.rejectAll")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  consent.acceptAll();
                  next();
                }}
              >
                {t("consent.acceptAll")}
              </Button>
            </>
          ) : page === "notifications" && !blocked ? (
            <>
              <Button variant="ghost" onPress={next}>
                {t("console.desktop.welcome.notifications.notNow")}
              </Button>
              <Button
                isDisabled={asking}
                variant="primary"
                onPress={() => void allowNotifications()}
              >
                {t("console.desktop.welcome.notifications.allow")}
                <ReturnHint />
              </Button>
            </>
          ) : (
            <Button variant="primary" onPress={next}>
              {last ? t("console.desktop.welcome.done") : t("console.desktop.welcome.continue")}
              <ReturnHint />
            </Button>
          )}
        </div>
      </footer>
    </main>
  );
}
