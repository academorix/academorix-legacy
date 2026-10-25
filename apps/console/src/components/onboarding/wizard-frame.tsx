import { ArrowLeft, Check, CircleInfo, CloudSlash } from "@gravity-ui/icons";
import { Button, Card, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";
import { Wordmark } from "@/components/dashboard/wordmark";
import { useI18n } from "@/lib/i18n";

/*
 * The onboarding frame (spec 045 Req 8): the sign-up look (brand programme field, wordmark, one
 * card per step), "Step n of N" with the named steps, one brand illustration per step, 240 ms
 * step transitions (none under reduced motion), focus moved to the step title on every
 * transition, and Back / Skip for now / Finish later / Continue on every step.
 *
 * Owner asks 2026-10-17 §5 (row 20.8): a wide two-column step — the form on the left, a context
 * panel on the right ("why we ask", what changes later, a live preview) tinted with the academy
 * accent. The frame always wears Academorix's colours; the academy's brand shows only in the
 * branding step's preview and the "Setting up <academy>" chip beside the wordmark (feedback #20).
 */

export interface WizardNav {
  index: number;
  total: number;
  /** Translated step names, in order. */
  names: readonly string[];
  /** 1 = forward, -1 = back (slide direction). */
  direction: 1 | -1;
  offline: boolean;
  back: (() => void) | null;
  skip: () => Promise<void>;
  finishLater: () => Promise<void>;
}

const NavContext = createContext<WizardNav | null>(null);
export const WizardNavProvider = NavContext.Provider;
/** The last step keeps rendering during its exit transition after the nav has gone (celebration). */
const IDLE_NAV: WizardNav = {
  index: 0,
  total: 0,
  names: [],
  direction: 1,
  offline: false,
  back: null,
  skip: () => Promise.resolve(),
  finishLater: () => Promise.resolve(),
};
function useWizardNav(): WizardNav {
  return useContext(NavContext) ?? IDLE_NAV;
}

export function WizardFrame({
  docTitle,
  nav,
  stepKey,
  chip,
  children,
}: {
  docTitle: string;
  nav: WizardNav | null;
  stepKey: string;
  /** The academy being set up; the frame itself always wears Academorix's own colours. */
  chip?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const shift = (nav?.direction ?? 1) * (rtl ? -1 : 1) * 24;
  return (
    <>
      <title>{docTitle}</title>
      <main className="relative isolate min-h-dvh bg-background px-4 py-8 sm:py-10" id="main">
        <div
          aria-hidden
          className="brand-pattern-programme-field brand-pattern-sides pointer-events-none absolute inset-0 -z-10 opacity-60"
        />
        <div className="mx-auto w-full max-w-5xl min-w-0 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Wordmark className="h-7 text-[28px]" />
              {chip}
            </div>
            {nav ? (
              <Button size="sm" variant="ghost" onPress={() => void nav.finishLater()}>
                {t("console.onb.finishLater")}
              </Button>
            ) : null}
          </div>
          {nav ? <WizardProgress nav={nav} /> : null}
          {nav?.offline ? (
            <p
              className="type-small flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
              role="status"
            >
              <CloudSlash aria-hidden className="size-4 shrink-0" />
              {t("console.onb.offline")}
            </p>
          ) : null}
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={stepKey}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 1 } : { opacity: 0, x: -shift }}
              initial={reduce ? false : { opacity: 0, x: shift }}
              transition={{ duration: reduce ? 0 : 0.24, ease: [0.2, 0, 0, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </>
  );
}

/** "Step 2 of 5" + the named steps; the current one is `aria-current="step"`. */
function WizardProgress({ nav }: { nav: WizardNav }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("console.onb.progress")} className="space-y-2">
      <p className="type-caption text-muted tabular-nums">
        {t("console.onb.stepOf", { step: Math.min(nav.index + 1, nav.total), total: nav.total })}
      </p>
      <ol
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${nav.total}, minmax(0, 1fr))` }}
      >
        {nav.names.map((name, i) => {
          const done = i < nav.index;
          const now = i === nav.index;
          return (
            <li key={name} aria-current={now ? "step" : undefined} className="min-w-0">
              <span
                aria-hidden
                className={clsx(
                  "block h-1 rounded-full transition-colors",
                  done || now ? "bg-accent" : "bg-surface-secondary",
                )}
              />
              <span
                aria-hidden
                className={clsx(
                  "type-caption mt-1.5 hidden items-center gap-1 truncate sm:flex",
                  now ? "font-semibold text-foreground" : "text-muted",
                )}
              >
                {done ? <Check aria-hidden className="size-3 shrink-0" /> : null}
                <span className="truncate">{name}</span>
              </span>
              <span className="sr-only">
                {name}
                {done ? ` — ${t("console.onb.stepDone")}` : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** An info button with a tooltip, for the questions that need a word of explanation. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip delay={150}>
      <Tooltip.Trigger
        aria-label={label}
        className="inline-grid size-5 place-items-center rounded-full align-middle text-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
      >
        <CircleInfo aria-hidden className="size-3.5" />
      </Tooltip.Trigger>
      <Tooltip.Content className="max-w-xs" placement="top">
        {children}
      </Tooltip.Content>
    </Tooltip>
  );
}

/** A "why we ask" block for the context panel. */
export function ContextNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="font-semibold">{title}</p>
      <div className="type-small text-muted">{children}</div>
    </div>
  );
}

/**
 * One step: a focusable title (focus lands here on each transition), the body and the actions
 * on the left; the context panel (illustration on an accent tint, then `context`) on the right.
 * `onContinue` does the owner writes and completes the step; while it runs the button shows a
 * spinner. An error it throws is shown under the body (the step stays current). `formless`
 * drops the step's own `<form>` for a body that holds forms of its own (inline security
 * enrolment) — forms can't nest.
 */
export function StepShell({
  title,
  subtitle,
  illustration,
  children,
  context,
  onContinue,
  continueLabel,
  canContinue = true,
  skippable = true,
  footnote,
  busyText,
  formless = false,
}: {
  title: string;
  subtitle?: ReactNode;
  illustration: SpotName;
  children?: ReactNode;
  /** The context panel: why we ask, what changes later, a live preview. */
  context?: ReactNode;
  onContinue: () => Promise<void>;
  continueLabel?: string;
  canContinue?: boolean;
  skippable?: boolean;
  footnote?: ReactNode;
  /** Progress line shown next to the buttons while a slow Continue runs (CON-037). */
  busyText?: string;
  formless?: boolean;
}) {
  const { t } = useI18n();
  const nav = useWizardNav();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<"continue" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  async function run(kind: "continue" | "skip", fn: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("console.onb.error"));
    } finally {
      setBusy(null);
    }
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (canContinue && !busy) void run("continue", onContinue);
  }

  const body = (
    <>
      <div className="min-w-0 space-y-1.5 p-5 sm:p-6">
        <h1 ref={titleRef} className="type-h2 outline-none" tabIndex={-1}>
          {title}
        </h1>
        {subtitle ? <p className="type-small text-muted">{subtitle}</p> : null}
      </div>
      {children ? <div className="space-y-5 px-5 pb-6 sm:px-6">{children}</div> : null}
      {error ? (
        <p
          className="type-small mx-5 mb-4 rounded-md bg-danger-soft px-3 py-2 text-danger sm:mx-6"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <div className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-2 border-t border-separator bg-surface-secondary px-5 py-4 sm:px-6">
        {nav.back ? (
          <Button isDisabled={Boolean(busy)} variant="ghost" onPress={nav.back}>
            <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.onb.back")}
          </Button>
        ) : null}
        <span className="flex-1" />
        {footnote ? <span className="type-caption me-2 text-muted">{footnote}</span> : null}
        <span aria-live="polite" className="type-caption me-2 text-muted">
          {busy === "continue" ? busyText : null}
        </span>
        {skippable ? (
          <Button
            isDisabled={Boolean(busy)}
            isPending={busy === "skip"}
            variant="ghost"
            onPress={() => void run("skip", nav.skip)}
          >
            {t("console.onb.skip")}
          </Button>
        ) : null}
        {formless ? (
          <Button
            isDisabled={!canContinue || Boolean(busy)}
            isPending={busy === "continue"}
            onPress={() => submit()}
          >
            {continueLabel ?? t("console.onb.continue")}
          </Button>
        ) : (
          <Button
            isDisabled={!canContinue || Boolean(busy)}
            isPending={busy === "continue"}
            type="submit"
          >
            {continueLabel ?? t("console.onb.continue")}
          </Button>
        )}
      </div>
    </>
  );

  return (
    <Card className="grid overflow-clip p-0 lg:grid-cols-[minmax(0,1fr)_320px]">
      {formless ? (
        <div className="flex min-w-0 flex-col">{body}</div>
      ) : (
        <form noValidate className="flex min-w-0 flex-col" onSubmit={submit}>
          {body}
        </form>
      )}
      <aside
        aria-label={t("console.onb.context")}
        className="space-y-4 border-t border-separator bg-accent-soft/30 p-5 sm:p-6 lg:border-t-0 lg:border-s"
      >
        <div className="hidden rounded-lg bg-accent-soft p-3 lg:block">
          <SpotIllustration name={illustration} />
        </div>
        {context}
      </aside>
    </Card>
  );
}
