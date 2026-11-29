import { useConsent, useTrack } from "@academorix/analytics/react";
import { formatMoney, money } from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CircleCheckFill,
  CreditCard,
  Link as LinkIcon,
  ListCheck,
  Printer,
} from "@gravity-ui/icons";
import { Button, Chip, Label, Radio, RadioGroup, Switch } from "@heroui/react";
import { clsx } from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  useCallback,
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
  desktopNotificationState,
  desktopOpensAtLogin,
  desktopPlatform,
  desktopShellPrefs,
  openDesktopNotificationSettings,
  setDesktopOpensAtLogin,
  setDesktopShellPrefs,
  type ShellPrefs,
} from "@/lib/desktop";
import { invokeShell } from "@/lib/desktop-env";
import { finishWelcome, onWelcomeEnd } from "@/lib/desktop-welcome";
import { useDesktopT, type DesktopKey, type DesktopT } from "@/lib/desktop-i18n";
import {
  NOTIFY_START,
  notifyView,
  onAnswer,
  onOsState,
  type NotifyModel,
} from "@/lib/desktop-welcome-model";
import { useI18n } from "@/lib/i18n";
import {
  openingSchedule,
  openingState,
  startOpening,
  type OpeningClock,
  type OpeningState,
} from "@/lib/opening-audio";

/*
 * The desktop app's first-run welcome (docs/standards/ui.md, "First-run welcome"), shown once
 * per install, before sign-in, only in the desktop app, over the app's own default window.
 *
 * A short brand opening, under three seconds and with its sound (the sport pictograms cut
 * quickly, then gather into the Academorix mark; ACA-2835) leads into five pages with one composition: the idea on the start side (a
 * chip, a display heading, one or two sentences) and a bento of cards on the end side that
 * show the real thing with small samples. Back is a round icon button at the top start from
 * page two, Skip is quiet text at the top end, the progress dashes sit at the bottom centre
 * and the primary action, with its Return hint, at the bottom end.
 *
 * Motion is restrained and has a job: a page slides in the reading direction, its pieces
 * enter in sequence, and each sample does the one thing it shows (a figure counts up, an
 * alert arrives, a badge appears). Transform and opacity only; none under reduced motion.
 *
 * Pages one and two move on by themselves after six seconds (the active dash fills; paused on
 * hover or focus; never under reduced motion). A page that asks for a decision never does.
 * Nothing is asked up front except what a page explains: notifications (a button, with "Not
 * now"; the page always shows what the system says now), the analytics choice (two equal
 * cards, none preselected) and how the app starts. Camera, microphone and location are never
 * asked here.
 */

const PAGES = ["hello", "adds", "notifications", "privacy", "login"] as const;
type Page = (typeof PAGES)[number];
/** Pages that only tell: they may advance by themselves. */
const AUTO: readonly Page[] = ["hello", "adds"];
const AUTO_MS = 6000;
const EASE = [0.22, 1, 0.36, 1] as const;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Platform = ReturnType<typeof desktopPlatform>;

/**
 * The opening's sound, on the first run only (the opening itself never plays again): a quiet
 * tick on each pictogram cut, then the approved recording's strike the instant the mark lands
 * (`lib/opening-audio.ts`: one schedule drives the picture and the sound). It follows the
 * computer's volume and is silent when the computer is muted; it does not play under reduced
 * motion, or when "Play sounds" is off in Preferences (on by default).
 *
 * The recording is `src/desktop-assets/opening.m4a` / `opening.ogg` (the first one this webview
 * can play is used). Without them the glob below matches nothing and only the ticks sound.
 */
const OPENING_SOUNDS = import.meta.glob<string>("../../desktop-assets/opening.{m4a,ogg}", {
  query: "?url",
  import: "default",
});

/** The landing recording's URL, or null when no file is there or this webview plays neither. */
async function openingSound(): Promise<string | null> {
  const probe = document.createElement("audio");
  const playable = (path: string) =>
    probe.canPlayType(path.endsWith(".ogg") ? 'audio/ogg; codecs="opus"' : "audio/mp4") !== "";
  const path = Object.keys(OPENING_SOUNDS)
    .sort() // m4a before ogg
    .find(playable);
  return path ? ((await OPENING_SOUNDS[path]?.()) ?? null) : null;
}

/** Sample values that are data, not copy (never translated). */
const SAMPLE_FILE = "invoices.csv";
const SAMPLE_TIMES = ["16:00", "17:30", "19:00"] as const;
const SAMPLE_COLLECTED = 1_245_000;
const SAMPLE_CURRENCY = "AED";
const SAMPLE_BARS = [0.35, 0.6, 0.45, 0.85, 0.7, 1, 0.75] as const;
const APP_NAME = "Academorix";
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

