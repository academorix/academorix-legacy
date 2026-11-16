/**
 * Background check (`/pricing/add-ons/background-check`, boards LandAddOnBackgroundCheckP1 / P2 and
 * the three phone parts). Its own parts:
 *
 *   BgHero          paper stage with a pale shield of tick stripes. A credential card (tilted by the
 *                   brand lean) beside a three-point timeline. Once: the timeline fills one point at
 *                   a time (Requested 0.3 s, In progress 1.1 s with its connector drawing, Clear
 *                   1.9 s) and the card flips in 3D from its Requested face to its Clear face at
 *                   2.1 s (1.1 s, a small lift mid-flip). One slow loop: a ring on the Clear dot,
 *                   only while the stage is in view. It rests on Clear, valid to Nov 2027.
 *   BgCredentials   a Night stage: the credentials list (checks, licences, first aid), the expiry
 *                   reminder, what Academorix keeps and what stays in the document store.
 *   BgPrivacy       paper: only the last four of a reference are kept.
 *
 * Shared parts are in `../shared`. CSS: `styles/land/addons-developer-tools.css`, every class `.ao-bg-`.
 */
import { Bell, Check, Lock, ShieldCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoBgCredentialsSection,
  AoBgHeroSection,
  AoBgPrivacySection,
  AoCredCell,
} from "@/lib/marketing/content";

import { Head } from "../../../kit/base";
import { LiveMoment, MotionRuntime } from "../../../kit/motion";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** One face of the card: the person, and either the requested or the cleared state. */
function Face({ s, back }: { s: AoBgHeroSection["card"]; back?: boolean }) {
  return (
    <span className={cn("ao-bg-face", back && "b")}>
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
        <i>{s.initials}</i>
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

/** The pale shield behind the hero: tick stripes at the brand lean inside, a thin outline round it. */
function ShieldBg() {
  const d = "M300 18 L564 108 V338 C564 520 452 640 300 692 C148 640 36 520 36 338 V108 Z";
  return (
    <svg aria-hidden="true" className="ao-bg-shieldbg" viewBox="0 0 600 700">
      <defs>
        <clipPath id="ao-bg-sh-clip">
          <path d={d} />
        </clipPath>
        <pattern
          height="64"
          id="ao-bg-sh-pat"
          patternTransform="skewX(-12)"
          patternUnits="userSpaceOnUse"
          width="52"
        >
          <rect fill="currentColor" height="64" width="16" />
        </pattern>
      </defs>
      <g clipPath="url(#ao-bg-sh-clip)" opacity={0.07}>
        <rect fill="url(#ao-bg-sh-pat)" height="700" width="600" />
      </g>
      <path d={d} fill="none" stroke="currentColor" strokeOpacity={0.28} strokeWidth={2} />
    </svg>
  );
}

export function BgHero({ section: s, site }: SectionProps<AoBgHeroSection>) {
  return (
    <AddOnHeroShell bg={<ShieldBg />} className="ao-bg-hero" section={s} site={site}>
      <MotionRuntime />
      <div className="ld-wrap ao-bg-stage">
        <LiveMoment className="ao-bg-scene" duration={4800} label={s.alt}>
          <div aria-hidden="true" className="contents">
            <ol className="ao-bg-tl">
              {s.timeline.map((t, i) => (
                <li key={t.title} style={{ "--k": i } as Vars}>
                  <span className="ao-bg-pt">
                    <Check />
                  </span>
                  <span>
                    <b>{t.title}</b>
                    <small>{t.text}</small>
                  </span>
                </li>
              ))}
            </ol>
            <div className="ao-bg-card">
              <div className="ao-bg-flip">
                <Face s={s.card} />
                <Face back s={s.card} />
              </div>
            </div>
          </div>
        </LiveMoment>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── credentials ───────────────────────────────────────────────────────────────────────── */

function Cell({ c, label }: { c: AoCredCell; label: string }) {
  return (
    <span className="ao-bg-cell" data-label={label}>
      <span className="ao-bg-cs">
        <ToneChip tone={c.tone}>{c.text}</ToneChip>
        {c.action ? <span className="ao-bg-btn">{c.action}</span> : null}
      </span>
      {c.note ? <small>{c.note}</small> : null}
      {c.extra ? <b className="ao-bg-extra">{c.extra}</b> : null}
    </span>
  );
}

export function BgCredentials({ section: s }: SectionProps<AoBgCredentialsSection>) {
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
        <div aria-label={s.alt} className="ao-bg-list" role="img">
          <div aria-hidden="true" className="contents">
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
                  <span className="ao-bg-p">
                    <i>{r.initials}</i>
                    <span>
                      <b>{r.name}</b>
                      <small>{r.role}</small>
                      {r.flag ? <ToneChip tone="bad">{r.flag}</ToneChip> : null}
                    </span>
                  </span>
                  <Cell c={r.check} label={c.check} />
                  <Cell c={r.licence} label={c.licence} />
                  <Cell c={r.firstAid} label={c.firstAid} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="ao-bg-three">
          <div className="ao-bg-rem">
            <span className="ao-bg-remt">
              <Bell aria-hidden="true" />
              <b>{s.reminder.title}</b>
            </span>
            <p>{s.reminder.text}</p>
            <span aria-hidden="true" className="ao-bg-btn">
              {s.reminder.action}
            </span>
          </div>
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
