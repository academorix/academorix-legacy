"use client";

/**
 * Illustrative product mockups for /safety. Pure presentation: each is wrapped in
 * `MockFrame` (role="img" + aria-label, inner markup hidden). No child faces anywhere —
 * people are pictogram tiles or abstract figures.
 */
import {
  ArrowRight,
  Bell,
  CircleCheck,
  Clock,
  EyeSlash,
  Flag,
  Lock,
  Persons,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  AccessLogSection,
  ConcernButtonSection,
  CredentialStatus,
  DataProtectionSection,
  EmergencyBroadcastSection,
  MedicalCardSection,
  MessagingRulesSection,
  PhotoConsentSection,
  RatioGuardSection,
  SafePickupSection,
  VerifiedCoachesSection,
} from "@/lib/marketing/content";

import { Badge, Status } from "../badge";
import { SportPattern } from "../sport-pattern";
import { cardCls } from "../sections/shell";
import { MockFrame, MockHeader, PersonTile } from "./parts";
import { useTx } from "@/components/site/use-tx";

const sub = "rounded-[6px] bg-surface-secondary/70 p-3";

/* ------------------------------------------------------------------ pickup */

/** A deterministic, QR-like 21×21 grid derived from `seed` (decorative, not scannable). */
function QrGlyph({ seed, className }: { seed: string; className?: string }) {
  const n = 21;
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const cells: [number, number][] = [];
  const finder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (finder(x, y)) continue;
      h = Math.imul(h ^ (x * 73 + y * 151), 2654435761) >>> 0;
      if (h % 5 < 2) cells.push([x, y]);
    }
  const eye = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect height={7} width={7} x={x} y={y} />
      <rect className="fill-surface" height={5} width={5} x={x + 1} y={y + 1} />
      <rect height={3} width={3} x={x + 2} y={y + 2} />
    </g>
  );
  return (
    <svg
      className={cn("fill-foreground", className)}
      shapeRendering="crispEdges"
      viewBox={`-1 -1 ${n + 2} ${n + 2}`}
    >
      <rect className="fill-surface" height={n + 2} width={n + 2} x={-1} y={-1} />
      {eye(0, 0)}
      {eye(n - 7, 0)}
      {eye(0, n - 7)}
      {cells.map(([x, y]) => (
        <rect key={`${x}.${y}`} height={1} width={1} x={x} y={y} />
      ))}
    </svg>
  );
}

export function PickupMockup({ section }: { section: SafePickupSection }) {
  const tx = useTx();
  const verified = section.authorised[1] ?? section.authorised[0];
  return (
    <MockFrame
      label={tx(
        "Illustration: {child}'s pickup list with {count} authorised people, a one-time pickup code the coach scans, and an unknown pickup being blocked with the designated lead alerted.",
        { child: section.childName, count: section.authorised.length },
      )}
      plain
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className={cn(cardCls, "p-4")}>
          <MockHeader
            meta={tx("Family app")}
            title={tx("{child}'s pickup list", { child: section.childName })}
          />
          <ul className="flex flex-col gap-3">
            {section.authorised.map((p) => (
              <li key={p.name} className="flex items-center gap-3">
                <PersonTile name={p.name} pictogram="guardian" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{p.name}</p>
                  <p className="truncate text-xs text-muted">{p.relation}</p>
                </div>
                <Status kind="ok">{tx("Allowed")}</Status>
              </li>
            ))}
          </ul>
          <p className="mt-4 rounded-(--radius) border border-dashed border-separator px-3 py-2 text-center text-xs font-semibold text-muted">
            {tx("+ Add a pickup person")}
          </p>
        </div>

        <div className={cn(cardCls, "flex flex-col p-4")}>
          <MockHeader
            aside={<Badge tone="neutral">{tx("Coach app")}</Badge>}
            meta={tx("End of session · 17:04")}
            title={tx("Scan pickup code")}
          />
          <div className="flex items-center gap-4">
            <div className="rounded-[6px] p-1.5 ring-1 ring-separator">
              <QrGlyph className="size-24" seed={section.code} />
            </div>
            <div className="min-w-0">
              <p className="type-label text-muted">{tx("Or type")}</p>
              <p className="font-mono text-2xl font-semibold tracking-wider tabular-nums">
                {section.code}
              </p>
              <p className="mt-1 text-xs text-muted">{section.codeExpiry}</p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-[6px] bg-success-soft p-3 text-success-soft-foreground">
            <PersonTile name={verified?.name ?? ""} size="sm" />
            <p className="min-w-0 flex-1 text-xs font-semibold">
              {tx("Verified: {name}", { name: verified?.name ?? "" })}
            </p>
            <CircleCheck aria-hidden className="size-4" />
          </div>
        </div>

        <div className={cn(cardCls, "p-4 ring-1 ring-danger/40 sm:col-span-2")}>
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-(--radius) border-2 border-dashed border-danger/50 text-lg font-bold text-danger">
              ?
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Status kind="danger">{section.blocked.title}</Status>
                <span className="text-xs text-muted tabular-nums">17:06</span>
              </div>
              <p className="mt-1.5 text-sm font-semibold">{section.blocked.detail}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                <Bell aria-hidden className="size-3.5" /> {section.blocked.alerted}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-(--radius) bg-default px-3 py-1.5 text-xs font-semibold text-muted line-through">
              <Lock aria-hidden className="size-3.5" /> {tx("Release child")}
            </span>
          </div>
        </div>
      </div>
    </MockFrame>
  );
}

