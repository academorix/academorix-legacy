"use client";

/**
 * The parts every landing form shares for its states (board LandFormStates; PAGE-TYPES 22): the
 * message under a field (icon and words, never colour alone), the banner above the fields for a
 * server error or a rate limit, the round tile of a sent / already / error line, and the countdown of a rate limit.
 * Words come from the caller's content document; nothing here is a word a visitor reads. The post
 * and the reading of its answer are `src/functions/forms/post.function.ts`.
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
  // A new wait (another limit, or the same one under a new key) starts over while rendering, so the
  // first render of it already shows the new number, never the old one.
  if (!Object.is(st.seconds, seconds) || !Object.is(st.key, key)) {
    setSt({ seconds, key, left: seconds ?? 0 });
  }
  useEffect(() => {
    if (seconds === null) return;
    const until = Date.now() + seconds * 1000;
    const tick = window.setInterval(() => {
      const rest = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSt({ seconds, key, left: rest });
      if (rest === 0) window.clearInterval(tick);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [seconds, key]);
  return Object.is(st.seconds, seconds) && Object.is(st.key, key) ? st.left : (seconds ?? 0);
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