const OPENING = openingSchedule(SPORTS.length);
const REDUCED_HOLD_MS = 1500;
const RING_RADIUS = 128;

/**
 * The opening, under three seconds: each sport's pictogram for a quickening beat, then all of
 * them on a ring that closes into the Academorix mark, which rests before page one. What is on
 * screen is a pure function of the opening's clock (`openingState`), and that clock is the
 * audio clock whenever there is sound, so a tick is heard as its cut is seen. Until the clock
 * starts the first pictogram simply stands there. Any key or click skips it. Under reduced
 * motion it is the mark alone, faded in, silent.
 *
 * Screen readers hear "Welcome to Academorix" (a polite status, filled a beat after the opening
 * mounts so it is announced), and Skip is the first focus (ACA-2835).
 */
function Opening({
  onDone,
  hint,
  skipLabel,
  announce,
}: {
  onDone: () => void;
  hint: string;
  skipLabel: string;
  announce: string;
}) {
  const reduced = useReducedMotion() ?? false;
  const [state, setState] = useState<OpeningState>({ phase: "cut", index: 0 });
  const [announced, setAnnounced] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (reduced) {
      const id = window.setTimeout(() => done.current(), REDUCED_HOLD_MS);
      return () => window.clearTimeout(id);
    }
    let live = true;
    let raf = 0;
    let clock: OpeningClock | null = null;
    void (async () => {
      // "Play sounds" and the recording's address first, then the clock: the picture does not
      // move until sound can (or it is clear there will be none).
      const [prefs, url] = await Promise.all([desktopShellPrefs(), openingSound()]);
      if (!live) return;
      const started = await startOpening(OPENING, {
        sound: prefs.sounds !== false,
        hitUrl: url,
        platform: desktopPlatform() === "mac" ? "mac" : "other",
        // Staging / debug builds only: the shell passes ACADEMORIX_OPENING_AV_OFFSET_MS.
        offsetMs: (globalThis as { __ACADEMORIX_OPENING_AV_OFFSET_MS__?: number })
          .__ACADEMORIX_OPENING_AV_OFFSET_MS__,
        // Once per opening, into the app's log: what the webview reported and what was used.
        report: (timing) => void invokeShell("desktop_log_opening", { ...timing }),
      });
      if (!live) return started.close();
      clock = started;
      let last = "";
      const step = () => {
        const next = openingState(OPENING, started.elapsed());
        if (next.phase === "done") return done.current();
        // The gather moves every frame; a cut or the rest only when it changes.
        const key = next.phase === "cut" ? `cut${next.index}` : next.phase;
        if (next.phase === "gather" || key !== last) setState(next);
        last = key;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    })();
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      clock?.close();
    };
  }, [reduced]);

  useEffect(() => {
    const skip = () => done.current();
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    return () => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, []);

  // A live region announces only a change: it mounts empty and is filled a beat later.
  useEffect(() => {
    const id = window.setTimeout(() => setAnnounced(true), 150);
    return () => window.clearTimeout(id);
  }, []);

  // How far the ring has closed and the mark has come in (both 1 once it rests).
  const ring = state.phase === "gather" ? state.ring : 1;
  const mark = state.phase === "gather" ? state.mark : 1;
  return (
    <div className="relative grid h-full place-items-center overflow-hidden">
      <p className="sr-only" role="status">
        {announced ? announce : ""}
      </p>
      <div
        className="titlebar-pad-lights absolute inset-x-0 top-0 flex h-16 items-center justify-end px-6"
        data-tauri-drag-region
      >
        <Button
          autoFocus
          className="text-muted"
          size="sm"
          variant="ghost"
          onPress={() => done.current()}
        >
          {skipLabel}
        </Button>
      </div>
      <div aria-hidden className="relative grid size-72 place-items-center">
        {reduced ? (
          <motion.span
            animate={{ opacity: 1 }}
            className="text-mark"
            initial={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
          >
            <Pictogram name="symbol" size={112} />
          </motion.span>
        ) : state.phase === "cut" ? (
          <span key={state.index} className="text-foreground">
            <Pictogram name={SPORTS[state.index]!} size={112} />
          </span>
        ) : (
          <>
            {state.phase === "gather"
              ? SPORTS.map((name, i) => {
                  const angle = (i / SPORTS.length) * Math.PI * 2;
                  const out = (1 - ring) * RING_RADIUS;
                  return (
                    <span
                      key={name}
                      className="absolute text-muted will-change-transform"
                      style={{
                        opacity: 1 - ring,
                        transform: `translate(${Math.cos(angle) * out}px, ${Math.sin(angle) * out}px) scale(${1 - 0.6 * ring})`,
                      }}
                    >
                      <Pictogram name={name} size={32} />
                    </span>
                  );
                })
              : null}
            <span
              className="text-mark will-change-transform"
              style={{ opacity: mark, transform: `scale(${0.6 + 0.4 * mark})` }}
            >
              <Pictogram name="symbol" size={112} />
            </span>
          </>
        )}
      </div>
      <p aria-hidden className="absolute inset-x-0 bottom-8 text-center type-caption text-muted">
        {hint}
      </p>
    </div>
  );
}

// --- motion pieces -------------------------------------------------------------------------------

/** A piece of a page entering in its turn (`order` × 70 ms); still under reduced motion. */
function Enter({
  order,
  className,
  children,
}: {
  order: number;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion() ?? false;
  if (reduced) return <div className={className}>{children}</div>;
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className={className}
      initial={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.32, delay: 0.08 + order * 0.07, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Counts 0 → `to` over `ms` after `delay`; the final value at once under reduced motion. */
function useCountUp(to: number, ms: number, delay: number): number {
  const reduced = useReducedMotion() ?? false;
  const [value, setValue] = useState(reduced ? to : 0);
  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now + delay;
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms, delay, reduced]);
  return value;
}

/** 1, 2 … `to`, one step every `everyMs` after `delay`; `to` at once under reduced motion. */
function useSteps(to: number, everyMs: number, delay: number): number {
  const reduced = useReducedMotion() ?? false;
  const [step, setStep] = useState(reduced ? to : 0);
  useEffect(() => {
    if (reduced || step >= to) return;
    const id = window.setTimeout(() => setStep((s) => s + 1), step === 0 ? delay : everyMs);
    return () => window.clearTimeout(id);
  }, [step, to, everyMs, delay, reduced]);
  return step;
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
        "flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-separator bg-surface p-4",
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

/** The app's icon as the desktop draws it: the mark on the accent tile. */
function AppIcon({ className, size = 20 }: { className?: string; size?: number }) {
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center bg-accent text-accent-foreground",
        className,
      )}
    >
      <Pictogram name="symbol" size={size} />
    </span>
  );
}

