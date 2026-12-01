/**
 * Background check (`/pricing/add-ons/background-check`, boards LandAddOnBackgroundCheckP1 / P2 and
 * the three phone parts). Its own parts:
 *
 *   BgHero          paper stage (the shield backdrop was dropped from the board, 16 Nov). A credential card (tilted by the
 *                   brand lean) beside a three-point timeline. Once: the timeline fills one point at
 *                   a time (Requested 0.3 s, In progress 1.1 s with its connector drawing, Clear
 *                   1.9 s) and the card flips in 3D from its Requested face to its Clear face at
 *                   2.1 s (1.1 s, a small lift mid-flip). One slow loop: a ring on the Clear dot,
 *                   only while the stage is in view. It rests on Clear, valid to Nov 2027.
 *   BgCredentials   a Night stage: the credentials list (checks, licences, first aid), the expiry
 *                   reminder, what Academorix keeps and what stays in the document store.
 *   BgPrivacy       paper: only the last four of a reference are kept.
 *
 * The pictures answer a press (ui.md "Frames"; `kit/example-picture`, local state only, back as drawn
 * after 20 s untouched): the hero's card turns over on a press (./flip-client); in the credentials
 * list each person opens their row's detail in a drawer over the list and each action button shows
 * the example note, as the reminder's button does. The privacy field has no control and stays a
 * picture.
 *
 * Shared parts are in `../shared`. CSS: `src/styles/land/addons-developer-tools.css`, every class `.ao-bg-`.
 */
import { Bell, Check, Lock, ShieldCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoBgCredentialsSection,
  AoBgHeroSection,
  AoBgPrivacySection,
  AoCredCell,
} from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExamplePicture, PictureOpen, PicturePress } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { LiveMoment } from "#components/land/kit/motion";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";
import { FlipCard } from "./flip-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/**
 * One face of the card: the person, and either the requested or the cleared state. Drawn: the card's
 * name says the face it shows (./flip-client).
 */
