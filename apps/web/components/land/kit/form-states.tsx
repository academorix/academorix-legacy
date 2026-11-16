"use client";

/**
 * The parts every landing form shares for its states (board LandFormStates; PAGE-TYPES 22): the
 * answer of a form endpoint read into one of a few kinds (`postForm`), the message under a field
 * (icon and words, never colour alone), the banner above the fields for a server error or a rate
 * limit, the round tile of a sent / already / error line, and the countdown of a rate limit.
 * Words come from the caller's content document; nothing here is a word a visitor reads.
 */
import {
  ArrowRotateRight,
  CircleCheck,
  CircleInfo,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useEffect, useState, type ReactNode } from "react";

import { PAGE_LOCALE_HEADER } from "@/lib/forms/acknowledge";
import { localeOfPath } from "@/lib/i18n/locale";
import type { FormServerCopy } from "@/lib/marketing/content";

/** What a form endpoint answered, in the few kinds a form has a state for. */
export type FormAnswer =
  /** `200 { ok: true }`; `reference` when the endpoint names the request. */
  | { kind: "sent"; reference?: string }
  /** `200 { ok: true, already: true }`: the endpoint's idempotent answer for a known address. */
  | { kind: "already" }
  /** `400 { errors }`: field messages from the shared schema. */
  | { kind: "invalid"; errors: Record<string, string> }
  /** `429`: wait `retryAfter` seconds. */
  | { kind: "limit"; retryAfter: number }
  /** Anything else: the server could not take it (`failure` picks the words). */
  | { kind: "failed"; failure: keyof FormServerCopy };

const FAILURES: Record<string, keyof FormServerCopy> = {
  unavailable: "unavailable",
  delivery_failed: "deliveryFailed",
};

/** Seconds to wait when a 429 names no `Retry-After`. */
const DEFAULT_WAIT = 60;

/** Post a form's JSON to its endpoint (with the page's language) and read the answer. */
export async function postForm(url: string, values: Record<string, unknown>): Promise<FormAnswer> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [PAGE_LOCALE_HEADER]: localeOfPath(window.location.pathname),
      },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      already?: boolean;
      reference?: string;
      error?: string;
      errors?: Record<string, string>;
    };
    if (res.ok && body.ok) {
      if (body.already === true) return { kind: "already" };
      return { kind: "sent", reference: body.reference };
    }
    if (res.status === 429 || body.error === "rate_limited") {
      const wait = Number(res.headers.get("Retry-After"));
      return { kind: "limit", retryAfter: wait > 0 ? Math.ceil(wait) : DEFAULT_WAIT };
    }
    if (body.errors && Object.keys(body.errors).length)
      return { kind: "invalid", errors: body.errors };
    const failure =
      FAILURES[body.error ?? ""] ??
      (res.status === 404 || res.status === 503
        ? "unavailable"
        : res.status >= 500
          ? "deliveryFailed"
          : "invalid");
    return { kind: "failed", failure };
  } catch {
    return {
      kind: "failed",
      failure:
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : "deliveryFailed",
    };
  }
}

/** `m:ss` for a countdown ("0:42"). Digits stay Latin in every language. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Counts `seconds` down to 0, one step a second, while the tab is open. `null` is "no wait". It
 * restarts whenever `seconds` changes (a new limit), so the same number twice needs `key`.
 */
export function useCountdown(seconds: number | null, key?: unknown): number {
  const [st, setSt] = useState<{ seconds: number | null; key: unknown; left: number }>({
    seconds,
    key,
    left: seconds ?? 0,
  });
  useEffect(() => {
    if (seconds === null) {
      setSt({ seconds, key, left: 0 });
      return;
    }
    const until = Date.now() + seconds * 1000;
    setSt({ seconds, key, left: seconds });
    const tick = window.setInterval(() => {
      const rest = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSt({ seconds, key, left: rest });
      if (rest === 0) window.clearInterval(tick);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [seconds, key]);
  // On the render where a new wait arrives the state still holds the old one: use the new number.
  return st.seconds === seconds && st.key === key ? st.left : (seconds ?? 0);
}

/** The message under a field: an icon and words (colour is never the only signal). */
export function FieldNote({
  children,
  id,
  className,
}: {
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <span className={cn("fs-note", className)} id={id}>
      <TriangleExclamation aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/**
 * The banner above a form's fields: a server error (`error`, the danger edge) or a rate limit
 * (`limit`, the warning tone). Announced as an alert; the visitor's text stays below it.
 */
export function FormBanner({
  tone,
  title,
  children,
  id,
}: {
  tone: "error" | "limit";
  title: string;
  children?: ReactNode;
  id?: string;
}) {
  const Icon = tone === "limit" ? Clock : TriangleExclamation;
  return (
    <div className="fs-banner" data-tone={tone} id={id} role="alert">
      <Icon aria-hidden="true" />
      <div>
        <p className="fs-banner-t">{title}</p>
        {children ? <p className="fs-banner-b">{children}</p> : null}
      </div>
    </div>
  );
}

/** The round tile that opens a sent / already / error line. */
export function StateTile({
  tone,
  size = "md",
}: {
  tone: "ok" | "info" | "error";
  size?: "sm" | "md";
}) {
  const Icon = tone === "ok" ? CircleCheck : tone === "info" ? CircleInfo : TriangleExclamation;
  return (
    <span aria-hidden="true" className="fs-tile" data-size={size} data-tone={tone}>
      <Icon />
    </span>
  );
}

/** The icon a retry button carries. */
export function RetryIcon() {
  // rtl-physical: a clockwise retry arrow is a rotation, not a direction
  return <ArrowRotateRight aria-hidden="true" className="fs-retry-i" />;
}