/**
 * A native alert as this computer shows one, never with a name. macOS: a rounded translucent
 * card with the app icon, the app name and the time on one line, then the title and one line.
 * Windows: a squarer toast with the app name in its header.
 */
function AlertSample({
  title,
  body,
  when,
  platform,
}: {
  title: string;
  body: string;
  when: string;
  platform: Platform;
}) {
  if (platform === "mac")
    return (
      <div className="flex w-full items-start gap-3 rounded-2xl border border-separator bg-surface-secondary p-3 shadow-lg shadow-black/10">
        <AppIcon className="size-9 rounded-lg" />
        <span className="min-w-0 flex-1 text-start">
          <span className="flex items-baseline justify-between gap-3">
            <span className="bidi-ltr type-caption font-semibold text-muted uppercase">
              {APP_NAME}
            </span>
            <span className="shrink-0 type-caption text-muted">{when}</span>
          </span>
          <span className="block truncate type-small font-semibold">{title}</span>
          <span className="block truncate type-small text-muted">{body}</span>
        </span>
      </div>
    );
  return (
    <div className="flex w-full flex-col gap-2 rounded-md border border-separator bg-surface-secondary p-3 shadow-lg shadow-black/10">
      <span className="flex items-center gap-2">
        <AppIcon className="size-4 rounded-sm" size={10} />
        <span className="bidi-ltr type-caption text-muted">{APP_NAME}</span>
        <span className="ms-auto type-caption text-muted">{when}</span>
      </span>
      <span className="block truncate text-start type-small font-semibold">{title}</span>
      <span className="block truncate text-start type-small text-muted">{body}</span>
    </div>
  );
}

/** The day's sessions: a time, a sport, a bar; the rows tick in one by one. */
function SessionsSample() {
  return (
    <Sample className="flex-col justify-center gap-2.5">
      {SAMPLE_TIMES.map((time, i) => (
        <Enter key={time} className="flex items-center gap-3" order={3 + i}>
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
        </Enter>
      ))}
    </Sample>
  );
}

