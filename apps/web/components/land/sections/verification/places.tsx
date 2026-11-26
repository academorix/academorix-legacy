/**
 * `verifyPlaces` — "Where each mark shows" (design section 6): tabs over three drawn screens (the
 * academy's own site in a `BrowserFrame` with its address, the family app in a `PhoneFrame`, the
 * staff view in a bare `BrowserFrame`), each a picture with one line in words (`role="img"`) and
 * the side notes beside it carrying the words; then the table of every mark, the same facts for
 * reading and for screen readers (stacked as cards under 600 px).
 *
 * The screens are samples: the academy is labelled as an example, people are board sample names
 * drawn as initials (never a photo), a family is a drawn avatar and a child never carries a mark.
 */
import { Person } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import type {
  VerifyPlace,
  VerifyPlaceApp,
  VerifyPlaceSite,
  VerifyPlaceStaff,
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

/** The family's picture: a person icon on a soft disc, never a photo of a family. */
function Avatar() {
  return (
    <span className="vf-avatar">
      <Person aria-hidden="true" />
    </span>
  );
}

function StaffScreen({ tab }: { tab: VerifyPlaceStaff }) {
  return (
    <BrowserFrame bar="none">
      <div className="vf-staff">
        <span className="vf-label">{tab.bar}</span>
        <div className="vf-staff-h">
          <Avatar />
          <div className="flex min-w-0 flex-col">
            <b className="vf-mn">
              {tab.name}
              <VerifyMark kind="identity" size={18} />
            </b>
            <span className="text-muted">{tab.sub}</span>
          </div>
          <span className="vf-chip vf-end">{tab.chip}</span>
        </div>
        <dl className="vf-kv">
          {tab.facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
        <div className="vf-release">
          <span className="vf-label">{tab.release.label}</span>
          <div className="vf-release-row">
            <VerifyMark kind="guardian" size={18} />
            <b>{tab.name}</b>
            <span className="vf-chip">{tab.release.chip}</span>
            <span className="vf-code vf-end">••• •••</span>
          </div>
          <span className="text-muted">{tab.release.note}</span>
        </div>
        <span className="vf-sample">{tab.sample}</span>
      </div>
    </BrowserFrame>
  );
}

function Screen({ tab }: { tab: VerifyPlace }) {
  if (tab.frame === "site") return <SiteScreen tab={tab} />;
  if (tab.frame === "app") return <AppScreen tab={tab} />;
  return <StaffScreen tab={tab} />;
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
  const { table } = section;
  const [first, ...rest] = table.columns;
  return (
    <Section className="vf-sec" section={section}>
      <PlacesTabs
        label={section.tabsLabel}
        panes={section.tabs.map((t) => ({ key: t.frame, label: t.label, node: <Pane tab={t} /> }))}
      />
      <div className="vf-table-wrap">
        <table className="vf-table">
          <caption>{table.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{first}</th>
              {rest.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => {
              const [name, ...cells] = r.cells;
              return (
                <tr key={r.kind}>
                  <th scope="row">
                    <MarkName kind={r.kind} name={name ?? ""} />
                  </th>
                  {cells.map((c, i) => (
                    <td key={`${r.kind}-${i}`} data-label={rest[i]}>
                      {c}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
