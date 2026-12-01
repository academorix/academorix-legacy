"use client";

/**
 * The number field of the certificate check (board CertificateVerify). A real GET form that works
 * without JavaScript (`/check?number=…` answers with a redirect to `/check/<number>`), made
 * smoother here: the number is trimmed and upper-cased, then the page navigates to
 * `/check/<number>`. The number is never logged and never sent anywhere but that address.
 *
 * Too many tries (board frame 5): the field is disabled and the button counts down to zero, then
 * asks the page again. The countdown is a live region that speaks about every 30 seconds and when
 * the button is ready, so it does not chatter. `seconds` comes from the service's `Retry-After`.
 */
import { Button, Description, Form, Input, Label, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
} from "react";

export interface CertificateFormWords {
  label: string;
  placeholder: string;
  hint: string;
  button: string;
  formLabel: string;
  /** "Check again in {time}", for the limited state. */
  countdown?: string;
}

/** What a visitor typed, made comparable (the same rule as `src/functions/recognition/client.function.ts`). */
const clean = (raw: string) => raw.trim().toUpperCase().slice(0, 64);

const clock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;

const subscribe = () => () => {};

/** How long a started page load may take before the form is free again (a stopped or cancelled load). */
const LOAD_GIVE_UP_MS = 8000;

/**
 * The live region's text: the countdown about every 30 seconds, and the ready button at zero; it
 * keeps what it last said in between. It speaks once the region is in the DOM, never in the
 * server's or the hydrating render (the region starts empty, so the markup matches), and never in
 * the first render of a client-side navigation: the region is empty when it appears and is filled
 * after that render has committed, which is what makes a screen reader read it. React reads
 * `attached` again after commit and renders once more.
 */
function useAnnouncement(
  limited: boolean,
  left: number,
  wait: number | undefined,
  button: string,
  countdown: string | undefined,
) {
  const region = useRef<HTMLParagraphElement>(null);
  const attached = useSyncExternalStore(
    subscribe,
    () => region.current !== null,
    () => false,
  );
  const [spoken, setSpoken] = useState("");
  const [seen, setSeen] = useState<readonly unknown[]>([]);
  const now = [attached, limited, left, wait, button, countdown];
  // Once per change of anything it depends on.
  if (now.some((v, i) => !Object.is(v, seen[i]))) {
    setSeen(now);
    if (attached && limited && countdown) {
      if (left === 0) setSpoken(button);
      else if (left === wait || left % 30 === 0)
        setSpoken(countdown.replace("{time}", clock(left)));
    }
  }
  return { region, spoken };
}

export function CertificateForm({
  action,
  words,
  value = "",
  wait,
  autoFocus,
  hideLabel,
}: {
  /** The page's own address for a check, with the language prefix: `/check`, `/ar/check`. */
  action: string;
  words: CertificateFormWords;
  /** A number to show in the field (the one just checked). */
  value?: string;
  /** Seconds to wait before the next check (too many tries). */
  wait?: number;
  autoFocus?: boolean;
  /** The heading above the form already names it: the label stays for a screen reader only. */
  hideLabel?: boolean;
}) {
  const router = useRouter();
  const [number, setNumber] = useState(value);
  const [left, setLeft] = useState(wait ?? 0);
  const input = useRef<HTMLInputElement>(null);
  // The check is a navigation to the answer page: the button says it is working and cannot be pressed twice.
  const [checking, startChecking] = useTransition();
  // Set at once in `submit`: the transition state only changes on the next render, so a fast second press could slip in.
  const inFlight = useRef(false);
  // The address of a certificate check is private (a token in the path): it is reached by a FULL PAGE
  // LOAD, never a router push, so a destination that is already loaded (analytics, an ad pixel) is
  // gone before the private address is shown (`src/functions/analytics-private-guard.function.ts`, F31). The page is
  // leaving until the load starts; a restore from the back-forward cache brings the form back.
  const [leaving, setLeaving] = useState(false);
  const limited = wait !== undefined;
  const blocked = limited && left > 0;

  // One timer against a fixed end time, so a throttled background tab catches up when it returns.
  useEffect(() => {
    if (wait === undefined) return;
    const end = Date.now() + wait * 1000;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) window.clearInterval(id);
    };
    const id = window.setInterval(tick, 500);
    tick();
    return () => window.clearInterval(id);
  }, [wait]);

  const time = clock(left);
  const label = blocked && words.countdown ? words.countdown.replace("{time}", time) : words.button;

  // The transition has ended (the answer page arrived, or it failed): the next press may go.
  useEffect(() => {
    if (!checking && !leaving) inFlight.current = false;
  }, [checking, leaving]);
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) setLeaving(false);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  // A load the visitor stops (Stop, Esc) or the browser cancels leaves this page on screen: after a
  // while the form is free again, so the visitor can edit or press the button once more. A load
  // that goes on replaces the page, so the timer never fires there.
  const release = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(release.current), []);

  const { region, spoken } = useAnnouncement(limited, left, wait, words.button, words.countdown);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (blocked || checking || leaving || inFlight.current) return;
    const n = clean(number);
    if (!n) {
      input.current?.focus();
      return;
    }
    const target = `${action}/${encodeURIComponent(n)}`;
    inFlight.current = true;
    startChecking(() => {
      try {
        if (typeof window !== "undefined" && window.location.pathname === target) {
          router.refresh();
        } else {
          setLeaving(true);
          window.clearTimeout(release.current);
          release.current = window.setTimeout(() => setLeaving(false), LOAD_GIVE_UP_MS);
          window.location.assign(target);
        }
      } catch (err) {
        inFlight.current = false;
        throw err;
      }
    });
  };

  return (
    <Form
      action={action}
      aria-label={words.formLabel}
      className="ld-cert-form"
      method="get"
      validationBehavior="native"
      onSubmit={submit}
    >
      <TextField
        isRequired
        autoComplete="off"
        className="flex flex-col gap-1.5"
        isDisabled={blocked}
        name="number"
        value={number}
        variant="primary"
        onChange={setNumber}
      >
        <Label className={hideLabel ? "sr-only" : undefined}>{words.label}</Label>
        <Input
          ref={input}
          autoCapitalize="characters"
          autoFocus={autoFocus}
          className="ld-cert-input"
          dir="ltr"
          inputMode="text"
          maxLength={64}
          placeholder={words.placeholder}
          spellCheck={false}
        />
        <Description>{words.hint}</Description>
      </TextField>
      <Button
        className="ld-cert-submit h-(--ld-control-lg)"
        data-volt=""
        isDisabled={blocked}
        isPending={checking || leaving}
        size="lg"
        type="submit"
      >
        {label}
      </Button>
      {limited ? (
        <p ref={region} aria-live="polite" className="sr-only" role="status">
          {spoken}
        </p>
      ) : null}
    </Form>
  );
}
