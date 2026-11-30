"use server";

import { createHash } from "node:crypto";

import type {
  SiteFormChannel,
  SiteFormEmbed,
  SiteFormError,
  SiteFormField,
  SiteFormFieldError,
  SiteFormKind,
  SiteFormView,
  SiteLocale,
} from "@academorix/domain";
import { redirect } from "next/navigation";

import { codeDigits } from "@/src/functions/code-digits.function";
import { EMBED_KEY, refererOrigin } from "@/src/functions/embed.function";
import { LOCALES } from "@/src/functions/locales.function";
import { localizeHref } from "@/src/functions/site-url.function";

import { confirmForm, formsConfig, handleOf, resendForm, startForm } from "./api";
import { tickedOf } from "./ticked";

/*
 * The form posts (server actions: plain HTML forms that also work before script loads). They read
 * the typed fields, call marketing through ./api (the host from the request, never the form) and
 * either move on (a redirect to the code or done page, carrying only the request's opaque handle)
 * or answer the form's state: enumerated errors and field codes, never an echo of a value. The
 * values a family typed stay in their own browser (the form keeps them), never in an address.
 */

export interface DetailsState {
  error: SiteFormError | null;
  fields: { field: SiteFormField; code: SiteFormFieldError }[];
  /** A new stamp when the old one went stale (the form posts it next time). */
  stamp: string | null;
  /** Bumped on every answer so the form can react to a repeated error. */
  n: number;
  /** The sent request's next page (code or done), answered to a post made by script; the client navigates. */
  next: string | null;
}

export interface CodeState {
  error: SiteFormError | null;
  view: SiteFormView | null;
  /** What the last post asked for. */
  intent: "confirm" | "resend" | "switch" | null;
  n: number;
  /** The right code: where the done page is. The field plays its success wave, then moves on. */
  done: string | null;
}

/**
 * Where a form may come from: the trial and registration pages (steps at `<base>/<step>`), the
 * widget frames and the contact page's question form placed as a section (steps in the query,
 * `<base>?step=…&h=…`, drawn in place).
 */
const BASES = [
  "/trial",
  "/register",
  "/contact",
  "/~embed/trial",
  "/~embed/register",
  "/~embed/enquiry",
];
const IN_PLACE = (base: string) => base.startsWith("/~embed/") || base === "/contact";

const str = (fd: FormData, k: string): string => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};
const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);
const localeOf = (v: string): SiteLocale => LOCALES.find((l) => l === v) ?? "en";

/**
 * The widget frame a post came from (`ek`, `ep`, written by postFields), checked: a well-formed
 * publishable key and an origin as a browser writes it; anything else is no frame.
 */
function embedOf(fd: FormData): SiteFormEmbed | null {
  const key = str(fd, "ek");
  const parent = str(fd, "ep");
  return EMBED_KEY.test(key) && parent && refererOrigin(parent) === parent ? { key, parent } : null;
}

function pathOf(fd: FormData, step: "confirm" | "done", handle: string, extra = ""): string {
  const base = BASES.find((b) => b === str(fd, "base")) ?? "/trial";
  const locale = localeOf(str(fd, "locale"));
  const fallback = localeOf(str(fd, "fallback"));
  const path = IN_PLACE(base) ? `${base}?step=${step}&h=${handle}` : `${base}/${step}?h=${handle}`;
  return localizeHref(path, locale, fallback) + extra;
}

export async function sendDetails(prev: DetailsState, fd: FormData): Promise<DetailsState> {
  const kind = (["trial", "register", "enquiry"] as const).find((k) => k === str(fd, "kind")) as
    | SiteFormKind
    | undefined;
  const stamp = str(fd, "stamp");
  const n = prev.n + 1;
  if (!kind || !stamp) return { error: "invalid", fields: [], stamp: null, n, next: null };
  const channel: SiteFormChannel = str(fd, "channel") === "sms" ? "sms" : "email";
  const answers = fd
    .getAll("q")
    .filter((v): v is string => typeof v === "string")
    .flatMap((id) =>
      fd
        .getAll(`q:${id}`)
        .filter((v): v is string => typeof v === "string" && v.trim() !== "")
        .map((value) => ({ id, value: value.slice(0, 200) })),
    );
  const version = Number(str(fd, "questionsVersion"));
  const res = await startForm({
    kind,
    locale: localeOf(str(fd, "locale")),
    stamp,
    challenge: orNull(str(fd, "cf-turnstile-response")),
    // One request per drawn form: a double submit of the same stamp is the same request.
    idempotencyKey: createHash("sha256").update(`form|${stamp}`).digest("base64url").slice(0, 40),
    channel,
    choice: {
      trial: kind === "trial" && str(fd, "trial") !== "none" ? orNull(str(fd, "trial")) : null,
      programme: orNull(str(fd, "programme")),
      branch: orNull(str(fd, "branch")),
      sport: orNull(str(fd, "sport")),
    },
    details: {
      name: str(fd, "name"),
      email: orNull(str(fd, "email")),
      phone: orNull(str(fd, "phone")),
      childFirstName: orNull(str(fd, "childFirstName")),
      ageBand: orNull(str(fd, "ageBand")),
      birthYear: /^\d{4}$/.test(str(fd, "birthYear")) ? Number(str(fd, "birthYear")) : null,
      message: orNull(str(fd, "message")),
    },
    forWhom: str(fd, "forWhom") === "self" ? "self" : "child",
    answers,
    questionsKey: orNull(str(fd, "questionsKey")),
    questionsVersion: Number.isInteger(version) && version > 0 ? version : null,
    // The ids of the ticked boxes, never a count: the server decides which are required.
    ticked: kind === "register" ? tickedOf(fd) : undefined,
    embed: embedOf(fd),
  });
  if (!res) return { error: "unavailable", fields: [], stamp: null, n, next: null };
  if (res.ok && res.handle) {
    // A form already sent once answers "we already have this request".
    const next = pathOf(
      fd,
      res.view?.status === "sent" ? "done" : "confirm",
      res.handle,
      res.view?.duplicate ? "&again=1" : "",
    );
    // With script the client navigates (see move-on.ts); without it, the post is answered with a 303.
    if (str(fd, "js") === "1") return { error: null, fields: [], stamp: null, n, next };
    redirect(next);
  }
  let fresh: string | null = null;
  if (res.error === "stale" || res.error === "challenge_failed") {
    const cfg = await formsConfig(kind);
    fresh = cfg?.stamp || null;
  }
  return { error: res.error ?? "unavailable", fields: res.fields, stamp: fresh, n, next: null };
}

export async function codeStep(prev: CodeState, fd: FormData): Promise<CodeState> {
  const handle = handleOf(str(fd, "h"));
  const n = prev.n + 1;
  if (!handle) return { error: "expired", view: null, intent: null, n, done: null };
  const intent =
    str(fd, "intent") === "resend"
      ? "resend"
      : str(fd, "intent") === "switch"
        ? "switch"
        : "confirm";
  const res =
    intent === "confirm"
      ? await confirmForm(handle, codeDigits(str(fd, "code"), 6), embedOf(fd))
      : await resendForm(
          handle,
          intent === "switch" ? (str(fd, "channel") === "sms" ? "sms" : "email") : null,
          embedOf(fd),
        );
  if (!res) return { error: "unavailable", view: prev.view, intent, n, done: null };
  if (intent === "confirm" && res.ok && res.view?.status === "sent")
    return { error: null, view: res.view, intent, n, done: pathOf(fd, "done", handle) };
  return { error: res.error, view: res.view ?? prev.view, intent, n, done: null };
}
