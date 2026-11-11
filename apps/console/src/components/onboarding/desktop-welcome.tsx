import { useConsent } from "@academorix/analytics/react";
import { formatMoney, money } from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowLeft,
  Link as LinkIcon,
  Bell,
  Calendar,
  CircleCheck,
  CreditCard,
  ListCheck,
  Printer,
} from "@gravity-ui/icons";
import { Button, Chip, Label, Radio, RadioGroup, Switch } from "@heroui/react";
import { clsx } from "clsx";
import { motion, useReducedMotion } from "motion/react";
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { Pictogram, type PictogramName } from "@/components/dashboard/pictogram";
import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { RoleAvatar } from "@/components/dashboard/role-avatar";
import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";
import {
  allowDesktopNotifications,
  desktopOpensAtLogin,
  desktopPlatform,
  desktopShellPrefs,
  openDesktopNotificationSettings,
  setDesktopOpensAtLogin,
  setDesktopShellPrefs,
  type ShellPrefs,
} from "@/lib/desktop";
import { finishWelcome } from "@/lib/desktop-welcome";
import { useDesktopT } from "@/lib/desktop-i18n";
import { useI18n } from "@/lib/i18n";

/*
 * The desktop app's first-run welcome (docs/standards/ui.md, "First-run welcome"), shown once
 * per install, before sign-in, only in the desktop app, in the app's own default window.
 *
 * A short silent brand opening (the sport pictograms cut quickly, then gather into the
 * Academorix mark) leads into five pages with one composition: the idea on the start side (a
 * chip, a display heading, one or two sentences) and a bento of cards on the end side that
 * show the real thing with small samples. Back is a round icon button at the top start from
 * page two, Skip is quiet text at the top end, the progress dashes sit at the bottom centre
 * and the primary action, with its Return hint, at the bottom end.
 *
 * Pages one and two move on by themselves after six seconds (the active dash fills; paused on
 * hover or focus; never under reduced motion). A page that asks for a decision never does.
 * Nothing is asked up front except what a page explains: notifications (a button, with "Not
 * now"), the analytics choice (two equal cards, none preselected) and how the app starts.
 * Camera, microphone and location are never asked here.
 */

const PAGES = ["hello", "adds", "notifications", "privacy", "login"] as const;
type Page = (typeof PAGES)[number];
/** Pages that only tell: they may advance by themselves. */
const AUTO: readonly Page[] = ["hello", "adds"];
const AUTO_MS = 6000;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** Sample values that are data, not copy (never translated). */
const SAMPLE_FILE = "invoices.csv";
const SAMPLE_TIMES = ["16:00", "17:30", "19:00"] as const;
const SAMPLE_COLLECTED = money(1_245_000, "AED");
const SAMPLE_BARS = ["h-4", "h-7", "h-5", "h-10", "h-8", "h-12", "h-9"] as const;
const SPORTS: readonly PictogramName[] = [
  "sport-football",
  "sport-swimming",
  "sport-basketball",
  "sport-martial-arts",
  "sport-tennis",
  "sport-gymnastics",
  "sport-athletics",
  "sport-volleyball",
  "sport-handball",
  "sport-padel",
];

// --- the opening --------------------------------------------------------------------------------

const CUT_MS = 300;
const GATHER_MS = 1300;
const HOLD_MS = 1500;

/**
 * The opening, about six seconds: each sport's pictogram for a beat, then all of them on a
 * ring that closes into the Academorix mark, which rests before page one. Any key or click
 * skips it. Under reduced motion it is the mark alone, faded in and out.
 */