/** The week's figure counts up while its bars grow. */
function CollectedSample({ locale }: { locale: string }) {
  const reduced = useReducedMotion() ?? false;
  const amount = useCountUp(SAMPLE_COLLECTED, 900, 500);
  return (
    <Sample className="flex-col justify-end gap-3">
      <span className="bidi-ltr text-start type-h2 tabular-nums">
        {formatMoney(money(amount - (amount % 100), SAMPLE_CURRENCY), locale)}
      </span>
      <span className="flex h-12 items-end gap-1.5">
        {SAMPLE_BARS.map((h, i) => (
          <motion.span
            key={i}
            animate={{ scaleY: 1 }}
            className={clsx(
              "flex-1 origin-bottom rounded-sm",
              i === SAMPLE_BARS.length - 2 ? "bg-accent" : "bg-surface-tertiary",
            )}
            initial={{ scaleY: reduced ? 1 : 0 }}
            style={{ height: `${h * 100}%` }}
            transition={{ duration: reduced ? 0 : 0.4, delay: 0.5 + i * 0.06, ease: EASE }}
          />
        ))}
      </span>
    </Sample>
  );
}

/** A small window with the day in it; one row lights up, as when a session is picked. */
function WindowSample() {
  const reduced = useReducedMotion() ?? false;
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
              <span className="relative h-4 flex-1 overflow-hidden rounded-sm bg-surface-tertiary">
                {i === 1 ? (
                  <motion.span
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 bg-accent-soft"
                    initial={{ opacity: reduced ? 1 : 0 }}
                    transition={{ duration: reduced ? 0 : 0.4, delay: 0.9 }}
                  />
                ) : null}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Sample>
  );
}

