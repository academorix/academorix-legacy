/**
 * `verifyPlaces` — "Where each mark shows" (design section 6): tabs over drawn screens (the
 * academy's own site in a `BrowserFrame` with its address, the family app in a `PhoneFrame`), each
 * a picture with one line in words (`role="img"`) and the side notes beside it carrying the words.
 *
 * The screens are samples: the academy is labelled as an example, people are board sample names
 * drawn as initials (never a photo) and a child never carries a mark.
 */
import type { CSSProperties } from "react";

import type {
  VerifyPlace,
  VerifyPlaceApp,
  VerifyPlaceSite,
  VerifyPlacesSection,
} from "@/lib/marketing/content";

import { Section } from "../../kit/base";
import { BrowserFrame, PhoneFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { Crest } from "./hero";
import { MarkName, VerifyMark } from "./mark";
import { PlacesTabs } from "./places-client";

/** A sample person's picture: their initials on a drawn disc, with the coach's mark at the corner. */
export function Initials({
  name,
  size = 56,
  marked,
}: {
  name: string;
  size?: number;
  marked?: boolean;
}) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("");
  return (
    <span className="vf-photo" style={{ "--vf-ph": `${size}px` } as CSSProperties}>
      <span className="vf-face">{letters}</span>
      {marked ? <VerifyMark kind="coach" size={Math.round(size * 0.36)} /> : null}
    </span>
  );
}

/** The verified chip: the shield and its name on the soft lime. */
function MarkChip({ kind, name }: { kind: "academy" | "identity" | "guardian"; name: string }) {
  return (
    <span className="vf-chip">
      <VerifyMark kind={kind} size={14} />
      {name}
    </span>
  );
}

function SiteScreen({ tab }: { tab: VerifyPlaceSite }) {
  return (
    <BrowserFrame bar="address" url={tab.url}>
      <div className="vf-site">
        <div className="vf-site-nav">
          <Crest size={30} />
          <span className="vf-site-name">{tab.academy}</span>
          <MarkChip kind="academy" name={tab.chip} />
          <span className="vf-site-links">
            {tab.nav.map((n) => (
              <span key={n}>{n}</span>
            ))}
          </span>
        </div>
        <div className="vf-site-body">
          <div className="vf-pop">
            <div className="vf-pop-h">
              <VerifyMark kind="academy" size={20} />
              <div className="flex min-w-0 flex-col gap-1">
                <b>{tab.popTitle}</b>
                <span className="text-muted">{tab.popBody}</span>
              </div>
            </div>
            <span className="vf-pop-link">{tab.popLink}</span>
          </div>
          <div className="vf-coaches">
            {tab.coaches.map((c) => (
              <div key={c.name} className="vf-coach">
                <Initials marked={Boolean(c.chip)} name={c.name} />
                <b>{c.name}</b>
                <span className="text-muted">{c.role}</span>
                {c.chip ? <span className="vf-chip">{c.chip}</span> : null}
              </div>
            ))}
          </div>
          <span className="vf-sample">{tab.sample}</span>
        </div>
      </div>
    </BrowserFrame>
  );
}

function AppScreen({ tab }: { tab: VerifyPlaceApp }) {
  return (
    <PhoneFrame className="vf-phone">
      <div className="vf-app">
        <div className="vf-app-head">
          <b>{tab.academy}</b>
          <MarkChip kind="academy" name={tab.chip} />
          <span className="text-muted">{tab.place}</span>
        </div>
        <div className="vf-app-list">
          {tab.sessions.map((s) => (
            <div key={s.title} className="vf-app-item">
              <Initials marked name={s.coach} size={36} />
              <span className="flex min-w-0 flex-col">
                <b>{s.title}</b>
                <span className="text-muted">
                  {s.line} · {s.coach}
                </span>
              </span>
            </div>
          ))}
        </div>
        <div className="vf-app-step">
          <VerifyMark kind="academy" size={18} />
          <span>{tab.step}</span>
        </div>
        <span className="vf-sample">{tab.sample}</span>
      </div>
    </PhoneFrame>
  );
}

function Screen({ tab }: { tab: VerifyPlace }) {
  if (tab.frame === "site") return <SiteScreen tab={tab} />;
  return tab.frame === "app" ? <AppScreen tab={tab} /> : null;
}

function Pane({ tab }: { tab: VerifyPlace }) {
  return (
    <div className="vf-panel">
      <div aria-label={tab.alt} className={`vf-shot is-${tab.frame}`} role="img">
        <div aria-hidden="true" className="contents">
          <Screen tab={tab} />
        </div>
      </div>
      <ul className="vf-notes">
        {tab.notes.map((n) => (
          <li key={n.kind + n.name} className="vf-note">
            <MarkName className="vf-note-h" kind={n.kind} name={n.name} size={22} />
            <p>{n.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VerifyPlaces({ section }: SectionProps<VerifyPlacesSection>) {
  return (
    <Section className="vf-sec" section={section}>
      <PlacesTabs
        label={section.tabsLabel}
        panes={section.tabs
          .filter((t) => t.frame !== "staff")
          .map((t) => ({ key: t.frame, label: t.label, node: <Pane tab={t} /> }))}
      />
    </Section>
  );
}
