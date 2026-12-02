"use client";

/**
 * Request an app (ACA-2607; boards AppsStoreRequest, AppsStoreRequestDark, AppsStoreRequestPhone and Dark;
 * apps/academorix/docs/src/internal/standards/ui.md "Request an app"). One dialog per store page, drawn by the request slab.
 *
 * Ways in: the empty search's "Request an app" (`openStoreRequest(name)`: the tool is filled with what
 * was typed, and the request says it came from a search), an app page's "Ask for it" while paid apps
 * can't be charged (`StoreAskButton`: the tool is filled with the app's name, and the request says it
 * came from the store, never from a search), every link to `#request` (the header's, the footer's, the slab's; a click opens the
 * dialog without moving the page) and an address that arrives with `#request` (the landing's Apps page
 * and the integrations hub). A library `Modal` (React Aria): the scrim, the page behind inert, Escape
 * and Cancel close it, focus returns to what opened it; centred 560 wide, a bottom sheet on phones.
 *
 * Fields: which tool, what it should do, an email to answer, checked by the shared rule
 * (`checkAppRequest`) when a field loses focus and all together on Send. Signed in (read once through
 * the store's route, `GET /api/apps-store/request`), the academy row shows the session's academy by name
 * with Remove, and the email starts with the account's address. The request never carries a tenant:
 * the server takes the academy from the session, and Remove only sends `withAcademy: false`.
 *
 * States: the fields; sending (the button keeps its size, the spinner in its place); a refusal (one
 * danger line, the button reads "Try again", what was typed is kept); sent (the thank-you line with the
 * address it will write to). The typed words go only to the store's route, never to analytics.
 */
import { House, PaperPlane } from "@gravity-ui/icons";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Modal,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import {
  APP_REQUEST_LIMITS,
  checkAppRequest,
  type AppRequestLocale,
  type AppRequestProblem,
  type AppRequestSource,
} from "@academorix/domain";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Honeypot } from "@/src/components/land/util/honeypot";
import { postForm } from "@/src/functions/forms/post.function";
import { HONEYPOT } from "@/src/functions/forms/schemas.function";
import {
  STORE_REQUEST_EVENT,
  STORE_REQUEST_HREF,
  STORE_REQUEST_ROUTE,
  storeRequestOpening,
  storeRequestOpeningOf,
  type SessionContext,
  type StoreRequestOpening,
} from "@/src/functions/apps-store/request.function";
import { localeOfPath } from "@/src/functions/i18n/locale.function";
import type { AppsStoreRequestDialogWords } from "@/src/constants/marketing/content";
import { fillNodes } from "@/src/constants/marketing/copy.constant";

import { FieldNote, RetryIcon, StateTile } from "../../kit/form-states";

/**
 * Opens the page's request dialog; `tool` fills "Which tool?". With a tool and no `source` it is the
 * empty search's typed name (`search`); "Ask for it" passes `store` (`storeRequestOpening`).
 */
export function openStoreRequest(tool?: string, source?: AppRequestSource): void {
  const detail: StoreRequestOpening = storeRequestOpening(tool, source);
  window.dispatchEvent(new CustomEvent(STORE_REQUEST_EVENT, { detail }));
}

/**
 * An app page's "Ask for it" (apps/academorix/docs/src/internal/standards/ui.md "App page parts" item 3): while paid apps can't be
 * charged the price card offers this in the Add button's place. A lime block button, named "Ask for
 * <app>" for a screen reader, that opens the page's request dialog with the app's name in "Which
 * tool?" and the store as its source (an Ask is not a search that found nothing). It never hands off
 * to the console and carries no price or plan.
 */
export function StoreAskButton({
  tool,
  label,
  named,
}: {
  /** The app's name in the page's language, the dialog's "Which tool?". */
  tool: string;
  /** "Ask for it". */
  label: string;
  /** "Ask for <app>". */
  named: string;
}) {
  return (
    // states: a HeroUI Button, which carries its own hover, press and focus ring
    <Button
      fullWidth
      aria-label={named}
      data-cta="cta.store.app.ask"
      data-volt=""
      variant="primary"
      onPress={() => openStoreRequest(tool, "store")}
    >
      {label}
    </Button>
  );
}

/** What a request event asks for (read without trusting the event's shape). */
function openingOf(e: Event): StoreRequestOpening {
  return storeRequestOpeningOf(e instanceof CustomEvent ? e.detail : null);
}

/** The page's language as a request carries it (the store's three; any other reads as English). */
function requestLocale(): AppRequestLocale {
  const l = localeOfPath(window.location.pathname);
  return l === "ar" || l === "ru" ? l : "en";
}

type Field = "tool" | "purpose" | "email";
const FIELDS: readonly Field[] = ["tool", "purpose", "email"];
const isField = (p: AppRequestProblem): p is Field => FIELDS.some((f) => f === p);

