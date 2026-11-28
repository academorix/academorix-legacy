"use client";

/**
 * The demo request's one client island: the form, the failed states and the done state, with the
 * visitor's answers kept across all three. The request is the earlier form's, unchanged: the same
 * checks (`./values.ts`), the honeypot, `?plan=` preselecting the plan, and one POST to
 * `/api/forms/demo` (`./submit.ts`). Clicks on links are counted by the site's delegated `data-cta`
 * listener, as before; the form itself sends no analytics event.
 *
 * Checks run when a field loses focus and on the action; once a field shows an error it re-checks
 * as the visitor types and clears as soon as it is right (docs/standards/ui.md 5g.6).
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";

import { localizeFieldErrors } from "@/lib/forms/submit";
import type { Locale } from "@/lib/i18n/locale";
import type { FormsCopy, LabeledOption } from "@/lib/marketing/content";
import type { DemoBookingCopy } from "@/lib/marketing/content/schema/land/demo";

import { DemoAckEmail, DemoDoneIntro, type DoneInfo } from "./done";
import { DemoFailed } from "./failed";
import { DemoFields } from "./form";
import { submitDemo, type DemoFailure } from "./submit";
import { EMPTY, messages, ordered, validate, type Errors, type Field, type Values } from "./values";

type Phase =
  | { kind: "form" }
  | { kind: "failed"; failure: Exclude<DemoFailure, "invalid"> }
  | { kind: "done"; info: DoneInfo };

/** How long a rate-limited request waits when the server does not say. */
const WAIT_DEFAULT_S = 120;

const subscribe = () => () => {};

/**
 * The plan sent with the request: the address's `?plan=` when the pricing document names it, kept
 * once named (a later address without one does not clear it). It is read once the page is in the
 * DOM, never while the server or a hydrating client renders (the markup never depends on it: the
 * plan is only sent), and never in the first render of a client-side navigation, where the address
 * is still the previous page's: React reads the snapshot again after commit and renders once more.
 * On a full load the notice is already shown (the page's inline script marks the wrapper before the
 * first paint); after a client-side navigation (a plan's "Get an exact quote") that script does not
 * run, so the wrapper is marked here too.
 */
function useDemoPlan(plans: readonly LabeledOption[]): string | undefined {
  const named = useSyncExternalStore(
    subscribe,
    () => {
      if (!document.querySelector("[data-plan-root]")) return undefined;
      const p = new URLSearchParams(window.location.search).get("plan") ?? undefined;
      return p && plans.some((x) => x.id === p) ? p : undefined;
    },
    () => undefined,
  );
  const [plan, setPlan] = useState<string | undefined>(undefined);
  if (named !== undefined && named !== plan) setPlan(named);
  useEffect(() => {
    if (named) document.querySelector("[data-plan-root]")?.setAttribute("data-plan", named);
  }, [named]);
  return plan;
}

