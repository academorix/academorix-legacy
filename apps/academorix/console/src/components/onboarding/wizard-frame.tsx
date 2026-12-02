import { useTenantContext } from "@academorix/api/react";
import type { StepState } from "@academorix/domain";
import { ArrowRight, ChevronLeft, ChevronRight, CloudSlash } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { formatTime } from "@/components/dashboard/format";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { Wordmark } from "@academorix/web-ui";
import { useI18n } from "@/components/i18n/i18n";
import { Notice, StepProgress } from "@/components/platform";

/*
 * The set-up frame (spec 045 Req 8; boards `OnbStaff` and `OnbBasics`, ACA-2627). One page, no
 * card on a band:
 *
 *   top bar   Back and Forward (5g.3: before anything else in a top bar), the academy's crest and
 *             name with "Set-up" under it (Academorix's wordmark while the member has no academy
 *             yet), the named steps (`StepProgress`, labels at least 13 px), "Draft saved 14:06"
 *             once the step has a draft, and "Finish later" as a quiet action link with an arrow
 *   step      the form on the left; the right pane holds a live preview or what comes next, never
 *             an illustration; one column when a step has no pane
 *   footer    on the page surface with a 1 px top line (no grey band): a quiet Back, "Step n of
 *             N", the quiet "Skip for now", then the one primary, "Save and continue"
 *
 * Steps change with a 240 ms slide (none under reduced motion) and focus moves to the step title.
 * The frame wears the theme runtime's colours: Academorix's until the academy has saved its
 * branding, then the academy's own (map S15), so what a person picks here is what they see after.
 *
 * The step states are `stepState` / `screenState` in the domain (ui.md "Guided journeys"): done
 * (tick), to finish (a hollow ring and the words), current and upcoming. Colour is never the only
 * signal.
 */

export interface WizardNav {
  index: number;
  total: number;
  /** Translated step names, in order. */
  names: readonly string[];
  /** The state of each step, in order. */
  states: readonly StepState[];
  /** 1 = forward, -1 = back (slide direction). */
  direction: 1 | -1;
  offline: boolean;
  /** When the step's draft was last written (ISO), or null while it has none. */
  draftSavedAt: string | null;
  back: (() => void) | null;
  /** The step Back opens, for the top bar's "Back to …" name. */
  backName: string | null;
  /** Return to a step already answered after going Back; null when there is none. */
  forward: (() => void) | null;
  forwardName: string | null;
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
  states: [],
  direction: 1,
  offline: false,
  draftSavedAt: null,
  back: null,
  backName: null,
  forward: null,
  forwardName: null,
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
      <main className="flex min-h-dvh flex-col bg-background" id="main">
        {/* Desktop app, macOS: the empty top edge drags the window (hidden everywhere else). */}
        <div aria-hidden className="titlebar-strip" data-tauri-drag-region />
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-separator px-4 py-3 sm:px-6">
          {nav ? <HistoryButtons nav={nav} /> : null}
          <FrameBrand />
          {nav ? (
            <WizardProgress
              className="order-last w-full lg:order-none lg:mx-auto lg:w-auto lg:max-w-[40rem] lg:flex-1"
              nav={nav}
            />
          ) : (
            <span className="flex-1" />
          )}
          {nav ? (
            <div className="ms-auto flex items-center gap-3 lg:ms-0">
              {nav.draftSavedAt ? (
                <span
                  aria-live="polite"
                  className="type-caption whitespace-nowrap text-muted tabular-nums"
                  role="status"
                >
                  {t("console.onb.draftSaved", { time: formatTime(nav.draftSavedAt) })}
                </span>
              ) : null}
              <Button
                className="text-link"
                size="sm"
                variant="ghost"
                onPress={() => void nav.finishLater()}
              >
                {t("console.onb.finishLater")}
                <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            </div>
          ) : null}
        </header>
        {nav?.offline ? (
          <div className="px-4 pt-4 sm:px-6">
            <Notice kind="warning" icon={CloudSlash} role="status">
              {t("console.onb.offline")}
            </Notice>
          </div>
        ) : null}
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            key={stepKey}
            animate={{ opacity: 1, x: 0 }}
            className="flex min-h-0 flex-1 flex-col"
            exit={reduce ? { opacity: 1 } : { opacity: 0, x: -shift }}
            initial={reduce ? false : { opacity: 0, x: shift }}
            transition={{ duration: reduce ? 0 : 0.24, ease: [0.2, 0, 0, 1] }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
    </>
  );
}

/** Back and Forward through the steps, first in the top bar (ui.md 5g.3). */
function HistoryButtons({ nav }: { nav: WizardNav }) {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-0.5">
      <Button
        isIconOnly
        aria-label={
          nav.backName ? t("console.onb.backTo", { step: nav.backName }) : t("console.onb.back")
        }
        isDisabled={!nav.back}
        size="sm"
        variant="ghost"
        onPress={() => nav.back?.()}
      >
        <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <Button
        isIconOnly
        aria-label={
          nav.forwardName
            ? t("console.onb.forwardTo", { step: nav.forwardName })
            : t("console.onb.forward")
        }
        isDisabled={!nav.forward}
        size="sm"
        variant="ghost"
        onPress={() => nav.forward?.()}
      >
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </span>
  );
}