/* -------------------------------------------------------------- access log */

export function AccessLogMockup({ section }: { section: AccessLogSection }) {
  const tx = useTx();
  return (
    <MockFrame
      label={tx("Illustration: a guardian's view of who opened {child}'s data — {entries}.", {
        child: section.childName,
        entries: section.entries
          .map((e) =>
            tx("{who} ({role}) opened {what}, {when}, reason: {why}", {
              who: e.who,
              role: e.role,
              what: e.what,
              when: e.when,
              why: e.why,
            }),
          )
          .join("; "),
      })}
    >
      <MockHeader
        aside={
          <span className="flex gap-1">
            <Badge tone="neutral">{tx("7 days")}</Badge>
            <Badge tone="example">{tx("30 days")}</Badge>
          </span>
        }
        meta={tx("From the audit log")}
        title={tx("Who viewed {child}'s data", { child: section.childName })}
      />
      <ol className="flex flex-col">
        {section.entries.map((e, i) => (
          <li key={e.who + e.when} className="relative flex gap-3 pb-5 last:pb-0">
            {i < section.entries.length - 1 ? (
              <span className="absolute start-[19px] top-10 bottom-1 w-px bg-separator" />
            ) : null}
            <PersonTile name={e.who} pictogram="coach" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm font-semibold">
                  {e.who} <span className="font-normal text-muted">· {e.role}</span>
                </p>
                <p className="text-xs text-muted tabular-nums">{e.when}</p>
              </div>
              <p className="mt-1 text-sm">
                {tx("Opened")} <strong className="font-semibold">{e.what}</strong>
              </p>
              <p className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-(--radius) bg-surface-secondary px-2 py-0.5 text-xs text-muted">
                <span className="font-semibold text-foreground">{tx("Why")}</span>
                <span className="truncate">{e.why}</span>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </MockFrame>
  );
}

/* ----------------------------------------------------------- photo consent */

/** An abstract figure: head circle and shoulders. Never a face. */
function Figure({ tint, blurred }: { tint: string; blurred?: boolean }) {
  return (
    <span className={cn("flex flex-col items-center", blurred && "blur-[7px] saturate-50")}>
      <span className={cn("size-7 rounded-full sm:size-9", tint)} />
      <span
        className={cn("mt-1 h-9 w-12 rounded-t-[22px] sm:h-12 sm:w-16 sm:rounded-t-[30px]", tint)}
      />
    </span>
  );
}

const FIGURE_TINTS = [
  "bg-(--programme-aquatic)",
  "bg-(--programme-individual)",
  "bg-(--programme-community)",
  "bg-(--programme-youth)",
  "bg-(--programme-academic)",
];

export function PhotoConsentMockup({ section }: { section: PhotoConsentSection }) {
  const tx = useTx();
  const without = section.athletes.filter((a) => !a.consent).map((a) => a.name);
  return (
    <MockFrame
      label={tx(
        "Illustration: a team photo of {count} abstract figures where {names} is automatically blurred for lack of photo consent, beside a consent center with {switches} switches and their history.",
        {
          count: section.athletes.length,
          names: without.join(", "),
          switches: section.toggles.length,
        },
      )}
      plain
    >
      <div className="grid gap-4 md:grid-cols-[1.25fr_1fr]">
        <div className={cn(cardCls, "overflow-hidden")}>
          <div className="relative overflow-hidden bg-(--programme-team) pt-14">
            <SportPattern className="absolute inset-0 size-full text-white/25" kind="pitch" />
            <div className="relative flex items-end justify-center gap-1.5 px-3 sm:gap-3">
              {section.athletes.map((a, i) => (
                <div key={a.name} className="relative flex flex-col items-center">
                  <Figure blurred={!a.consent} tint={FIGURE_TINTS[i % FIGURE_TINTS.length]!} />
                  {!a.consent ? (
                    <span className="absolute top-3 flex size-7 items-center justify-center rounded-full bg-night/80 text-chalk">
                      <EyeSlash className="size-3.5" />
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 p-3">
            <p className="text-xs font-semibold">{tx("U10 squad · team photo")}</p>
            <span className="inline-flex items-center gap-1 rounded-full bg-default px-2 py-0.5 text-[11px] font-semibold">
              <EyeSlash className="size-3" />{" "}
              {tx("{n} blurred: no photo consent", { n: without.length })}
            </span>
          </div>
        </div>

        <div className={cn(cardCls, "p-4")}>
          <MockHeader meta={tx("Family app")} title={tx("Consent center")} />
          <ul className="flex flex-col gap-3">
            {section.toggles.map((t) => (
              <li key={t.label} className="flex items-start gap-3">
                <span
                  className={cn(
                    "mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5",
                    t.on
                      ? "justify-end bg-accent shadow-[0_0_0_1.5px_var(--keyline)]"
                      : "justify-start bg-default ring-1 ring-foreground/20",
                  )}
                >
                  <span
                    className={cn(
                      "size-4 rounded-full",
                      t.on ? "bg-accent-foreground" : "bg-foreground/50",
                    )}
                  />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {t.label}{" "}
                    <span className="font-normal text-muted">· {t.on ? tx("On") : tx("Off")}</span>
                  </p>
                  <p className="flex items-center gap-1 text-xs text-muted">
                    <Clock className="size-3 shrink-0" /> {t.changed}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </MockFrame>
  );
}

/* ---------------------------------------------------------- verified coach */

const CRED: Record<CredentialStatus, { kind: "ok" | "warning" | "danger"; word: string }> = {
  valid: { kind: "ok", word: "Valid" },
  expiring: { kind: "warning", word: "Expires soon" },
  expired: { kind: "danger", word: "Expired" },
};

export function CoachesMockup({ section }: { section: VerifiedCoachesSection }) {
  const tx = useTx();
  return (
    <MockFrame
      label={tx("Illustration: coach credential board. {coaches}. Warning: {warning}", {
        coaches: section.coaches
          .map(
            (c) =>
              `${c.name}: ${c.credentials.map((x) => `${x.label} ${tx(CRED[x.status].word).toLocaleLowerCase()} (${x.expires})`).join(", ")}`,
          )
          .join(". "),
        warning: section.blockedMessage,
      })}
      plain
    >
      <div className="flex flex-col gap-4">
        {section.coaches.map((c) => {
          const verified = c.credentials.every((x) => x.status !== "expired");
          return (
            <div key={c.name} className={cn(cardCls, "p-4")}>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <PersonTile name={c.name} pictogram="coach" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{c.name}</p>
                  <p className="text-xs text-muted">{c.role}</p>
                </div>
                {verified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-volt px-2.5 py-0.5 text-[11px] font-bold text-ink shadow-[0_0_0_1.5px_var(--keyline)]">
                    <CircleCheck className="size-3" /> {tx("Verified coach")}
                  </span>
                ) : (
                  <Status kind="danger">{tx("Not verified")}</Status>
                )}
              </div>
              <ul className="divide-y divide-separator">
                {c.credentials.map((x) => (
                  <li
                    key={x.label}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                  >
                    <span className="text-sm">{x.label}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-muted tabular-nums">{x.expires}</span>
                      <Status kind={CRED[x.status].kind}>{tx(CRED[x.status].word)}</Status>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <div className="flex items-start gap-3 rounded-[6px] bg-danger-soft p-3 text-danger-soft-foreground">
          <TriangleExclamation className="mt-0.5 size-4 shrink-0" />
          <p className="text-sm">
            <strong className="font-semibold">{tx("Assignment blocked.")}</strong>{" "}
            {section.blockedMessage}
          </p>
        </div>
      </div>
    </MockFrame>
  );
}

/* ------------------------------------------------------------- ratio guard */

export function RatioMockup({ section }: { section: RatioGuardSection }) {
  const tx = useTx();
  const s = section.session;
  return (
    <MockFrame
      label={tx(
        "Illustration: ratio rules by age group ({rules}), and the {session} session flagged below ratio with {athletes} athletes and {coaches} of {required} coaches, its start button blocked.",
        {
          rules: section.rules.map((r) => `${r.group} ${r.ratio}`).join(", "),
          session: s.name,
          athletes: s.athletes,
          coaches: s.coaches,
          required: s.required,
        },
      )}
      plain
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_1.2fr]">
        <div className={cn(cardCls, "p-4")}>
          <MockHeader meta={tx("Academy settings")} title={tx("Ratio rules")} />
          <dl className="divide-y divide-separator">
            {section.rules.map((r) => (
              <div key={r.group} className="flex items-center justify-between gap-3 py-2">
                <dt className="text-sm">{r.group}</dt>
                <dd className="font-mono text-sm font-semibold tabular-nums">{r.ratio}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className={cn(cardCls, "flex flex-col gap-4 p-4 ring-1 ring-danger/40")}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">{s.name}</p>
              <p className="text-xs text-muted tabular-nums">{s.time}</p>
            </div>
            <Status kind="danger">{tx("Below ratio")}</Status>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className={sub}>
              <p className="type-label text-muted">{tx("Checked in")}</p>
              <p className="font-display text-4xl leading-none font-black tabular-nums">
                {s.athletes}
              </p>
            </div>
            <div className={sub}>
              <p className="type-label text-muted">{tx("Coaches")}</p>
              <p className="font-display text-4xl leading-none font-black tabular-nums">
                {s.coaches}
                <span className="text-xl text-muted">/{s.required}</span>
              </p>
            </div>
          </div>
          <div className="flex gap-1.5">
            {Array.from({ length: s.required }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center rounded-(--radius)",
                  i < s.coaches
                    ? "bg-(--programme-team-soft) text-(--programme-team-soft-foreground)"
                    : "border-2 border-dashed border-danger/50 text-danger",
                )}
              >
                {i < s.coaches ? (
                  <Persons className="size-4" />
                ) : (
                  <span className="text-xs font-bold">{tx("Needed")}</span>
                )}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted">{section.blockedMessage}</p>
          <span className="inline-flex items-center justify-center gap-2 rounded-(--radius) bg-default px-4 py-2.5 text-sm font-semibold text-muted">
            <Lock className="size-4" /> {tx("Start session")}
          </span>
        </div>
      </div>
    </MockFrame>
  );
}

/* ------------------------------------------------------------ medical card */

export function MedicalMockup({ section }: { section: MedicalCardSection }) {
  const tx = useTx();
  return (
    <MockFrame
      label={tx(
        "Illustration: {child}'s medical card, unlocked for the on-duty coach during {session} and showing allergies, conditions and emergency contacts with the access logged; beside it the same card locked outside the session.",
        { child: section.childName, session: section.sessionLabel },
      )}
      plain
    >
      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <div className={cn(cardCls, "p-4")}>
          <MockHeader
            aside={<Status kind="ok">{tx("On duty")}</Status>}
            meta={section.sessionLabel}
            title={tx("{child} · medical card", { child: section.childName })}
          />
          <p className="type-label mb-2 text-muted">{tx("Allergies")}</p>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {section.allergies.map((a) => (
              <span
                key={a}
                className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger-soft-foreground"
              >
                <TriangleExclamation className="size-3" /> {a}
              </span>
            ))}
          </div>
          <p className="type-label mb-2 text-muted">{tx("Conditions")}</p>
          <ul className="mb-4 flex flex-col gap-1 text-sm">
            {section.conditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="type-label mb-2 text-muted">{tx("Emergency contacts")}</p>
          <ul className="flex flex-col gap-2">
            {section.contacts.map((c) => (
              <li key={c.name} className="flex items-center gap-3">
                <PersonTile name={c.name} size="sm" />
                <span className="min-w-0 flex-1 text-sm">
                  {c.name} <span className="text-muted">· {c.relation}</span>
                </span>
                <span className="rounded-(--radius) bg-default px-2 py-1 text-xs font-semibold">
                  {tx("Call")}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-center gap-1.5 border-t border-separator pt-3 text-xs text-muted">
            <CircleCheck className="size-3.5" /> {tx("Opening logged · shown to guardians")}
          </p>
        </div>
        <div
          className={cn(
            cardCls,
            "relative flex flex-col items-center justify-center gap-3 overflow-hidden p-5 text-center",
          )}
        >
          <div className="absolute inset-4 flex flex-col gap-2 opacity-60 blur-[3px]">
            {[70, 45, 85, 55, 65, 40].map((w, i) => (
              <span
                key={i}
                className="h-3 rounded-full bg-foreground/15"
                style={{ width: `${w}%` }}
              />
            ))}
          </div>
          <span className="relative flex size-12 items-center justify-center rounded-full bg-night text-chalk dark:bg-chalk dark:text-ink">
            <Lock className="size-5" />
          </span>
          <p className="relative text-sm font-semibold">{tx("Locked")}</p>
          <p className="relative text-xs text-muted">{section.lockedMessage}</p>
        </div>
      </div>
    </MockFrame>
  );
}

/* -------------------------------------------------------- concern button */

export function ConcernMockup({ section }: { section: ConcernButtonSection }) {
  const tx = useTx();
  return (
    <MockFrame
      label={tx(
        'Illustration: a "{button}" button that routes a report through {steps}, ending in {reference}, a restricted case visible only to {access}.',
        {
          button: section.buttonLabel,
          steps: section.steps.map((s) => s.title).join(", "),
          reference: section.caseLog.reference,
          access: section.caseLog.access.join(", "),
        },
      )}
      plain
    >
      <div className="flex flex-col gap-4">
        <div className={cn(cardCls, "flex flex-wrap items-center gap-4 p-4")}>
          <span className="inline-flex items-center gap-2 rounded-(--radius) border-2 border-foreground px-4 py-2.5 text-sm font-bold">
            <Flag className="size-4" /> {section.buttonLabel}
          </span>
          <p className="min-w-0 flex-1 text-xs text-muted">
            {tx("Two taps from any athlete, session or message.")}
          </p>
        </div>
        <ol className="grid gap-3 sm:grid-cols-3">
          {section.steps.map((s, i) => (
            <li key={s.title} className={cn(cardCls, "relative p-4")}>
              <p className="font-display text-3xl leading-none font-black text-mark italic tabular-nums">
                {i + 1}
              </p>
              <p className="mt-2 text-sm font-semibold">{s.title}</p>
              <p className="mt-1 text-xs text-muted">{s.body}</p>
              {i < section.steps.length - 1 ? (
                <ArrowRight className="absolute end-3 top-4 size-4 text-muted max-sm:rotate-90 rtl:-scale-x-100" />
              ) : null}
            </li>
          ))}
        </ol>
        <div className="rounded-[6px] bg-night p-4 text-chalk">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="size-4 text-volt" /> {section.caseLog.reference}
            </p>
            <span className="rounded-full bg-chalk/15 px-2 py-0.5 text-[11px] font-semibold">
              {section.caseLog.status}
            </span>
          </div>
          <p className="type-label mt-3 text-chalk/60">{tx("Who can open this case")}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {section.caseLog.access.map((a) => (
              <li key={a} className="rounded-full bg-chalk/10 px-2 py-0.5 text-xs">
                {a}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </MockFrame>
  );
}

/* ------------------------------------------------------------- messaging */

export function MessagingMockup({ section }: { section: MessagingRulesSection }) {
  const tx = useTx();
  return (
    <MockFrame
      label={tx(
        "Illustration: a message thread between {people}; a one-to-one chat with the athlete isn't available, and staff can't delete messages.",
        { people: section.participants.map((p) => `${p.name} (${p.role})`).join(", ") },
      )}
    >
      <MockHeader
        meta={tx("{count, plural, one {# person} other {# people}}", {
          count: section.participants.length,
        })}
        title={section.threadTitle}
      />
      <ul className="mb-4 flex flex-wrap gap-1.5">
        {section.participants.map((p) => (
          <li
            key={p.name}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
              p.role.includes("copied")
                ? "bg-accent-soft text-accent-soft-foreground"
                : "bg-default",
            )}
          >
            {p.name} <span className="font-normal opacity-75">· {p.role}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-2.5">
        {section.thread.map((m, i) => {
          const mine = m.role === "Coach";
          return (
            <li
              key={i}
              className={cn(
                "flex max-w-[85%] flex-col",
                mine ? "self-end items-end" : "self-start",
              )}
            >
              <span className="mb-0.5 text-[10px] text-muted">
                {m.from} · <span className="tabular-nums">{m.time}</span>
              </span>
              <span
                className={cn(
                  "rounded-[12px] px-3 py-2 text-sm",
                  mine
                    ? "rounded-ee-[4px] bg-night text-chalk dark:bg-chalk dark:text-ink"
                    : "rounded-es-[4px] bg-surface-secondary",
                )}
              >
                {m.text}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 grid gap-2 border-t border-separator pt-3 sm:grid-cols-2">
        <p className="flex items-center gap-2 text-xs text-muted">
          <Lock className="size-3.5 shrink-0" /> {tx("Private chat with an athlete: not available")}
        </p>
        <p className="flex items-center gap-2 text-xs text-muted">
          <TrashBin className="size-3.5 shrink-0" />{" "}
          <span className="line-through">{tx("Delete")}</span> {tx("Kept on record")}
        </p>
      </div>
    </MockFrame>
  );
}

/* ------------------------------------------------------ emergency broadcast */

export function BroadcastMockup({ section }: { section: EmergencyBroadcastSection }) {
  const tx = useTx();
  const done = section.rollCall.filter((r) => r.confirmed).length;
  const total = section.rollCall.length;
  return (
    <MockFrame
      label={tx(
        'Illustration: an emergency broadcast, "{title}", sent at {time} with a required acknowledgement; the roll-call shows {done} of {total} families confirmed.',
        { title: section.alert.title, time: section.alert.time, done, total },
      )}
      plain
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className={cn(cardCls, "p-4 ring-1 ring-warning/50")}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <Status kind="warning">{section.alert.kind}</Status>
            <span className="text-xs text-muted tabular-nums">{section.alert.time}</span>
          </div>
          <p className="text-base font-semibold">{section.alert.title}</p>
          <p className="mt-1 text-sm text-muted">{section.alert.body}</p>
          <span className="mt-4 flex items-center justify-center gap-2 rounded-(--radius) border-2 border-foreground px-4 py-2 text-sm font-bold">
            <CircleCheck className="size-4" /> {section.alert.action}
          </span>
          <p className="mt-2 text-center text-[11px] text-muted">
            {tx("Acknowledgement required")}
          </p>
        </div>
        <div className={cn(cardCls, "p-4")}>
          <MockHeader
            aside={
              <span className="font-mono text-sm font-semibold tabular-nums">
                {done}/{total}
              </span>
            }
            meta={tx("Coach view · live")}
            title={tx("Roll-call")}
          />
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-default">
            <span className="block h-full bg-volt" style={{ width: `${(done / total) * 100}%` }} />
          </div>
          <ul className="flex flex-col gap-2">
            {section.rollCall.map((r) => (
              <li key={r.name} className="flex items-center justify-between gap-2">
                <span className="truncate text-sm">{r.name}</span>
                {r.confirmed ? (
                  <Status kind="ok">{tx("Confirmed")}</Status>
                ) : (
                  <Status kind="warning">{tx("Waiting")}</Status>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </MockFrame>
  );
}

/* --------------------------------------------------------- data protection */

export function RecordMockup({ section }: { section: DataProtectionSection }) {
  const tx = useTx();
  const kept = section.record.filter((r) => r.kept).map((r) => r.field);
  const never = section.record.filter((r) => !r.kept).map((r) => r.field);
  return (
    <MockFrame
      label={tx("Illustration: an example child record. Kept: {kept}. Never collected: {never}.", {
        kept: kept.join(", "),
        never: never.join(", "),
      })}
    >
      <MockHeader meta={tx("Example record")} title={tx("What a child's record holds")} />
      <ul className="flex flex-col gap-2">
        {section.record.map((r) => (
          <li key={r.field} className="flex items-center justify-between gap-3">
            <span className={cn("text-sm", !r.kept && "text-muted line-through")}>{r.field}</span>
            {r.kept ? (
              <Status kind="ok">{tx("Kept")}</Status>
            ) : (
              <Status kind="info">{tx("Not collected")}</Status>
            )}
          </li>
        ))}
      </ul>
    </MockFrame>
  );
}
