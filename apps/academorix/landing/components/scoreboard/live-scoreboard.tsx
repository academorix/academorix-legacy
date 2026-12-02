"use client";

import type { PublicScoreboard } from "@academorix/api";
import { useEffect, useState } from "react";

import { Bars, Eyebrow, Title } from "@/src/components/land/kit/base";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { dropHeldToken, heldFragmentToken } from "@/src/functions/fragment-token";
import { fill } from "@/src/constants/marketing/copy.constant";
import type { ScoreboardLabels } from "@/src/functions/scoreboard/labels";
import { nextLiveRefreshMs } from "@/src/functions/scoreboard/live-refresh";

/**
 * The live score of `/live#token=…` (L-C1; ACA-2952 u5: the token in the FRAGMENT). The server never
 * sees the token in an address: this reads it in the browser, takes it out of the address bar at
 * once (`heldFragmentToken`, which also holds it for this tab so a reload keeps the score) and POSTs
 * it to `/api/live` in the body. It re-reads every 20 seconds while the tab is visible and the match
 * is on, and stops at full time. Nothing moves: the numbers change in place and the "Updated" line
 * is announced politely. A dead link (ended, stopped, unknown) drops the held token.
 */

/** Held for this tab for six hours: a match, its breaks and the drive home. */
export const LIVE_HOLD_KEY = "academorix.live";
const LIVE_HOLD_MS = 6 * 60 * 60 * 1000;

const PHASES = ["not_started", "live", "break", "full_time"] as const;
type Phase = (typeof PHASES)[number];
const phaseOf = (raw: string): Phase => PHASES.find((p) => p === raw) ?? "not_started";

/** What the page knows: still asking, the view, or no live score behind this link. */
type Answer =
  | { kind: "loading" }
  | { kind: "view"; view: PublicScoreboard; at: Date }
  | { kind: "none" };

/** The score for a token, by POST (never a URL); null for anything but a live view. */
export async function readLiveScore(
  token: string,
  f: typeof fetch = fetch,
): Promise<PublicScoreboard | null> {
  try {
    const res = await f("/api/live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { scoreboard?: PublicScoreboard | null };
    return body.scoreboard ?? null;
  } catch {
    return null;
  }
}

function teamLine(v: PublicScoreboard, labels: ScoreboardLabels): string {
  return v.opponent ? fill(labels.versus, { team: v.teamName, opponent: v.opponent }) : v.teamName;
}

export function LiveScoreboard({
  labels,
  timeLocale,
}: {
  labels: ScoreboardLabels;
  /** The `Intl` tag the "Updated" time is written in. */
  timeLocale: string;
}) {
  const [answer, setAnswer] = useState<Answer>({ kind: "loading" });

  useEffect(() => {
    const token = heldFragmentToken(LIVE_HOLD_KEY, LIVE_HOLD_MS);
    if (!token) {
      setAnswer({ kind: "none" });
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const view = await readLiveScore(token);
      if (stopped) return;
      if (!view) {
        dropHeldToken(LIVE_HOLD_KEY);
        setAnswer({ kind: "none" });
        return;
      }
      setAnswer({ kind: "view", view, at: new Date() });
      if (phaseOf(view.phase) === "full_time") return;
      timer = setTimeout(tick, nextLiveRefreshMs());
    };
    const tick = () => {
      if (document.visibilityState === "visible") void read();
      else timer = setTimeout(tick, nextLiveRefreshMs());
    };
    void read();
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  if (answer.kind === "loading")
    return (
      <article aria-busy="true" className="ld-share-card dark">
        <span aria-hidden className="brand-pattern-slash-field ld-share-field" />
        <Eyebrow>{labels.eyebrow}</Eyebrow>
      </article>
    );

  if (answer.kind === "none")
    return (
      <article className="ld-share-card dark">
        <span aria-hidden className="brand-pattern-slash-field ld-share-field" />
        <Bars className="absolute end-6 top-8 max-sm:hidden" size="sm" />
        <Eyebrow>{labels.unavailableEyebrow}</Eyebrow>
        <Title as="h1" className="ld-flow-t" id="live-title" size="display">
          {labels.unavailableTitle}
        </Title>
        <p className="ld-lead text-muted">{labels.unavailableBody}</p>
        <BrandIllustration className="w-40 max-w-full" name="error" />
      </article>
    );

  const v = answer.view;
  const phase = phaseOf(v.phase);
  const now = answer.at.toLocaleTimeString(timeLocale, { hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <article className="ld-share-card dark">
        <span aria-hidden className="brand-pattern-slash-field ld-share-field" />
        <Bars className="absolute end-6 top-8 max-sm:hidden" size="sm" />
        <Eyebrow>{`${labels.eyebrow} · ${labels.phase[phase]}`}</Eyebrow>
        <Title as="h1" className="ld-flow-t" id="live-title" size="display">
          {teamLine(v, labels)}
        </Title>
        <div className="flex flex-col gap-4">
          {v.scoresHidden || v.ours === null || v.theirs === null ? (
            <p className="ld-lead text-muted">{labels.scoresHidden}</p>
          ) : (
            <p
              className="ld-h2 tabular-nums"
              aria-label={fill(labels.scoreA11y, {
                ours: String(v.ours),
                theirs: String(v.theirs),
              })}
            >
              <bdi>{`${v.ours} – ${v.theirs}`}</bdi>
              {phase === "live" ? (
                <span className="ld-lead ms-4 text-muted">
                  {fill(labels.minute, { minute: String(v.minute) })}
                </span>
              ) : null}
            </p>
          )}
          {!v.scoresHidden ? (
            <div className="flex flex-col gap-2">
              <h2 className="ld-h3">{labels.goals}</h2>
              {v.goals.length === 0 ? (
                <p className="ld-fine">{labels.noGoals}</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {v.goals.map((g, i) => (
                    <li key={`${g.period}-${g.minute}-${i}`} className="flex gap-3">
                      <span className="w-12 tabular-nums text-muted">
                        {fill(labels.minute, { minute: String(g.minute) })}
                      </span>
                      <span>{g.side === "ours" ? labels.goalOurs : labels.goalTheirs}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          <p className="ld-fine" aria-live="polite">
            {fill(labels.updated, { time: now })}
          </p>
        </div>
      </article>
      <p className="ld-fine -mt-6">{labels.privacyNote}</p>
    </>
  );
}