/** The app icon with its unread badge, as the Dock (or the taskbar) shows it. */
function BadgeSample({ count, platform }: { count: number; platform: Platform }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <span className="relative grid size-14 place-items-center">
      <AppIcon
        className={clsx("size-14", platform === "mac" ? "rounded-xl" : "rounded-md")}
        size={28}
      />
      <AnimatePresence>
        {count > 0 ? (
          <motion.span
            key="badge"
            animate={{ scale: 1, opacity: 1 }}
            className="bidi-ltr absolute -end-2 -top-2 grid size-6 place-items-center rounded-full bg-danger type-caption font-bold text-danger-foreground tabular-nums"
            exit={{ scale: reduced ? 1 : 0.4, opacity: 0 }}
            initial={{ scale: reduced ? 1 : 0.4, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.22, ease: EASE }}
          >
            {count}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

// --- the start-up page's previews ------------------------------------------------------------------

/** The login item as the system lists it (Login Items on macOS, Startup apps on Windows). */
function LoginItemPreview({ on, title }: { on: boolean; title: string }) {
  return (
    <Sample className="flex-col gap-1.5">
      <span className="type-caption text-muted">{title}</span>
      <span
        className={clsx(
          "flex items-center gap-2 rounded-md bg-surface px-2 py-1.5 transition-opacity duration-200 motion-reduce:transition-none",
          on ? "opacity-100" : "opacity-35",
        )}
      >
        <AppIcon className="size-5 rounded-sm" size={11} />
        <span className="bidi-ltr type-caption font-medium">{APP_NAME}</span>
        <span
          className={clsx(
            "ms-auto h-3 w-5 rounded-full transition-colors duration-200 motion-reduce:transition-none",
            on ? "bg-accent" : "bg-surface-tertiary",
          )}
        />
      </span>
    </Sample>
  );
}

/** A miniature menu bar (system tray on Windows) with the app's icon and its opened menu. */
function TrayPreview({ on }: { on: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <Sample className="flex-col items-end gap-1">
      <span className="flex h-5 w-full items-center justify-end gap-2 rounded-sm bg-surface px-2">
        <AnimatePresence initial={false}>
          {on ? (
            <motion.span
              key="icon"
              animate={{ opacity: 1, scale: 1 }}
              className="text-foreground"
              exit={{ opacity: 0, scale: reduced ? 1 : 0.5 }}
              initial={{ opacity: 0, scale: reduced ? 1 : 0.5 }}
              transition={{ duration: reduced ? 0 : 0.2, ease: EASE }}
            >
              <Pictogram name="symbol" size={11} />
            </motion.span>
          ) : null}
        </AnimatePresence>
        <span className="h-1.5 w-3 rounded-full bg-surface-tertiary" />
        <span className="h-1.5 w-5 rounded-full bg-surface-tertiary" />
      </span>
      <AnimatePresence initial={false}>
        {on ? (
          <motion.span
            key="menu"
            animate={{ opacity: 1, y: 0 }}
            className="me-6 flex w-24 flex-col gap-1.5 rounded-md bg-surface p-2 shadow-md shadow-black/10"
            exit={{ opacity: 0, y: reduced ? 0 : -4 }}
            initial={{ opacity: 0, y: reduced ? 0 : -4 }}
            transition={{ duration: reduced ? 0 : 0.2, ease: EASE }}
          >
            <Bar className="w-full" />
            <Bar className="w-3/4" />
            <Bar className="w-1/2" />
          </motion.span>
        ) : (
          <span key="none" className="h-[2.375rem]" />
        )}
      </AnimatePresence>
    </Sample>
  );
}

// --- the welcome ----------------------------------------------------------------------------------

function ReturnHint() {
  return (
    <span aria-hidden className="ms-1">
      <ShortcutKbd always shortcut={{ key: "Enter" }} />
    </span>
  );
}

/** A start-up switch with its live preview beside it. */
function SwitchRow({
  label,
  on,
  onChange,
  note,
  children,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-4 rounded-xl bg-surface-secondary px-4 py-3">
      <div className="min-w-0 space-y-1">
        <Switch isSelected={on} onChange={onChange}>
          <Switch.Content className="flex items-center gap-3">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="type-body font-medium">{label}</Label>
          </Switch.Content>
        </Switch>
        {note ? (
          <p className="type-small text-pretty text-muted" role="status">
            {note}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

const PRIVACY: readonly {
  id: "necessary" | "improve";
  title: DesktopKey;
  body: DesktopKey;
  includes: readonly DesktopKey[];
  art: SpotName;
}[] = [
  {
    id: "necessary",
    title: "console.desktop.welcome.privacy.necessary",
    body: "console.desktop.welcome.privacy.necessaryBody",
    includes: [
      "console.desktop.welcome.privacy.necessaryIncludes1",
      "console.desktop.welcome.privacy.necessaryIncludes2",
    ],
    art: "security",
  },
  {
    id: "improve",
    title: "console.desktop.welcome.privacy.improve",
    body: "console.desktop.welcome.privacy.improveBody",
    includes: [
      "console.desktop.welcome.privacy.improveIncludes1",
      "console.desktop.welcome.privacy.improveIncludes2",
      "console.desktop.welcome.privacy.improveIncludes3",
    ],
    art: "preferences",
  },
];

const ALERTS: readonly { title: DesktopKey; body: DesktopKey }[] = [
  {
    title: "console.desktop.welcome.notifications.alert.registration",
    body: "console.desktop.welcome.notifications.alert.registrationBody",
  },
  {
    title: "console.desktop.welcome.notifications.alert.payment",
    body: "console.desktop.welcome.notifications.alert.paymentBody",
  },
  {
    title: "console.desktop.welcome.notifications.alert.pickups",
    body: "console.desktop.welcome.notifications.alert.pickupsBody",
  },
];

/** Page three's samples: the alerts arrive one after another while the badge counts them. */
function AlertsStack({ dt, platform }: { dt: DesktopT; platform: Platform }) {
  const reduced = useReducedMotion() ?? false;
  const arrived = useSteps(ALERTS.length, 550, 500);
  const now = dt("console.desktop.welcome.notifications.now");
  return (
    <Sample className="flex-none items-center gap-5 rounded-2xl border border-separator bg-surface p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {ALERTS.map((a, i) => (
          <motion.div
            key={a.title}
            animate={
              i < arrived ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: -14, scale: 0.97 }
            }
            initial={reduced ? false : { opacity: 0, y: -14, scale: 0.97 }}
            transition={{ duration: reduced ? 0 : 0.34, ease: EASE }}
          >
            <AlertSample body={dt(a.body)} platform={platform} title={dt(a.title)} when={now} />
          </motion.div>
        ))}
      </div>
      <BadgeSample count={arrived} platform={platform} />
    </Sample>
  );
}

/** The welcome itself; loaded only when it is due (`desktop-welcome-gate.tsx`). */
export default function DesktopWelcome() {
  const { locale, dir } = useI18n();
  const dt = useDesktopT();
  const consent = useConsent();
  const reduced = useReducedMotion() ?? false;
  const platform = desktopPlatform();
  const rtl = dir === "rtl";
  const [opening, setOpening] = useState(true);
  const [index, setIndex] = useState(0);
  // +1 forwards, -1 back: which way the page slides.
  const [way, setWay] = useState(1);
  const [held, setHeld] = useState(false);
  const [asking, setAsking] = useState(false);
  const [notify, setNotify] = useState<NotifyModel>(NOTIFY_START);
  const [choice, setChoice] = useState<"necessary" | "improve" | null>(null);
  const [atLogin, setAtLogin] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const [prefs, setPrefs] = useState<ShellPrefs>({ tray: true, badge: true });
  const page: Page = PAGES[index]!;
  const last = index === PAGES.length - 1;
  const heading = useRef<HTMLHeadingElement>(null);
  const view = notifyView(notify);

  // The catalogued events (ACA-2835): finished (`welcome_seen`) or skipped / a link won
  // (`welcome_skipped`), with how long it was shown and where it ended (0 = the opening). Enums
  // and numbers only; sent only once the person has allowed measurement.
  const track = useTrack();
  const [startedAt] = useState(() => Date.now());
  const step = useRef(0);
  useEffect(() => {
    step.current = opening ? 0 : index + 1;
  }, [opening, index]);
  useEffect(
    () =>
      onWelcomeEnd((how) => {
        const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        if (how === "finished") track("welcome_seen", { surface: "desktop", seconds });
        else
          track("welcome_skipped", {
            surface: "desktop",
            method: how === "link" ? "link" : "skip",
            step: step.current,
            seconds,
          });
      }),
    [track, startedAt],
  );

  // Each page starts at its heading, so a screen reader announces the new idea.
  useEffect(() => {
    if (!opening) heading.current?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new page is the trigger: focus its heading
  }, [index, opening]);
  // What this computer already has (a reinstall may find the login item on).
  useEffect(() => {
    void desktopOpensAtLogin().then(setAtLogin);
    void desktopShellPrefs().then(setPrefs);
  }, []);

  // Notifications: what the system says now. Read on entering the page and whenever the
  // window regains the focus (the person may have been in System Settings), never remembered.
  const lookAtNotifications = useCallback(() => {
    void desktopNotificationState().then((os) => setNotify((m) => onOsState(m, os)));
  }, []);
  useEffect(() => {
    if (page === "notifications") lookAtNotifications();
  }, [page, lookAtNotifications]);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") lookAtNotifications();
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [lookAtNotifications]);

  const go = (to: number) => {
    setHeld(false);
    setWay(to > index ? 1 : -1);
    setIndex(to);
  };
  const next = () => (last ? finishWelcome("finished") : go(index + 1));
  const allowNotifications = async () => {
    setAsking(true);
    // Electron shows this at once, so the OS asks now; it names no one (PII table).
    const answer = await allowDesktopNotifications({
      title: dt("console.desktop.welcome.notifications.on"),
      body: dt("console.desktop.welcome.notifications.body"),
    });
    setAsking(false);
    // The page shows the answer (already on simply confirms); the person presses Continue.
    setNotify((m) => onAnswer(m, answer));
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
    page === "notifications" && view === "ask"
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

  const bento: Record<Page, ReactNode> = {
    hello: (
      <div className="grid h-full grid-cols-2 grid-rows-2 gap-3">
        <Enter className="row-span-2 min-h-0" order={2}>
          <BentoCard icon={Calendar} label={dt("console.desktop.welcome.hello.card.sessions")}>
            <SessionsSample />
            <Sample className="items-end justify-center">
              <SpotIllustration className="max-w-[220px]" name="primer-calendar" />
            </Sample>
          </BentoCard>
        </Enter>
        <Enter className="min-h-0" order={3}>
          <BentoCard icon={ListCheck} label={dt("console.desktop.welcome.hello.card.register")}>
            <Sample className="flex-col justify-center gap-2">
              {(["hello.present", "hello.present", "hello.late"] as const).map((key, i) => (
                <Enter key={i} className="flex items-center gap-2" order={5 + i * 2}>
                  <RoleAvatar
                    decorative
                    className="size-6 shrink-0"
                    name=""
                    role="athlete"
                    seed={`ath_welcome_${i}`}
                  />
                  <Bar className="flex-1" />
                  <Chip
                    color={key === "hello.late" ? "warning" : "success"}
                    size="sm"
                    variant="soft"
                  >
                    <Chip.Label>{dt(`console.desktop.welcome.${key}`)}</Chip.Label>
                  </Chip>
                </Enter>
              ))}
            </Sample>
          </BentoCard>
        </Enter>
        <Enter className="min-h-0" order={4}>
          <BentoCard icon={CreditCard} label={dt("console.desktop.welcome.hello.card.collected")}>
            <CollectedSample locale={locale} />
          </BentoCard>
        </Enter>
      </div>
    ),
    adds: (
      <div className="grid h-full grid-cols-2 grid-rows-2 gap-3">
        <Enter className="min-h-0" order={2}>
          <BentoCard icon={Bell} label={dt("console.desktop.welcome.adds.card.alerts")}>
            <Sample className="items-center">
              {/* Slides in from the end side, as a real alert does. */}
              <motion.div
                animate={{ opacity: 1, x: 0 }}
                className="w-full"
                initial={reduced ? false : { opacity: 0, x: rtl ? -36 : 36 }}
                transition={{ duration: 0.36, delay: 0.6, ease: EASE }}
              >
                <AlertSample
                  body={dt(ALERTS[0]!.body)}
                  platform={platform}
                  title={dt(ALERTS[0]!.title)}
                  when={dt("console.desktop.welcome.notifications.now")}
                />
              </motion.div>
            </Sample>
          </BentoCard>
        </Enter>
        <Enter className="min-h-0" order={3}>
          <BentoCard icon={Calendar} label={dt("console.desktop.welcome.adds.card.window")}>
            <WindowSample />
          </BentoCard>
        </Enter>
        <Enter className="min-h-0" order={4}>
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
                  {/* The Save button is pressed once. */}
                  <motion.span
                    animate={reduced ? undefined : { scale: [1, 0.9, 1] }}
                    transition={{ duration: 0.3, delay: 1.3, ease: EASE }}
                  >
                    <Chip color="accent" size="sm" variant="primary">
                      <Chip.Label>{dt("console.desktop.welcome.adds.save")}</Chip.Label>
                    </Chip>
                  </motion.span>
                </span>
              </div>
            </Sample>
          </BentoCard>
        </Enter>
        <Enter className="min-h-0" order={5}>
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
        </Enter>
      </div>
    ),
    notifications: (
      <div className="flex h-full flex-col justify-center gap-3">
        <Enter order={2}>
          <AlertsStack dt={dt} platform={platform} />
        </Enter>
        {view === "ask" ? null : (
          <div
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-separator bg-surface p-4"
            role="status"
          >
            {view === "on" ? (
              <>
                <CircleCheckFill aria-hidden className="size-5 shrink-0 text-success" />
                <p className="type-body font-medium">
                  {dt("console.desktop.welcome.notifications.on")}
                </p>
              </>
            ) : (
              <p className="min-w-0 flex-1 type-body text-pretty">
                {dt(
                  view === "denied"
                    ? "console.desktop.welcome.notifications.denied"
                    : "console.desktop.welcome.notifications.unavailable",
                )}
              </p>
            )}
            {/* Only when the person refused: the app is then listed in the OS's settings. */}
            {view === "denied" ? (
              <Button variant="secondary" onPress={() => void openDesktopNotificationSettings()}>
                {dt("console.desktop.welcome.notifications.openSettings")}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    ),
    privacy: (
      <div className="flex h-full flex-col justify-center gap-3">
        <RadioGroup
          aria-label={dt("console.desktop.welcome.privacy.group")}
          className="flex flex-col gap-3"
          value={choice}
          variant="secondary"
          onChange={(v) => setChoice(v === "improve" ? "improve" : "necessary")}
        >
          {PRIVACY.map((c, i) => (
            <Enter key={c.id} order={2 + i}>
              <Radio className="mt-0! w-full min-w-0" value={c.id}>
                <Radio.Content className="grid w-full cursor-pointer grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-5 rounded-2xl border border-separator bg-surface p-4 transition-colors duration-200 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft motion-reduce:transition-none">
                  <span aria-hidden className="grid place-items-center">
                    <SpotIllustration name={c.art} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-2">
                    <span className="flex items-center gap-2">
                      <Radio.Control>
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="type-body font-semibold">{dt(c.title)}</span>
                    </span>
                    <span className="type-small text-pretty text-muted">{dt(c.body)}</span>
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      {c.includes.map((key) => (
                        <span key={key} className="flex items-center gap-1.5 type-small">
                          <Check aria-hidden className="size-3.5 shrink-0 text-success" />
                          {dt(key)}
                        </span>
                      ))}
                    </span>
                  </span>
                </Radio.Content>
              </Radio>
            </Enter>
          ))}
        </RadioGroup>
        <Enter order={4}>
          <p className="px-1 type-small text-pretty text-muted">
            {dt("console.desktop.welcome.privacy.ai")}
          </p>
        </Enter>
      </div>
    ),
    login: (
      <div className="flex h-full flex-col justify-center gap-3">
        <Enter order={2}>
          <SwitchRow
            label={dt("console.desktop.welcome.login.openAtLogin")}
            note={loginFailed ? dt("console.desktop.welcome.login.failed") : null}
            on={atLogin}
            onChange={(on) => {
              setAtLogin(on);
              setLoginFailed(false);
              void setDesktopOpensAtLogin(on).then((r) => {
                setAtLogin(r.enabled);
                setLoginFailed(r.failed);
              });
            }}
          >
            <LoginItemPreview
              on={atLogin}
              title={dt(
                platform === "mac"
                  ? "console.desktop.welcome.login.loginItems"
                  : "console.desktop.welcome.login.startupApps",
              )}
            />
          </SwitchRow>
        </Enter>
        <Enter order={3}>
          <SwitchRow
            label={dt(
              platform === "mac"
                ? "console.desktop.welcome.login.menuBar"
                : "console.desktop.welcome.login.tray",
            )}
            on={prefs.tray}
            onChange={(on) => changePrefs({ tray: on })}
          >
            <TrayPreview on={prefs.tray} />
          </SwitchRow>
        </Enter>
        <Enter order={4}>
          <SwitchRow
            label={dt(
              platform === "mac"
                ? "console.desktop.welcome.login.dockBadge"
                : "console.desktop.welcome.login.taskbarBadge",
            )}
            on={prefs.badge}
            onChange={(on) => changePrefs({ badge: on })}
          >
            <Sample className="items-center justify-center">
              <BadgeSample count={prefs.badge ? 3 : 0} platform={platform} />
            </Sample>
          </SwitchRow>
        </Enter>
      </div>
    ),
  };

  // The page slides in the reading direction (mirrored in right-to-left), back the other way.
  const slide = (reduced ? 0 : 36) * way * (rtl ? -1 : 1);

  return (
    <main
      aria-label={dt("console.desktop.welcome.label")}
      className="desktop-welcome fixed inset-0 isolate flex min-h-0 flex-col overflow-hidden bg-background text-foreground"
    >
      {opening ? (
        <Opening
          announce={dt("console.desktop.welcome.announce")}
          hint={dt("console.desktop.welcome.introSkip")}
          skipLabel={dt("console.desktop.welcome.skip")}
          onDone={() => setOpening(false)}
        />
      ) : (
        <>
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
                  onPress={() => go(index - 1)}
                >
                  <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                </Button>
              ) : null}
            </div>
            {last ? null : (
              <Button
                className="text-muted"
                size="sm"
                variant="ghost"
                onPress={() => finishWelcome("skipped")}
              >
                {dt("console.desktop.welcome.skip")}
              </Button>
            )}
          </header>

          <AnimatePresence custom={slide} initial={false} mode="wait">
            <motion.div
              key={page}
              animate={{ opacity: 1, x: 0 }}
              className="grid min-h-0 flex-1 grid-cols-1 items-center gap-8 px-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:gap-14 min-[900px]:px-14"
              exit={{ opacity: 0, x: -slide }}
              initial={{ opacity: 0, x: slide }}
              transition={{ duration: reduced ? 0 : 0.26, ease: EASE }}
              onBlur={() => setHeld(false)}
              onFocus={(e) => {
                // The heading takes focus by itself on every page; that is not the person's doing.
                if (e.target !== heading.current) setHeld(true);
              }}
              onMouseEnter={() => setHeld(true)}
              onMouseLeave={() => setHeld(false)}
            >
              <section className="flex min-w-0 flex-col items-start gap-5">
                <Enter order={0}>
                  <Chip color="accent" size="md" variant="soft">
                    <Chip.Label>{copy[page].chip}</Chip.Label>
                  </Chip>
                </Enter>
                <Enter order={1}>
                  <h1
                    ref={heading}
                    className="max-w-[18ch] type-display [font-size:clamp(2rem,3.5vw,3.25rem)] text-balance outline-none"
                    tabIndex={-1}
                  >
                    {copy[page].title}
                  </h1>
                </Enter>
                <Enter order={2}>
                  <p className="max-w-[42ch] type-body-lg text-pretty text-muted">
                    {copy[page].body}
                  </p>
                </Enter>
              </section>
              <div className="h-full max-h-[30rem] min-h-0 py-2 max-[899px]:max-h-[18rem] [@media(max-height:640px)]:max-h-[22rem]">
                {bento[page]}
              </div>
            </motion.div>
          </AnimatePresence>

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
              {page === "notifications" && view === "ask" ? (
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
                  {last
                    ? dt("console.desktop.welcome.done")
                    : dt("console.desktop.welcome.continue")}
                  <ReturnHint />
                </Button>
              )}
            </div>
          </footer>
        </>
      )}
    </main>
  );
}
