import type { SiteFormField, SiteFormFieldError } from "@academorix/domain";

import type { FormsStrings } from "@/src/functions/words.function";

import { Ic } from "../icons";
import { SiteNavLink } from "../nav-link";

/*
 * Small pieces the form pages and their client forms share (canvas SiteTrialBook, SiteTrialCode):
 * the step head with the brand's speed bars, a field error line (icon and words), and the
 * "by phone" block of a paused or refused request. No hooks: usable on both sides.
 */

/**
 * The form fields' sheet (styles/v3/fields: the select look, ACA-1019; the consent line,
 * ACA-1022; the radio line, ACA-2652), linked by every form that can draw one of those fields;
 * React puts it in the head once, however many ask. Bump `v` when the sheet changes.
 */
export function FieldsSheet() {
  return <link href="/v3/generated/fields.css?v=3" precedence="default" rel="stylesheet" />;
}

export function StepHead({
  s,
  n,
  total = 4,
  name,
  title,
  lead,
  id,
  level = "h1",
}: {
  s: FormsStrings;
  n: number | null;
  total?: number;
  name?: string;
  title: string;
  lead?: string | null;
  id?: string;
  /** The page's h1, or an h2 when the form is a section of another page. */
  level?: "h1" | "h2";
}) {
  const H = level;
  return (
    <div className="st-stephead">
      {n ? (
        <>
          <span className="st-eyebrow">
            {s.stepOf.replace("{n}", String(n)).replace("{total}", String(total))}
            {name ? ` · ${name}` : ""}
          </span>
          <div aria-hidden="true" className="segs">
            {Array.from({ length: total }, (_, i) => (
              <span className={i < n ? "speed done" : "speed"} key={i}>
                <i />
              </span>
            ))}
          </div>
        </>
      ) : null}
      <H className={level === "h1" ? "st-h1" : "st-h2"} id={id}>
        {title}
      </H>
      {lead ? <p className="st-body st-muted">{lead}</p> : null}
    </div>
  );
}

export function FieldError({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <span className="st-err" role="alert">
      <Ic name="warning" size={16} />
      {text}
    </span>
  );
}

/** The first error code per field. */
export function fieldErrors(
  fields: readonly { field: SiteFormField; code: SiteFormFieldError }[],
): Map<SiteFormField, SiteFormFieldError> {
  const m = new Map<SiteFormField, SiteFormFieldError>();
  for (const f of fields) if (!m.has(f.field)) m.set(f.field, f.code);
  return m;
}

/** "Let's do this by phone": a request refused for this network, nothing kept. */
export function CallBlock({
  title,
  notice,
  body,
  call,
  href,
  hours,
}: {
  title: string;
  notice: string;
  body: string;
  call: string | null;
  href: string | null;
  hours?: string | null;
}) {
  return (
    <div className="bf-main">
      <div className="st-stack">
        <h1 className="st-h1">{title}</h1>
        <div className="notice bad" role="alert">
          <Ic name="warning" size={18} />
          <span>{notice}</span>
        </div>
        <p className="st-small st-muted">{body}</p>
        {call && href ? (
          <div className="st-actions">
            {/* spa: `href` is the academy's tel: hand-off */}
            <SiteNavLink plain className="st-btn" href={href}>
              <Ic name="phone" size={16} />
              {call}
            </SiteNavLink>
          </div>
        ) : null}
        {hours ? <span className="st-meta">{hours}</span> : null}
      </div>
    </div>
  );
}