export function DemoBookingClient({
  intro,
  headingId,
  copy,
  booking,
  hostingCode,
  address,
  locale,
  plans,
  sports,
}: {
  /** The reading-start column before the request is sent (server-rendered). */
  intro: ReactNode;
  /** The section's heading id: the intro's title, then the done state's. */
  headingId: string;
  copy: FormsCopy;
  booking: DemoBookingCopy;
  /** The privacy line's flag: where the request is stored (`storageFlag()`, ACA-2327). */
  hostingCode: string;
  /** Our contact address (`siteSettings.contact.email`). */
  address: string;
  locale: Locale;
  plans: readonly LabeledOption[];
  sports: readonly LabeledOption[];
}) {
  const formId = useId();
  const m = messages(copy);
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState<Field[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [trap, setTrap] = useState("");
  const plan = useDemoPlan(plans);
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const formWrap = useRef<HTMLDivElement>(null);
  const failedRef = useRef<HTMLElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  // A rate-limited request may be tried again once the server's wait has passed.
  useEffect(() => {
    if (waitUntil === null) return;
    const t = window.setTimeout(() => setWaitUntil(null), Math.max(0, waitUntil - Date.now()));
    return () => window.clearTimeout(t);
  }, [waitUntil]);

  /** Moves focus to a field (its input, its first option or its picker). */
  const focusField = (k: Field) => {
    formWrap.current
      ?.querySelector<HTMLElement>(
        `[data-field="${k}"] input:not([type="hidden"]), [data-field="${k}"] textarea, [data-field="${k}"] button`,
      )
      ?.focus();
  };

  const onChange = <K extends keyof Values>(k: K, v: Values[K]) => {
    const next = { ...values, [k]: v };
    setValues(next);
    // A field already showing an error re-checks as the visitor types; choices check at once.
    const key = k as Field;
    const choice =
      k === "role" || k === "size" || k === "country" || k === "sports" || k === "consent";
    if (errors[key] || (choice && summary.length)) {
      const e = validate(next, m);
      setErrors((prev) => {
        const out = { ...prev };
        if (e[key]) out[key] = e[key];
        else delete out[key];
        return out;
      });
      if (!e[key]) setSummary((s) => s.filter((f) => f !== key));
    }
  };

  const onBlur = (k: Field) => {
    // Checked when it loses focus, but only once something was typed or the form was tried.
    const raw = values[k as keyof Values];
    if (typeof raw === "string" && raw.trim() === "" && !summary.length && !errors[k]) return;
    const e = validate(values, m);
    setErrors((prev) => {
      const out = { ...prev };
      if (e[k]) out[k] = e[k];
      else delete out[k];
      return out;
    });
  };

  const send = async (v: Values) => {
    setPending(true);
    const res = await submitDemo({ ...v, plan, website: trap });
    setPending(false);
    if (res.ok) {
      setPhase({
        kind: "done",
        info: {
          name: v.name,
          email: v.email,
          academy: v.academy,
          reference: res.reference,
          sentAt: Date.now(),
        },
      });
      requestAnimationFrame(() => {
        doneRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
        doneRef.current?.focus({ preventScroll: true });
      });
      return;
    }
    if (res.failure === "invalid") {
      const server = localizeFieldErrors<Field>(res.errors, m) as Errors;
      setPhase({ kind: "form" });
      setErrors(server);
      setSummary(ordered(server));
      setAlert(ordered(server).length ? null : copy.common.server.invalid);
      requestAnimationFrame(() => {
        const first = ordered(server)[0];
        if (first) focusField(first);
      });
      return;
    }
    if (res.failure === "wait")
      setWaitUntil(Date.now() + (res.retryAfter ?? WAIT_DEFAULT_S) * 1000);
    setPhase({ kind: "failed", failure: res.failure });
    requestAnimationFrame(() => {
      failedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      failedRef.current?.focus({ preventScroll: true });
    });
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    setAlert(null);
    const e = validate(values, m);
    const list = ordered(e);
    setErrors(e);
    setSummary(list);
    if (list[0]) {
      focusField(list[0]);
      return;
    }
    await send(values);
  };

  const edit = () => {
    setPhase({ kind: "form" });
    requestAnimationFrame(() => focusField("name"));
  };

  return (
    <div className="grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {phase.kind === "done" ? (
        <DemoDoneIntro
          ref={doneRef}
          address={address}
          booking={booking}
          headingId={headingId}
          info={phase.info}
        />
      ) : (
        intro
      )}
      <div ref={formWrap} className="min-w-0">
        {phase.kind === "done" ? (
          <DemoAckEmail booking={booking} info={phase.info} locale={locale} />
        ) : phase.kind === "failed" ? (
          <DemoFailed
            ref={failedRef}
            address={address}
            booking={booking}
            copy={copy}
            failure={phase.failure}
            formId={formId}
            pending={pending}
            sports={sports}
            values={values}
            waiting={waitUntil !== null}
            onEdit={edit}
            onRetry={() => void send(values)}
          />
        ) : (
          <DemoFields
            alert={alert}
            booking={booking}
            copy={copy}
            errors={errors}
            formId={formId}
            hostingCode={hostingCode}
            locale={locale}
            pending={pending}
            plans={plans}
            sports={sports}
            summary={summary}
            trap={trap}
            values={values}
            onBlur={onBlur}
            onChange={onChange}
            onFocusField={focusField}
            onSubmit={onSubmit}
            onTrap={setTrap}
          />
        )}
      </div>
    </div>
  );
}
