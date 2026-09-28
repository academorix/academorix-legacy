import { ArrowRight, Bell, CircleCheck, Lock, Microphone, Play } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";

import {
  AI_ANALYSIS,
  AI_INPUTS,
  AI_OUTPUTS,
  AI_PAGES,
  AI_PRINCIPLES,
  type AiPageId,
} from "./content";

/*
 * Academorix AI — "Coming soon" preview pages. Each page: what it does (in detail), a
 * static illustrative mock labelled as a preview, the principles, and "Notify me"
 * (remembered on this device only — no network call). No AI is wired.
 */

const NOTIFY_KEY = "academorix.ai.notify";

function readNotify(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(NOTIFY_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

function NotifyMe({ id, title }: { id: AiPageId; title: string }) {
  const [on, setOn] = useState(() => readNotify().includes(id));
  const toggle = () => {
    const next = on ? readNotify().filter((x) => x !== id) : [...new Set([...readNotify(), id])];
    try {
      window.localStorage.setItem(NOTIFY_KEY, JSON.stringify(next));
    } catch {
      /* private mode: the choice lasts for this visit */
    }
    setOn(!on);
  };
  return on ? (
    <div className="flex flex-wrap items-center gap-2">
      <p className="type-small inline-flex items-center gap-1.5" role="status">
        <CircleCheck aria-hidden className="size-4 text-(--mark)" />
        We&apos;ll let you know when {title} is ready.
      </p>
      <Button size="sm" variant="ghost" onPress={toggle}>
        Undo
      </Button>
    </div>
  ) : (
    <Button onPress={toggle}>
      <Bell aria-hidden className="size-4" />
      Notify me
    </Button>
  );
}

/** A framed, clearly-labelled illustrative mock. */
function PreviewFrame({ children, caption }: { children: ReactNode; caption: string }) {
  return (
    <figure className="relative overflow-hidden rounded-xl border border-dashed border-separator bg-surface-secondary/40">
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-separator px-4 py-2">
        <span className="type-label text-muted">Preview</span>
        <span className="type-caption text-muted">Illustrative — not live data</span>
      </div>
      <div aria-hidden className="pointer-events-none select-none p-4 sm:p-5">
        {children}
      </div>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

function MockCard({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("rounded-lg bg-surface p-4 shadow-sm", className)}>
      <p className="type-label mb-2 text-muted">{title}</p>
      {children}
    </div>
  );
}

const Why = ({ children }: { children: ReactNode }) => (
  <span className="type-caption mt-1 block text-muted">Because: {children}</span>
);

function OverviewMock() {
  const col = (title: string, items: readonly string[]) => (
    <MockCard title={title}>
      <ul className="space-y-1.5 text-sm">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </MockCard>
  );
  return (
    <div className="space-y-4">
      <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {col("Inputs", AI_INPUTS)}
        <ArrowRight className="m-auto hidden size-5 text-muted lg:block" />
        {col("Analysis", AI_ANALYSIS)}
        <ArrowRight className="m-auto hidden size-5 text-muted lg:block" />
        {col("Explainable outputs", AI_OUTPUTS)}
      </div>
      <MockCard title="Example insight">
        <p className="font-semibold">Sara K. (U12 Falcons) may be drifting away</p>
        <Why>attended 4 of the last 12 sessions (was 11 of 12); two RSVPs unanswered.</Why>
        <p className="type-small mt-2">
          Suggestion: a short check-in with the family. The coach decides.
        </p>
      </MockCard>
    </div>
  );
}

function CoachMock() {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <MockCard title="Before Tuesday 17:00 · U12 Falcons">
        <ul className="space-y-3 text-sm">
          <li>
            <span className="font-semibold">Omar H.</span> — high load this week
            <Why>3 sessions + a match in 5 days.</Why>
          </li>
          <li>
            <span className="font-semibold">Lina A.</span> — first back after 2 weeks away
            <Why>missed 4 sessions; RSVP’d yes today.</Why>
          </li>
          <li>
            <span className="font-semibold">Team</span> — first touch is the weakest attribute
            <Why>average 2.6 / 5 across the last assessment.</Why>
          </li>
        </ul>
      </MockCard>
      <div className="space-y-3">
        <MockCard title="Suggested session plan · 60 min">
          <ol className="list-decimal space-y-1 ps-5 text-sm">
            <li>Warm-up rondo — 10 min</li>
            <li>First-touch gates in pairs — 15 min</li>
            <li>Receive-and-turn under pressure — 15 min</li>
            <li>Small-sided game, two-touch — 20 min</li>
          </ol>
        </MockCard>
        <MockCard title="Draft parent update">
          <p className="text-sm">“Lina was great back today — lovely energy in the rondo…”</p>
          <div className="mt-3 flex items-center gap-2">
            <span className="rounded-md bg-surface-secondary px-2 py-1 text-xs">Edit</span>
            <span className="rounded-md bg-surface-secondary px-2 py-1 text-xs">
              Approve &amp; send
            </span>
            <span className="type-caption ms-auto inline-flex items-center gap-1 text-muted">
              <Microphone className="size-3" /> from your voice note
            </span>
          </div>
        </MockCard>
      </div>
    </div>
  );
}

function AcademyMock() {
  return (
    <div className="space-y-3">
      <div className="ms-auto max-w-md rounded-lg bg-surface px-4 py-2.5 text-sm shadow-sm">
        Which teams are under 70% attendance this month?
      </div>
      <MockCard className="max-w-xl" title="Answer">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-start text-muted">
              <th className="py-1 text-start font-medium">Team</th>
              <th className="py-1 text-end font-medium">Attendance</th>
              <th className="py-1 text-end font-medium">Last month</th>
            </tr>
          </thead>
          <tbody className="type-data">
            <tr>
              <td className="py-1">U14 Hawks</td>
              <td className="py-1 text-end">64%</td>
              <td className="py-1 text-end">78%</td>
            </tr>
            <tr>
              <td className="py-1">Squad Swim B</td>
              <td className="py-1 text-end">68%</td>
              <td className="py-1 text-end">71%</td>
            </tr>
          </tbody>
        </table>
        <Why>confirmed registers for 1–28 of the month, 41 sessions. Open the data used.</Why>
      </MockCard>
      <MockCard className="max-w-xl" title="Weekly business report · Monday">
        <p className="text-sm">
          Enrolment +6 · attendance 81% · collected 42,300 AED · 7 invoices overdue.
        </p>
      </MockCard>
    </div>
  );
}

function AthleteMock() {
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <MockCard title="My goals">
        <ul className="space-y-2 text-sm">
          <li>Weak-foot passing: 3 → 4</li>
          <li>Attend 10 sessions in a row (7 so far)</li>
          <li>Juggling: 30 in a row</li>
        </ul>
      </MockCard>
      <MockCard title="Home drill · 10 min">
        <p className="text-sm">Wall passes, left foot only — 3 × 20.</p>
        <Why>your coach marked weak-foot passing as the focus.</Why>
      </MockCard>
      <MockCard title="What to work on next">
        <p className="text-sm">First touch when the ball comes in fast.</p>
        <p className="type-caption mt-2 text-muted">Personal best streak: 7 sessions 🎯</p>
      </MockCard>
    </div>
  );
}

function ParentMock() {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <MockCard title="This week · Adam">
        <ul className="space-y-2 text-sm">
          <li>Attendance: 3 of 3 sessions</li>
          <li>Progress: dribbling up to 4 / 5</li>
          <li>Coach: “Great focus in Tuesday’s drills.”</li>
          <li>Next: Sat 09:00 match vs Al Nasr U10</li>
          <li>Payments: September invoice due 1 Oct — 450.00 AED</li>
        </ul>
      </MockCard>
      <MockCard title="بالعربية">
        <p className="text-sm" dir="rtl" lang="ar">
          الحضور: ٣ من ٣ جلسات · التقدم: المراوغة ٤ / ٥ · المدرب: «تركيز رائع في تمارين الثلاثاء».
        </p>
      </MockCard>
    </div>
  );
}