function Face({ s, back }: { s: AoBgHeroSection["card"]; back?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("ao-bg-face", back && "b")}>
      <span className="ao-bg-ch">
        <span className="ao-bg-shield">
          <ShieldCheck />
        </span>
        <span>
          <b>{s.title}</b>
          <small>{s.sub}</small>
        </span>
        <ToneChip mark={back ? undefined : "none"} tone={back ? "ok" : "none"}>
          {back ? s.back.status : s.front.status}
        </ToneChip>
      </span>
      <span className="ao-bg-who">
        {/* A person: their cast character (never initials); the card is hidden, the name beside it. */}
        <LandPerson
          className="ao-bg-av"
          decorative
          demoId={demoPeople("background-check", [s.person])(s.person)}
          name={s.person}
        />
        <span>
          <b>{s.person}</b>
          <small>{s.role}</small>
        </span>
      </span>
      <span className="ao-bg-kv">
        <small>{s.statusLabel}</small>
        <b>{back ? s.back.valid : s.front.status}</b>
        <small>{s.referenceLabel}</small>
        <b className={cn(!back && "ao-bg-none")}>{back ? s.back.reference : s.front.reference}</b>
      </span>
      <span aria-hidden="true" className="ao-bg-bars">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

export function BgHero({ section: s, site }: SectionProps<AoBgHeroSection>) {
  return (
    <AddOnHeroShell className="ao-bg-hero" section={s} site={site}>
      <div className="ld-wrap ao-bg-stage">
        <LiveMoment className="ao-bg-scene" duration={4800}>
          <div className="contents">
            <ol className="ao-bg-tl">
              {s.timeline.map((t, i) => (
                <li key={t.title} style={{ "--k": i } as Vars}>
                  <span aria-hidden="true" className="ao-bg-pt">
                    <Check />
                  </span>
                  <span>
                    <b>{t.title}</b>
                    <small>{t.text}</small>
                  </span>
                </li>
              ))}
            </ol>
            <ExamplePicture className="ao-bg-card" label={s.alt}>
              <FlipCard
                backLabel={`${s.card.title} · ${s.card.person}: ${s.card.back.status}, ${s.card.back.valid}`}
                frontLabel={`${s.card.title} · ${s.card.person}: ${s.card.front.status}`}
              >
                <Face s={s.card} />
                <Face back s={s.card} />
              </FlipCard>
            </ExamplePicture>
          </div>
        </LiveMoment>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── credentials ───────────────────────────────────────────────────────────────────────── */

function Cell({ c, label, who }: { c: AoCredCell; label: string; who: string }) {
  return (
    <span className="ao-bg-cell" data-label={label}>
      <span className="ao-bg-cs">
        <ToneChip tone={c.tone}>{c.text}</ToneChip>
        {c.action ? (
          <PicturePress className="ao-bg-btn" label={`${c.action}: ${who} · ${label}`}>
            {c.action}
          </PicturePress>
        ) : null}
      </span>
      {c.note ? <small>{c.note}</small> : null}
      {c.extra ? <b className="ao-bg-extra">{c.extra}</b> : null}
    </span>
  );
}

/** A person's row as its detail: role, flag, and each credential with its note. */
function RowDetail({
  r,
  c,
}: {
  r: AoBgCredentialsSection["rows"][number];
  c: AoBgCredentialsSection["columns"];
}) {
  const cells = [
    [c.check, r.check],
    [c.licence, r.licence],
    [c.firstAid, r.firstAid],
  ] as const;
  return (
    <span className="flex flex-col items-start gap-3">
      <span className="text-muted">{r.role}</span>
      {r.flag ? <ToneChip tone="bad">{r.flag}</ToneChip> : null}
      {cells.map(([label, cell]) => (
        <span key={label} className="flex flex-col items-start gap-1">
          <small className="text-muted">{label}</small>
          <ToneChip tone={cell.tone}>{cell.text}</ToneChip>
          {cell.note ? <small>{cell.note}</small> : null}
          {cell.extra ? <b>{cell.extra}</b> : null}
        </span>
      ))}
    </span>
  );
}

export function BgCredentials({ section: s }: SectionProps<AoBgCredentialsSection>) {
  // The same people, numbered in the order they appear (the hero's person is the list's first).
  const faceOf = demoPeople(
    "background-check",
    s.rows.map((r) => r.name),
  );
  const id = `${s._key}-h`;
  const c = s.columns;
  return (
    <section
      aria-labelledby={id}
      className="ld-sec ld-band dark ao-bg-cred"
      id={s.anchor ?? "credentials"}
    >
      <div className="ld-wrap">
        <div className="ao-bg-chead">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <p className="ld-lead text-muted">{s.body}</p>
        </div>
        <ExamplePicture className="ao-bg-list" label={s.alt}>
          <ul className="ao-bg-stats">
            {s.stats.map((t) => (
              <li className={`ao-bg-stat ${t.tone}`} key={t.label}>
                <b>{t.n}</b>
                <span>{t.label}</span>
                <small>{t.text}</small>
              </li>
            ))}
          </ul>
          <div className="ao-bg-table">
            <div className="ao-bg-th">
              <span>{c.person}</span>
              <span>{c.check}</span>
              <span>{c.licence}</span>
              <span>{c.firstAid}</span>
            </div>
            {s.rows.map((r) => (
              <div className={cn("ao-bg-tr", r.selected && "sel")} key={r.name}>
                <PictureOpen
                  className="ao-bg-p rounded-(--radius) text-start"
                  detail={<RowDetail c={c} r={r} />}
                  title={r.name}
                >
                  <LandPerson
                    className="ao-bg-av"
                    decorative
                    demoId={faceOf(r.name)}
                    name={r.name}
                  />
                  <span>
                    <b>{r.name}</b>
                    <small>{r.role}</small>
                    {r.flag ? <ToneChip tone="bad">{r.flag}</ToneChip> : null}
                  </span>
                </PictureOpen>
                <Cell c={r.check} label={c.check} who={r.name} />
                <Cell c={r.licence} label={c.licence} who={r.name} />
                <Cell c={r.firstAid} label={c.firstAid} who={r.name} />
              </div>
            ))}
          </div>
        </ExamplePicture>
        <div className="ao-bg-three">
          <ExamplePicture className="ao-bg-rem">
            <span className="ao-bg-remt">
              <Bell aria-hidden="true" />
              <b>{s.reminder.title}</b>
            </span>
            <p>{s.reminder.text}</p>
            <PicturePress className="ao-bg-btn self-start">{s.reminder.action}</PicturePress>
          </ExamplePicture>
          <div className="ao-bg-keeps">
            <small>{s.keeps.label}</small>
            <span className="ao-bg-l4">
              <span aria-hidden="true" className="ao-bg-dots">
                <i />
                <i />
                <i />
                <i />
              </span>
              <b>{s.keeps.last4}</b>
            </span>
            <p>{s.keeps.text}</p>
          </div>
          <div className="ao-bg-stays">
            <small>{s.stays.label}</small>
            <Lock aria-hidden="true" />
            <p>{s.stays.text}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ─── privacy ───────────────────────────────────────────────────────────────────────────── */

export function BgPrivacy({ section: s }: SectionProps<AoBgPrivacySection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-bg-priv" id={s.anchor ?? "privacy"}>
      <div className="ld-wrap ao-bg-pgrid">
        <div className="ao-bg-pcopy">
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <div aria-label={s.alt} className="ao-bg-field" role="img">
            <div aria-hidden="true" className="contents">
              <small>{s.field.label}</small>
              <span className="ao-bg-l4">
                <span className="ao-bg-dots">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <b>{s.field.last4}</b>
              </span>
              <span className="ao-bg-pnote">
                <Lock />
                {s.field.note}
              </span>
            </div>
          </div>
          <p className="ao-bg-every">{s.everywhere}</p>
        </div>
        <div className="ao-bg-who2">
          <h3>{s.who.title}</h3>
          <dl>
            {s.who.rows.map((r) => (
              <div key={r.what}>
                <dt>{r.what}</dt>
                <dd>{r.who}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
