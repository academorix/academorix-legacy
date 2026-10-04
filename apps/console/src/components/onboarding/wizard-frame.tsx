import { ArrowLeft, Check, CloudSlash } from "@gravity-ui/icons";
import { Button, Card, Spinner } from "@heroui/react";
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
  children,
}: {
  docTitle: string;
  nav: WizardNav | null;
  stepKey: string;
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
        <div className="mx-auto w-full max-w-2xl min-w-0 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <Wordmark className="h-7 text-[28px]" />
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

/**
 * One step: illustration, a focusable title (focus lands here on each transition), the body,
 * and the actions. `onContinue` does the owner writes and completes the step; while it runs the
 * button shows a spinner. An error it throws is shown under the body (the step stays current).
 */
export function StepShell({
  title,
  subtitle,
  illustration,
  children,
  onContinue,
  continueLabel,
  canContinue = true,
  skippable = true,
  footnote,
}: {
  title: string;
  subtitle?: ReactNode;
  illustration: SpotName;
  children?: ReactNode;
  onContinue: () => Promise<void>;
  continueLabel?: string;
  canContinue?: boolean;
  skippable?: boolean;
  footnote?: ReactNode;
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

  function submit(e: FormEvent) {
    e.preventDefault();
    if (canContinue && !busy) void run("continue", onContinue);
  }

  return (
    <Card className="overflow-hidden p-0">
      <form noValidate onSubmit={submit}>
        <div className="grid gap-6 p-5 sm:grid-cols-[1fr_200px] sm:p-6">
          <div className="min-w-0 space-y-1.5">
            <h1 ref={titleRef} className="type-h2 outline-none" tabIndex={-1}>
              {title}
            </h1>
            {subtitle ? <p className="type-small text-muted">{subtitle}</p> : null}
          </div>
          <SpotIllustration className="hidden max-w-[200px] sm:block" name={illustration} />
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
        <div className="flex flex-wrap items-center gap-2 border-t border-separator bg-surface-secondary/40 px-5 py-4 sm:px-6">
          {nav.back ? (
            <Button isDisabled={Boolean(busy)} variant="ghost" onPress={nav.back}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.onb.back")}
            </Button>
          ) : null}
          <span className="flex-1" />
          {footnote ? <span className="type-caption me-2 text-muted">{footnote}</span> : null}
          {skippable ? (
            <Button
              isDisabled={Boolean(busy)}
              variant="ghost"
              onPress={() => void run("skip", nav.skip)}
            >
              {busy === "skip" ? <Spinner color="current" size="sm" /> : null}
              {t("console.onb.skip")}
            </Button>
          ) : null}
          <Button isDisabled={!canContinue || Boolean(busy)} type="submit">
            {busy === "continue" ? <Spinner color="current" size="sm" /> : null}
            {continueLabel ?? t("console.onb.continue")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
