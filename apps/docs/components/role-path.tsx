"use client";

import Link from "fumadocs-core/link";
import { useMemo, useSyncExternalStore } from "react";

import { CHROME, fill } from "@/lib/chrome-copy";
import type { Lang } from "@/lib/i18n";

import { LineIcon } from "./line-icons";
import { Badge } from "./status-badge";

/** One page of a role path, resolved on the server (components/mdx.tsx). */
export interface RolePathStep {
  url: string;
  title: string;
  /** Where the page's work happens ("Console and app"), from its `appliesTo`. */
  where: string;
  minutes: number;
}

/** The ticks are a reading aid kept in this browser only, under one fixed key per role: no id. */
function storageKey(role: string): string {
  return `help.role-path.${role}`;
}

/** Listeners of this tab (the `storage` event covers the reader's other tabs). */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readRaw(role: string): string {
  try {
    return window.localStorage.getItem(storageKey(role)) ?? "[]";
  } catch {
    return "[]";
  }
}

function parseTicks(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeTicks(role: string, ticks: readonly string[]): void {
  try {
    window.localStorage.setItem(storageKey(role), JSON.stringify(ticks));
  } catch {
    // A private window or blocked storage: nothing is kept, the path shows unticked.
  }
  for (const listener of listeners) listener();
}

/**
 * A role path (MDX `<RolePath>` on a role's Start here page; Help canvas v3 "custom 4"): the
 * pages in order, each with where it is done and how long it takes, a tick per page, the progress
 * as slanted segments and "Next for you" on the first page not yet ticked. Ticks stay on this
 * device (localStorage, one fixed key per role, never an id) and nothing leaves the browser; the
 * server render shows nothing ticked (`useSyncExternalStore`'s server snapshot).
 */
export function RolePath({
  lang,
  role,
  steps,
}: {
  lang: Lang;
  role: string;
  steps: readonly RolePathStep[];
}) {
  const words = CHROME[lang].rolePath;
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(role),
    () => "[]",
  );
  const ticks = useMemo(() => parseTicks(raw), [raw]);
  const done = steps.filter((s) => ticks.includes(s.url)).length;
  const next = steps.find((s) => !ticks.includes(s.url));

  function toggle(url: string) {
    writeTicks(role, ticks.includes(url) ? ticks.filter((t) => t !== url) : [...ticks, url]);
  }

  return (
    <section className="help-path not-prose">
      <h2 className="help-path-title">{words.title}</h2>
      <div className="help-path-progress">
        <span className="help-path-count">
          {fill(words.progress, { done, total: steps.length })}
        </span>
        <span className="help-path-note">{words.savedHere}</span>
      </div>
      <div
        aria-label={words.progressLabel}
        aria-valuemax={steps.length}
        aria-valuemin={0}
        aria-valuenow={done}
        className="help-prog"
        role="progressbar"
      >
        {steps.map((s) => (
          <i key={s.url} data-done={ticks.includes(s.url) || undefined} />
        ))}
      </div>
      <ol className="help-path-list">
        {steps.map((s, i) => {
          const ticked = ticks.includes(s.url);
          const now = next?.url === s.url;
          return (
            <li
              key={s.url}
              className="help-pstep"
              data-state={ticked ? "done" : now ? "now" : undefined}
            >
              <button
                aria-label={fill(words.mark, { n: i + 1, title: s.title })}
                aria-pressed={ticked}
                className="help-pstep-n"
                type="button"
                onClick={() => toggle(s.url)}
              >
                {ticked ? <LineIcon name="check" size={18} strokeWidth={2.6} /> : i + 1}
              </button>
              <Link className="help-pstep-link" href={s.url}>
                <span className="help-pstep-t">{s.title}</span>
                <span className="help-pstep-d">{s.where}</span>
              </Link>
              <span className="help-pstep-meta">
                {ticked ? (
                  <Badge small tone="done">
                    {words.done}
                  </Badge>
                ) : now ? (
                  <Badge small tone="next">
                    {words.next}
                  </Badge>
                ) : null}
                <span className="help-pstep-min">
                  <LineIcon name="clock" size={13} strokeWidth={2.3} />
                  {fill(words.minutes, { n: s.minutes })}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