function Opening({ onDone, hint }: { onDone: () => void; hint: string }) {
  const reduced = useReducedMotion() ?? false;
  const [cut, setCut] = useState(0);
  const gathering = reduced || cut >= SPORTS.length;

  useEffect(() => {
    if (gathering) {
      const id = window.setTimeout(onDone, reduced ? HOLD_MS : GATHER_MS + HOLD_MS);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => setCut((c) => c + 1), CUT_MS);
    return () => window.clearTimeout(id);
  }, [cut, gathering, reduced, onDone]);

  useEffect(() => {
    const skip = () => onDone();
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    return () => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, [onDone]);

  return (
    <div className="relative grid h-dvh place-items-center overflow-hidden bg-background text-foreground">
      <div aria-hidden className="relative grid size-72 place-items-center">
        {gathering ? (
          <>
            {reduced
              ? null
              : SPORTS.map((name, i) => {
                  const angle = (i / SPORTS.length) * Math.PI * 2;
                  return (
                    <motion.span
                      key={name}
                      animate={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                      className="absolute text-muted"
                      initial={{
                        x: Math.cos(angle) * 128,
                        y: Math.sin(angle) * 128,
                        opacity: 1,
                        scale: 1,
                      }}
                      transition={{ duration: GATHER_MS / 1000, ease: [0.7, 0, 0.3, 1] }}
                    >
                      <Pictogram name={name} size={32} />
                    </motion.span>
                  );
                })}
            <motion.span
              animate={{ opacity: 1, scale: 1 }}
              className="text-mark"
              initial={{ opacity: 0, scale: reduced ? 1 : 0.6 }}
              transition={{
                duration: reduced ? 0.6 : 0.5,
                delay: reduced ? 0 : (GATHER_MS - 400) / 1000,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <Pictogram name="symbol" size={112} />
            </motion.span>
          </>
        ) : (
          <span key={cut} className="text-foreground">
            <Pictogram name={SPORTS[cut]!} size={112} />
          </span>
        )}
      </div>
      <p className="absolute inset-x-0 bottom-8 text-center type-caption text-muted">{hint}</p>
    </div>
  );
}

// --- bento cards and their samples ----------------------------------------------------------------

/** One bento card: an icon, a short label, and a small sample of the thing itself. */
function BentoCard({
  icon: IconSvg,
  label,
  className,
  children,
}: {
  icon: Icon;
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={clsx(
        "flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-separator bg-surface p-4",
        className,
      )}
    >
      <p className="flex items-center gap-2 type-small font-semibold">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-soft-foreground">
          <IconSvg aria-hidden className="size-4" />
        </span>
        <span className="min-w-0">{label}</span>
      </p>
      {children}
    </div>
  );
}

/** A sample is a picture of UI: out of the tab order and the accessibility tree. */
function Sample({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden
      className={clsx("pointer-events-none flex min-h-0 flex-1 select-none", className)}
      inert
    >
      {children}
    </div>
  );
}

const Bar = ({ className }: { className?: string }) => (
  <span className={clsx("block h-2 rounded-full bg-surface-tertiary", className)} />
);

/** A native alert, as the desktop shows it: the app, a short line, never a name. */
function AlertSample({ title, when }: { title: string; when: string }) {
  return (
    <div className="flex w-full items-center gap-3 rounded-xl bg-surface-secondary p-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
        <Pictogram name="symbol" size={20} />
      </span>
      <span className="min-w-0 flex-1 text-start">
        <span className="block truncate type-small font-semibold">{title}</span>
        <span className="bidi-ltr block type-caption text-muted">Academorix</span>
      </span>
      <span className="shrink-0 type-caption text-muted">{when}</span>
    </div>
  );
}

/** The day's sessions: a time, a sport, a bar. */
function SessionsSample() {
  return (
    <Sample className="flex-col justify-center gap-2.5">
      {SAMPLE_TIMES.map((time, i) => (
        <div key={time} className="flex items-center gap-3">
          <span className="bidi-ltr w-11 shrink-0 type-caption font-semibold text-muted tabular-nums">
            {time}
          </span>
          <span
            className={clsx(
              "flex h-7 flex-1 items-center gap-2 rounded-md px-2",
              i === 0 ? "bg-accent-soft text-accent-soft-foreground" : "bg-surface-secondary",
            )}
          >
            <Pictogram name={SPORTS[i]!} size={16} />
            <Bar className={clsx("flex-1", i === 0 && "bg-accent-soft-foreground/25")} />
          </span>
        </div>
      ))}
    </Sample>
  );
}

function WindowSample() {
  return (
    <Sample className="items-stretch">
      <div className="flex w-full flex-col overflow-hidden rounded-xl bg-surface-secondary">
        <div className="flex items-center gap-1.5 border-b border-separator px-3 py-2">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-2 rounded-full bg-surface-tertiary" />
          ))}
        </div>
        <div className="flex flex-1 flex-col justify-center gap-2 p-3">
          {SAMPLE_TIMES.map((time, i) => (
            <div key={time} className="flex items-center gap-2">
              <span className="bidi-ltr w-10 shrink-0 type-caption text-muted tabular-nums">
                {time}
              </span>
              <span
                className={clsx(
                  "h-4 flex-1 rounded-sm",
                  i === 1 ? "bg-accent-soft" : "bg-surface-tertiary",
                )}
              />
            </div>
          ))}
        </div>
      </div>
    </Sample>
  );
}

// --- the welcome ----------------------------------------------------------------------------------

function ReturnHint() {
  return (
    <span aria-hidden className="ms-1">
      <ShortcutKbd shortcut={{ key: "Enter" }} />
    </span>
  );
}

/** The welcome itself; loaded only when it is due (`desktop-welcome-gate.tsx`). */
export default function DesktopWelcome() {
  const { locale } = useI18n();
  const dt = useDesktopT();
  const consent = useConsent();
  const reduced = useReducedMotion() ?? false;
  const platform = desktopPlatform();
  const [opening, setOpening] = useState(true);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [asking, setAsking] = useState(false);
  // The OS will not show its prompt: the person refused before, or it would not ask this time.
  const [blocked, setBlocked] = useState<"denied" | "unavailable" | null>(null);
  const [choice, setChoice] = useState<"necessary" | "improve" | null>(null);
  const [atLogin, setAtLogin] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const [prefs, setPrefs] = useState<ShellPrefs>({ tray: true, badge: true });
  const page: Page = PAGES[index]!;
  const last = index === PAGES.length - 1;
  const heading = useRef<HTMLHeadingElement>(null);

  // Each page starts at its heading, so a screen reader announces the new idea.
  useEffect(() => {
    if (!opening) heading.current?.focus();
  }, [index, opening]);
  // What this computer already has (a reinstall may find the login item on).
  useEffect(() => {
    void desktopOpensAtLogin().then(setAtLogin);
    void desktopShellPrefs().then(setPrefs);
  }, []);

  const next = () => {
    setHeld(false);
    if (last) finishWelcome();
    else setIndex((i) => i + 1);
  };
  const allowNotifications = async () => {
    setAsking(true);
    const answer = await allowDesktopNotifications();
    setAsking(false);
    if (answer === "granted") next();
    else setBlocked(answer);
  };
  const decide = () => {
    // "Help improve" is usage measurement only: no session replay, no advertising.
    if (choice === "improve") consent.save(true, false, false);
    else consent.rejectAll();
    next();
  };
  const changePrefs = (change: Partial<ShellPrefs>) => {
    const wanted = { ...prefs, ...change };
    setPrefs(wanted);
    void setDesktopShellPrefs(wanted).then(setPrefs);
  };

  // The page's primary action; null while a decision is still open.
  const primary: (() => void) | null =
    page === "notifications" && !blocked
      ? () => void allowNotifications()
      : page === "privacy"
        ? choice
          ? decide
          : null
        : next;
  const latest = useRef(primary);
  useEffect(() => {
    latest.current = primary;
  });
  // Return runs the primary action, unless a control of its own has the focus.
  useEffect(() => {
    if (opening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.("button, a, input, label, [role='switch'], [role='radio']")) return;
      e.preventDefault();
      latest.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [opening]);

  if (opening)
    return (
      <Opening hint={dt("console.desktop.welcome.introSkip")} onDone={() => setOpening(false)} />
    );

  const auto = AUTO.includes(page) && !reduced;
  const copy: Record<Page, { chip: string; title: string; body: string }> = {
    hello: {
      chip: dt("console.desktop.welcome.hello.chip", {
        platform: platform === "mac" ? "Mac" : platform === "windows" ? "Windows" : "Linux",
      }),
      title: dt("console.desktop.welcome.hello.title"),
      body: dt("console.desktop.welcome.hello.body"),
    },
    adds: {
      chip: dt("console.desktop.welcome.adds.chip"),
      title: dt("console.desktop.welcome.adds.title"),
      body: dt("console.desktop.welcome.adds.body"),
    },
    notifications: {
      chip: dt("console.desktop.welcome.notifications.chip"),
      title: dt("console.desktop.welcome.notifications.title"),
      body: dt("console.desktop.welcome.notifications.body"),
    },
    privacy: {
      chip: dt("console.desktop.welcome.privacy.chip"),
      title: dt("console.desktop.welcome.privacy.title"),
      body: dt("console.desktop.welcome.privacy.body"),
    },
    login: {
      chip: dt("console.desktop.welcome.login.chip"),
      title: dt("console.desktop.welcome.login.title"),
      body: dt("console.desktop.welcome.login.body"),
    },
  };

  const now = dt("console.desktop.welcome.notifications.now");
  const alerts = (
    [
      "console.desktop.welcome.notifications.alert.registration",
      "console.desktop.welcome.notifications.alert.payment",
      "console.desktop.welcome.notifications.alert.pickups",
    ] as const
  ).map((key) => <AlertSample key={key} title={dt(key)} when={now} />);

  const choices: { id: "necessary" | "improve"; title: string; body: string; art: SpotName }[] = [
    {
      id: "necessary",
      title: dt("console.desktop.welcome.privacy.necessary"),
      body: dt("console.desktop.welcome.privacy.necessaryBody"),
      art: "security",
    },
    {
      id: "improve",
      title: dt("console.desktop.welcome.privacy.improve"),
      body: dt("console.desktop.welcome.privacy.improveBody"),
      art: "preferences",
    },
  ];

  const switchRow = (label: string, on: boolean, change: (on: boolean) => void) => (
    <Switch className="w-full" isSelected={on} onChange={change}>
      <Switch.Content className="flex w-full items-center justify-between gap-4 rounded-xl bg-surface-secondary px-4 py-3">
        <Label className="type-body font-medium">{label}</Label>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );

  const bento: Record<Page, ReactNode> = {
    hello: (
      <div className="grid h-full grid-cols-2 grid-rows-2 gap-3">
        <BentoCard
          className="row-span-2"
          icon={Calendar}
          label={dt("console.desktop.welcome.hello.card.sessions")}
        >
          <SessionsSample />
          <Sample className="items-end justify-center">
            <SpotIllustration className="max-w-[220px]" name="primer-calendar" />
          </Sample>
        </BentoCard>
        <BentoCard icon={ListCheck} label={dt("console.desktop.welcome.hello.card.register")}>
          <Sample className="flex-col justify-center gap-2">
            {(["hello.present", "hello.present", "hello.late"] as const).map((key, i) => (
              <span key={i} className="flex items-center gap-2">
                <RoleAvatar
                  decorative
                  className="size-6 shrink-0"
                  name=""
                  role="athlete"
                  seed={`ath_welcome_${i}`}
                />
                <Bar className="flex-1" />
                <Chip color={key === "hello.late" ? "warning" : "success"} size="sm" variant="soft">
                  <Chip.Label>{dt(`console.desktop.welcome.${key}`)}</Chip.Label>
                </Chip>
              </span>
            ))}
          </Sample>
        </BentoCard>
        <BentoCard icon={CreditCard} label={dt("console.desktop.welcome.hello.card.collected")}>
          <Sample className="flex-col justify-end gap-2">
            <span className="bidi-ltr type-h2 text-start tabular-nums">
              {formatMoney(SAMPLE_COLLECTED, locale)}
            </span>
            <span className="flex items-end gap-1.5">
              {SAMPLE_BARS.map((h, i) => (
                <span
                  key={i}
                  className={clsx(
                    "flex-1 rounded-sm",
                    h,
                    i === SAMPLE_BARS.length - 2 ? "bg-accent" : "bg-surface-tertiary",
                  )}
                />
              ))}
            </span>
          </Sample>
        </BentoCard>
      </div>
    ),
    adds: (
      <div className="grid h-full grid-cols-2 grid-rows-2 gap-3">
        <BentoCard icon={Bell} label={dt("console.desktop.welcome.adds.card.alerts")}>
          <Sample className="items-center">{alerts[0]}</Sample>
        </BentoCard>
        <BentoCard icon={Calendar} label={dt("console.desktop.welcome.adds.card.window")}>
          <WindowSample />
        </BentoCard>
        <BentoCard icon={Printer} label={dt("console.desktop.welcome.adds.card.files")}>
          <Sample className="items-center">
            <div className="flex w-full flex-col gap-3 rounded-xl bg-surface-secondary p-3">
              <span className="bidi-ltr flex items-center gap-2 rounded-md border border-separator bg-surface px-2.5 py-1.5 type-caption font-medium">
                <ArrowDownToLine className="size-3.5 shrink-0 text-muted" />
                {SAMPLE_FILE}
              </span>
              <span className="flex items-center justify-end gap-2">
                <Chip size="sm" variant="tertiary">
                  <Chip.Label>{dt("console.desktop.welcome.adds.print")}</Chip.Label>
                </Chip>
                <Chip color="accent" size="sm" variant="primary">
                  <Chip.Label>{dt("console.desktop.welcome.adds.save")}</Chip.Label>
                </Chip>
              </span>
            </div>
          </Sample>
        </BentoCard>
        <BentoCard icon={LinkIcon} label={dt("console.desktop.welcome.adds.card.links")}>
          <Sample className="items-center">
            <div className="flex w-full flex-col gap-2.5 rounded-xl bg-surface-secondary p-3">
              <Bar className="w-3/4" />
              <Bar className="w-1/2" />
              <Chip className="self-start" color="accent" size="sm" variant="soft">
                <Chip.Label>{dt("console.desktop.welcome.adds.openInApp")}</Chip.Label>
              </Chip>
            </div>
          </Sample>
        </BentoCard>
      </div>
    ),
    notifications: (
      <div className="flex h-full flex-col justify-center gap-3">
        <Sample className="flex-none flex-col gap-3 rounded-2xl border border-separator bg-surface p-4">
          {alerts}
        </Sample>
        {blocked ? (
          <div
            className="flex flex-col items-start gap-3 rounded-2xl border border-separator bg-surface p-4"
            role="status"
          >
            <p className="type-body text-pretty">
              {dt(
                blocked === "denied"
                  ? "console.desktop.welcome.notifications.denied"
                  : "console.desktop.welcome.notifications.unavailable",
              )}
            </p>
            {/* Only when the person refused: the app is then listed in the OS's settings. */}
            {blocked === "denied" ? (
              <Button variant="secondary" onPress={() => void openDesktopNotificationSettings()}>
                {dt("console.desktop.welcome.notifications.openSettings")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    ),
    privacy: (
      <RadioGroup
        aria-label={dt("console.desktop.welcome.privacy.group")}
        className="grid h-full grid-cols-2 gap-3"
        orientation="horizontal"
        value={choice}
        variant="secondary"
        onChange={(v) => setChoice(v === "improve" ? "improve" : "necessary")}
      >
        {choices.map((c) => (
          <Radio key={c.id} className="mt-0! min-w-0" value={c.id}>
            <Radio.Content className="flex h-full w-full cursor-pointer flex-col gap-3 rounded-2xl border border-separator bg-surface p-4 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-mark data-[selected=true]:bg-accent-soft/40">
              <span aria-hidden className="grid flex-1 place-items-center">
                <SpotIllustration className="max-w-[200px]" name={c.art} />
              </span>
              <span className="flex items-center gap-2">
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <span className="type-body font-semibold">{c.title}</span>
              </span>
              <span className="type-small text-pretty text-muted">{c.body}</span>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
    ),
    login: (
      <div className="flex h-full flex-col justify-center gap-3">
        <div className="flex flex-col gap-2 rounded-2xl border border-separator bg-surface p-4">
          {switchRow(dt("console.desktop.welcome.login.openAtLogin"), atLogin, (on) => {
            setAtLogin(on);
            setLoginFailed(false);
            void setDesktopOpensAtLogin(on).then((r) => {
              setAtLogin(r.enabled);
              setLoginFailed(r.failed);
            });
          })}
          {loginFailed ? (
            <p className="px-1 type-small text-pretty text-muted" role="status">
              {dt("console.desktop.welcome.login.failed")}
            </p>
          ) : null}
          {switchRow(
            dt(
              platform === "mac"
                ? "console.desktop.welcome.login.menuBar"
                : "console.desktop.welcome.login.tray",
            ),
            prefs.tray,
            (on) => changePrefs({ tray: on }),
          )}
          {switchRow(
            dt(
              platform === "mac"
                ? "console.desktop.welcome.login.dockBadge"
                : "console.desktop.welcome.login.taskbarBadge",
            ),
            prefs.badge,
            (on) => changePrefs({ badge: on }),
          )}
        </div>
      </div>
    ),
  };

  return (
    <main
      aria-label={dt("console.desktop.welcome.label")}
      className="relative isolate flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground"
    >
      <div
        aria-hidden
        className="brand-pattern-programme-field pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_55%)]"
      />
      <header
        className="titlebar-pad-lights flex h-16 shrink-0 items-center justify-between gap-4 px-6"
        data-tauri-drag-region
      >
        <div className="size-9">
          {index > 0 ? (
            <Button
              isIconOnly
              aria-label={dt("console.desktop.welcome.back")}
              className="rounded-full"
              size="sm"
              variant="secondary"
              onPress={() => {
                setHeld(true);
                setIndex((i) => i - 1);
              }}
            >
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          ) : null}
        </div>
        {last ? null : (
          <Button className="text-muted" size="sm" variant="ghost" onPress={finishWelcome}>
            {dt("console.desktop.welcome.skip")}
          </Button>
        )}
      </header>

      <motion.div
        key={page}
        animate={{ opacity: 1, y: 0 }}
        className="grid min-h-0 flex-1 grid-cols-1 items-center gap-8 px-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:gap-14 min-[900px]:px-14"
        initial={reduced ? false : { opacity: 0, y: 8 }}
        transition={{ duration: reduced ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] }}
        onBlur={() => setHeld(false)}
        onFocus={(e) => {
          // The heading takes focus by itself on every page; that is not the person's doing.
          if (e.target !== heading.current) setHeld(true);
        }}
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
      >
        <section className="flex min-w-0 flex-col items-start gap-5">
          <Chip color="accent" size="md" variant="soft">
            <Chip.Label>{copy[page].chip}</Chip.Label>
          </Chip>
          <h1
            ref={heading}
            className="max-w-[17ch] type-display text-balance outline-none"
            tabIndex={-1}
          >
            {copy[page].title}
          </h1>
          <p className="max-w-[42ch] type-body-lg text-pretty text-muted">{copy[page].body}</p>
        </section>
        <div className="h-full max-h-[30rem] min-h-0 py-2 max-[899px]:max-h-[18rem] [@media(max-height:640px)]:max-h-[21rem]">
          {bento[page]}
        </div>
      </motion.div>

      <footer className="grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6">
        <span />
        <ol
          aria-label={dt("console.desktop.welcome.progress", {
            current: index + 1,
            total: PAGES.length,
          })}
          className="flex items-center justify-center gap-1.5"
        >
          {PAGES.map((id, i) => (
            <li
              key={id}
              aria-current={i === index ? "step" : undefined}
              className={clsx(
                "relative h-1 overflow-hidden rounded-full transition-[width] duration-200 motion-reduce:transition-none",
                i === index ? "w-10" : "w-4",
                i < index ? "bg-accent/50" : i === index && !auto ? "bg-accent" : "bg-default",
              )}
            >
              {i === index && auto ? (
                // The dash fills over the six seconds; its end is what moves the page on.
                <span
                  key={`${page}-fill`}
                  className="absolute inset-0 origin-left animate-[welcome-dash_6s_linear_forwards] bg-accent rtl:origin-right"
                  style={{
                    animationDuration: `${AUTO_MS}ms`,
                    animationPlayState: held ? "paused" : "running",
                  }}
                  onAnimationEnd={next}
                />
              ) : null}
            </li>
          ))}
        </ol>
        <div className="flex items-center justify-end gap-3">
          {page === "notifications" && !blocked ? (
            <>
              <Button variant="ghost" onPress={next}>
                {dt("console.desktop.welcome.notifications.notNow")}
              </Button>
              <Button
                isDisabled={asking}
                variant="primary"
                onPress={() => void allowNotifications()}
              >
                {dt("console.desktop.welcome.notifications.allow")}
                <ReturnHint />
              </Button>
            </>
          ) : (
            <Button
              isDisabled={page === "privacy" && !choice}
              variant="primary"
              onPress={() => primary?.()}
            >
              {last ? dt("console.desktop.welcome.done") : dt("console.desktop.welcome.continue")}
              <ReturnHint />
            </Button>
          )}
        </div>
      </footer>
    </main>
  );
}