function VideoMock() {
  return (
    <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
      <div className="relative grid aspect-video place-items-center rounded-lg bg-night text-chalk">
        <Play className="size-10 opacity-70" />
        <span className="type-data absolute start-3 top-3 rounded-sm bg-black/50 px-2 py-0.5 text-xs">
          Stroke rate 42 / min
        </span>
        <span className="type-data absolute bottom-3 end-3 rounded-sm bg-black/50 px-2 py-0.5 text-xs">
          Lane 3 · 50m free
        </span>
      </div>
      <MockCard title="Highlights">
        <ul className="type-data space-y-1.5 text-sm">
          <li>00:42 — turn</li>
          <li>01:10 — breakout</li>
          <li>01:36 — finish</li>
        </ul>
        <p className="type-caption mt-3 inline-flex items-center gap-1 text-muted">
          <Lock className="size-3" /> Consented athletes only
        </p>
      </MockCard>
    </div>
  );
}

const MOCKS: Record<AiPageId, () => ReactNode> = {
  overview: OverviewMock,
  coach: CoachMock,
  academy: AcademyMock,
  athlete: AthleteMock,
  parent: ParentMock,
  video: VideoMock,
};

export function AiPreviewPage({ id }: { id: AiPageId }) {
  const page = AI_PAGES[id];
  const Mock = MOCKS[id];
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip size="sm" variant="soft">
              <Chip.Label>{page.later ? "Later" : "Coming soon"}</Chip.Label>
            </Chip>
            <span className="type-small text-muted">Academorix AI · {page.audience}</span>
          </div>
          <h1 className="type-h1 italic">{page.title}</h1>
          <p className="type-body-lg text-muted">{page.tagline}</p>
        </div>
        <NotifyMe id={id} title={page.title} />
      </header>

      <section aria-labelledby="ai-what" className="space-y-3">
        <h2 className="type-label text-muted" id="ai-what">
          What it does
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {page.capabilities.map((c) => (
            <li key={c.title}>
              <Card className="h-full p-4">
                <h3 className="font-semibold">{c.title}</h3>
                <p className="type-small mt-1 text-muted">{c.detail}</p>
              </Card>
            </li>
          ))}
        </ul>
        {page.guardrail ? (
          <p className="type-small inline-flex items-center gap-1.5">
            <Lock aria-hidden className="size-3.5 text-muted" />
            {page.guardrail}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="ai-preview" className="space-y-3">
        <h2 className="type-label text-muted" id="ai-preview">
          How it will look
        </h2>
        <PreviewFrame
          caption={`An illustrative preview of ${page.title}. It is not live and uses made-up examples.`}
        >
          <Mock />
        </PreviewFrame>
      </section>

      <section aria-labelledby="ai-principles" className="space-y-3">
        <h2 className="type-label text-muted" id="ai-principles">
          Our principles
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {AI_PRINCIPLES.map((p) => (
            <li key={p.title} className="rounded-lg border border-separator p-4">
              <h3 className="font-semibold">{p.title}</h3>
              <p className="type-small mt-1 text-muted">{p.detail}</p>
            </li>
          ))}
        </ul>
        <p className="type-caption text-muted">
          Never a medical diagnosis. AI in Academorix suggests and explains; people decide.
        </p>
      </section>
    </div>
  );
}

/** Route entry: /ai and /ai/:assistant. */
export function AiPage() {
  const { assistant } = useParams();
  const id = (assistant ?? "overview") as AiPageId;
  if (!(id in AI_PAGES)) return <p className="text-muted">No such assistant.</p>;
  return (
    <>
      <title>{`${AI_PAGES[id].title} · Academorix Console`}</title>
      <AiPreviewPage id={id} />
    </>
  );
}