/**
 * The academy's crest and name with "Set-up" under it. A member who has no academy yet (invited a
 * moment ago, ACA-2143) sees the Academorix wordmark instead.
 */
function FrameBrand() {
  const { t } = useI18n();
  const academy = useTenantContext().data?.tenant ?? null;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {academy ? (
        <BrandLogo fallback={<WorkspaceLogo size={30} workspace={academy} />} size={30} />
      ) : (
        <Wordmark className="h-6 text-[24px]" />
      )}
      <span className="flex min-w-0 flex-col">
        {academy ? (
          <span className="bidi-name max-w-60 truncate font-semibold" dir="auto">
            {academy.name}
          </span>
        ) : null}
        <span className="type-caption text-muted">{t("console.onb.setUp")}</span>
      </span>
    </span>
  );
}

/** The named steps (`StepProgress`); the current one is `aria-current="step"`. */
function WizardProgress({ nav, className }: { nav: WizardNav; className?: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("console.onb.progress")} className={clsx("min-w-0", className)}>
      <StepProgress
        labels={{ done: t("console.onb.stepDone"), toFinish: t("console.onb.stepToFinish") }}
        readable
        steps={nav.names.map((name, i) => ({
          id: name,
          label: name,
          status: nav.states[i] ?? (i === nav.index ? "current" : "upcoming"),
        }))}
      />
    </nav>
  );
}

/** A "why we ask" block for the right pane. */
export function ContextNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="font-semibold">{title}</p>
      <div className="type-small text-muted">{children}</div>
    </div>
  );
}

/**
 * One step: a focusable title (focus lands here on each transition), the body on the left, the
 * right pane (`context`: a live preview or what comes next) when there is one, and the footer.
 * `onContinue` does the owner writes and completes the step; while it runs the primary shows a
 * spinner and ignores repeat presses. An error it throws is shown under the body (the step stays
 * current). `formless` drops the step's own `<form>` for a body that holds forms of its own
 * (inline security enrolment): forms can't nest. Enter in a field submits the step's form.
 */
export function StepShell({
  title,
  subtitle,
  children,
  context,
  contextLabel,
  onContinue,
  continueLabel,
  canContinue = true,
  skippable = true,
  footnote,
  formless = false,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  /** The right pane: a live preview, what comes next, why we ask. */
  context?: ReactNode;
  /** The right pane's name for screen readers (default "About this step"). */
  contextLabel?: string;
  onContinue: () => Promise<void>;
  continueLabel?: string;
  canContinue?: boolean;
  skippable?: boolean;
  footnote?: ReactNode;
  formless?: boolean;
}) {
  const { t } = useI18n();
  const nav = useWizardNav();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const formId = useId();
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
      <div className="max-w-3xl space-y-2">
        <h1 ref={titleRef} className="type-h2 outline-none" id={titleId} tabIndex={-1}>
          {title}
        </h1>
        {subtitle ? <p className="text-muted">{subtitle}</p> : null}
      </div>
      {children ? <div className="max-w-3xl space-y-6">{children}</div> : null}
      {error ? (
        <Notice kind="danger" role="alert" className="max-w-3xl">
          {error}
        </Notice>
      ) : null}
    </>
  );
  const bodyClass = "min-w-0 space-y-6 px-4 py-8 sm:px-8 lg:px-12";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={clsx(
          "grid flex-1",
          context &&
            "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] xl:grid-cols-[minmax(0,1fr)_37.5rem]",
        )}
      >
        {formless ? (
          <section aria-labelledby={titleId} className={bodyClass}>
            {body}
          </section>
        ) : (
          <form
            noValidate
            aria-labelledby={titleId}
            className={bodyClass}
            id={formId}
            onSubmit={submit}
          >
            {body}
          </form>
        )}
        {context ? (
          <aside
            aria-label={contextLabel ?? t("console.onb.context")}
            className="min-w-0 space-y-6 border-t border-separator bg-surface px-4 py-8 sm:px-8 lg:border-t-0 lg:border-s lg:px-6"
          >
            {context}
          </aside>
        ) : null}
      </div>
      <footer className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-separator bg-background px-4 py-3 sm:px-8">
        {nav.back ? (
          <Button isDisabled={Boolean(busy)} variant="ghost" onPress={nav.back}>
            {t("console.onb.back")}
          </Button>
        ) : null}
        {nav.total > 0 ? (
          <span className="type-caption text-muted tabular-nums">
            {t("console.onb.stepOf", {
              step: Math.min(nav.index + 1, nav.total),
              total: nav.total,
            })}
          </span>
        ) : null}
        <span className="flex-1" />
        {footnote ? <span className="type-caption me-2 text-muted">{footnote}</span> : null}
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
            {continueLabel ?? t("console.onb.saveContinue")}
          </Button>
        ) : (
          // The footer sits outside the form: `form` ties the submit to it, so Enter submits too.
          <Button
            form={formId}
            isDisabled={!canContinue || Boolean(busy)}
            isPending={busy === "continue"}
            type="submit"
          >
            {continueLabel ?? t("console.onb.saveContinue")}
          </Button>
        )}
      </footer>
    </div>
  );
}