const newKey = () => `store-request-${crypto.randomUUID()}`;

export function StoreRequestDialog({ words }: { words: AppsStoreRequestDialogWords }) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const [source, setSource] = useState<AppRequestSource>("store");
  const [values, setValues] = useState<Record<Field, string>>({ tool: "", purpose: "", email: "" });
  const [touched, setTouched] = useState<Record<Field, boolean>>({
    tool: false,
    purpose: false,
    email: false,
  });
  const [trap, setTrap] = useState("");
  const [session, setSession] = useState<SessionContext | null>(null);
  const [withAcademy, setWithAcademy] = useState(true);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");
  /** One key per opened dialog: a double press or a retry after a lost answer stores one request. */
  const key = useRef(newKey());
  const asked = useRef(false);

  const open = useCallback(({ tool, source: from }: StoreRequestOpening) => {
    key.current = newKey();
    setSource(from);
    setValues((v) => ({ ...v, tool: tool || v.tool }));
    setTouched({ tool: false, purpose: false, email: false });
    setRefusal(null);
    setState("idle");
    setWithAcademy(true);
    setOpen(true);
  }, []);

  // The empty search's button, and any other part of the page, ask with the event.
  useEffect(() => {
    const onEvent = (e: Event) => open(openingOf(e));
    window.addEventListener(STORE_REQUEST_EVENT, onEvent);
    return () => window.removeEventListener(STORE_REQUEST_EVENT, onEvent);
  }, [open]);

  // Every `#request` link opens the dialog in place; an address that arrives with it opens it once.
  useEffect(() => {
    const followRequestLink = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || link.getAttribute("href") !== STORE_REQUEST_HREF) return;
      e.preventDefault();
      open(storeRequestOpening());
    };
    const fromAddress = () => {
      if (window.location.hash !== STORE_REQUEST_HREF) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      open(storeRequestOpening());
    };
    // Capture: before a page link's own handler, which then sees the click handled and stays put.
    document.addEventListener("click", followRequestLink, { capture: true });
    window.addEventListener("hashchange", fromAddress);
    fromAddress();
    return () => {
      document.removeEventListener("click", followRequestLink, { capture: true });
      window.removeEventListener("hashchange", fromAddress);
    };
  }, [open]);

  // The session's academy and email, read once, the first time the dialog opens.
  useEffect(() => {
    if (!isOpen || asked.current) return;
    asked.current = true;
    fetch(STORE_REQUEST_ROUTE, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: unknown) => {
        const signedIn =
          typeof body === "object" && body !== null && "signedIn" in body && body.signedIn === true;
        if (!signedIn) {
          setSession({ signedIn: false });
          return;
        }
        const email =
          typeof body === "object" &&
          body !== null &&
          "email" in body &&
          typeof body.email === "string"
            ? body.email
            : "";
        const academy =
          typeof body === "object" &&
          body !== null &&
          "academy" in body &&
          typeof body.academy === "string"
            ? body.academy
            : null;
        setSession({ signedIn: true, email, academy });
        if (email) setValues((v) => (v.email ? v : { ...v, email }));
      })
      .catch(() => setSession({ signedIn: false }));
  }, [isOpen]);

  const check = checkAppRequest({ ...values, source, locale: "en" });
  const problems = new Set(check.ok ? [] : check.problems.filter(isField));
  const errorOf = (f: Field): string | null =>
    touched[f] && problems.has(f) ? words.errors[f] : null;

  const set = (f: Field) => (value: string) => {
    setValues((v) => ({ ...v, [f]: value }));
    setRefusal(null);
  };
  const blur = (f: Field) => () => setTouched((t) => ({ ...t, [f]: true }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (state === "sending") return;
    setTouched({ tool: true, purpose: true, email: true });
    if (!check.ok) {
      const first = check.problems.find(isField);
      if (first) document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    setRefusal(null);
    setState("sending");
    const academy = session?.signedIn === true && session.academy !== null && withAcademy;
    const res = await postForm(STORE_REQUEST_ROUTE, {
      tool: check.request.tool,
      purpose: check.request.purpose,
      email: check.request.email,
      source,
      locale: requestLocale(),
      withAcademy: academy,
      idempotencyKey: key.current,
      [HONEYPOT]: trap,
    });
    if (res.kind === "sent" || res.kind === "already") {
      setSentTo(check.request.email);
      setValues({ tool: "", purpose: "", email: session?.signedIn ? session.email : "" });
      setState("done");
      return;
    }
    setRefusal(res.kind === "limit" ? words.limited : words.failed);
    setState("idle");
  }

  const academyName = session?.signedIn === true ? session.academy : null;
  const sending = state === "sending";

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={setOpen}>
      <Modal.Container className="as-rq" placement="auto" size="md">
        <Modal.Dialog aria-labelledby={`${id}-title`} className="as-rq-dialog">
          <Modal.Header className="as-rq-head">
            <div className="as-rq-head-words">
              <Modal.Heading className="as-rq-title" id={`${id}-title`}>
                {words.title}
              </Modal.Heading>
              <p className="as-rq-lede">{words.lede}</p>
            </div>
            <Modal.CloseTrigger aria-label={words.close} />
          </Modal.Header>

          {state === "done" ? (
            <>
              <Modal.Body className="as-rq-body">
                <div className="fs-line as-rq-done" data-tone="ok" role="status">
                  <StateTile size="sm" tone="ok" />
                  <div>
                    <p className="fs-line-t">{words.doneTitle}</p>
                    <p className="fs-line-b">
                      {fillNodes(words.done, { email: <bdi dir="ltr">{sentTo}</bdi> })}
                    </p>
                  </div>
                </div>
              </Modal.Body>
              <Modal.Footer className="as-rq-foot">
                <Button variant="secondary" onPress={() => setOpen(false)}>
                  {words.close}
                </Button>
              </Modal.Footer>
            </>
          ) : (
            <form noValidate aria-busy={sending || undefined} onSubmit={submit}>
              <Modal.Body className="as-rq-body">
                <TextField
                  isRequired
                  isDisabled={sending}
                  isInvalid={errorOf("tool") !== null}
                  maxLength={APP_REQUEST_LIMITS.tool.max}
                  name="tool"
                  validationBehavior="aria"
                  value={values.tool}
                  onBlur={blur("tool")}
                  onChange={set("tool")}
                >
                  <Label>{words.tool}</Label>
                  <Input autoComplete="off" id={`${id}-tool`} />
                  <FieldError>
                    <FieldNote>{words.errors.tool}</FieldNote>
                  </FieldError>
                </TextField>

                <TextField
                  isRequired
                  isDisabled={sending}
                  isInvalid={errorOf("purpose") !== null}
                  maxLength={APP_REQUEST_LIMITS.purpose.max}
                  name="purpose"
                  validationBehavior="aria"
                  value={values.purpose}
                  onBlur={blur("purpose")}
                  onChange={set("purpose")}
                >
                  <Label>{words.purpose}</Label>
                  <TextArea id={`${id}-purpose`} rows={3} />
                  <FieldError>
                    <FieldNote>{words.errors.purpose}</FieldNote>
                  </FieldError>
                </TextField>

                <TextField
                  isRequired
                  isDisabled={sending}
                  isInvalid={errorOf("email") !== null}
                  maxLength={APP_REQUEST_LIMITS.email.max}
                  name="email"
                  type="email"
                  validationBehavior="aria"
                  value={values.email}
                  onBlur={blur("email")}
                  onChange={set("email")}
                >
                  <Label>{words.email}</Label>
                  <Input autoComplete="email" dir="ltr" id={`${id}-email`} inputMode="email" />
                  <Description>{words.emailHint}</Description>
                  <FieldError>
                    <FieldNote>{words.errors.email}</FieldNote>
                  </FieldError>
                </TextField>

                {academyName !== null && withAcademy ? (
                  <div className="as-rq-academy">
                    <House aria-hidden="true" className="as-rq-academy-i" />
                    <span className="as-rq-academy-t">
                      {fillNodes(words.academy, { academy: <b>{academyName}</b> })}
                    </span>
                    <Button
                      isDisabled={sending}
                      size="sm"
                      variant="ghost"
                      onPress={() => setWithAcademy(false)}
                    >
                      {words.remove}
                    </Button>
                  </div>
                ) : null}

                {refusal ? (
                  <p className="as-rq-refusal" role="alert">
                    <FieldNote>{refusal}</FieldNote>
                  </p>
                ) : null}
                <span aria-live="polite" className="sr-only">
                  {sending ? words.sending : ""}
                </span>
                <Honeypot label={words.tool} value={trap} onChange={setTrap} />
              </Modal.Body>

              <Modal.Footer className="as-rq-foot">
                <Button isDisabled={sending} variant="secondary" onPress={() => setOpen(false)}>
                  {words.cancel}
                </Button>
                <Button
                  aria-busy={sending || undefined}
                  className="relative"
                  isDisabled={sending}
                  type="submit"
                  variant="primary"
                >
                  <span className={cn("inline-flex items-center gap-2", sending && "invisible")}>
                    {refusal ? (
                      <RetryIcon />
                    ) : (
                      <PaperPlane aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                    )}
                    {refusal ? words.retry : words.send}
                  </span>
                  {sending ? (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <Spinner color="current" size="sm" />
                    </span>
                  ) : null}
                </Button>
              </Modal.Footer>
            </form>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
