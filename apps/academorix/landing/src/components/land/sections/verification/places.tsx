/**
 * `verifyPlaces` — "Where each mark shows" (design section 6): tabs over three drawn screens (the
 * academy's own site in a `BrowserFrame` with its address, the family app in a `PhoneFrame`, the
 * staff view in a bare `BrowserFrame`), each a picture named by one line in words and the side
 * notes beside it carrying the words; then the table of every mark, the same facts for reading and
 * for screen readers (stacked as cards under 600 px).
 *
 * Each screen answers a press (ui.md "Frames"; `kit/example-picture`, the screen is a labelled
 * group): a coach on the site and a session in the app open their detail in a drawer over the
 * screen; the site's links, the pop-over's link, the staff view's release row and code show the
 * example note. A drawer closes after 20 s untouched. Local state only.
 *
 * The screens are samples: the academy is labelled as an example, people are board sample names
 * drawn as their cast character (`LandPerson`, never a photo and never initials: CTO, 27 Nov), a
 * family is a drawn avatar and a child never carries a mark.
 */
import { Person } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import type {
  VerifyPlace,
  VerifyPlaceApp,
  VerifyPlaceSite,
  VerifyPlaceStaff,
  VerifyPlacesSection,
} from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExamplePicture, PictureOpen, PicturePress } from "#components/land/kit/example-picture";
import { BrowserFrame, PhoneFrame } from "#components/land/kit/frames";
import { LandPerson } from "#components/land/kit/land-person";
import type { SectionProps } from "../types";
import { Crest } from "./hero";
import { MarkName, VerifyMark } from "./mark";
import { PlacesTabs } from "./places-client";

/**
 * A sample person's picture: their cast character (a demo id from `demoPeople`; a person never gets
 * initials) on the drawn disc, with the coach's mark at the corner. The name is beside it.
 */
export function SamplePerson({
  name,
  demoId,
  size = 56,
  marked,
}: {
  name: string;
  demoId: string;
  size?: number;
  marked?: boolean;
}) {
  return (
    <span className="vf-photo" style={{ "--vf-ph": `${size}px` } as CSSProperties}>
      <LandPerson className="vf-face" decorative demoId={demoId} name={name} />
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
  const faceOf = demoPeople(
    "verify-site",
    tab.coaches.map((c) => c.name),
  );
  return (
    <BrowserFrame bar="address" url={tab.url}>
      <ExamplePicture className="vf-site" label={tab.alt}>
        <div className="vf-site-nav">
          <Crest size={30} />
          <span className="vf-site-name">{tab.academy}</span>
          <MarkChip kind="academy" name={tab.chip} />
          <span className="vf-site-links">
            {tab.nav.map((n) => (
              <PicturePress key={n} className="vf-ex-link">
                {n}
              </PicturePress>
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
            <PicturePress className="vf-pop-link">{tab.popLink}</PicturePress>
          </div>
          <div className="vf-coaches">
            {tab.coaches.map((c) => (
              <PictureOpen
                key={c.name}
                className="vf-coach"
                detail={
                  <>
                    <span className="vf-d-row">
                      <SamplePerson
                        demoId={faceOf(c.name)}
                        marked={Boolean(c.chip)}
                        name={c.name}
                        size={40}
                      />
                      <span className="text-muted">{c.role}</span>
                    </span>
                    {c.chip ? <span className="vf-chip self-start">{c.chip}</span> : null}
                  </>
                }
                title={c.name}
              >
                <SamplePerson demoId={faceOf(c.name)} marked={Boolean(c.chip)} name={c.name} />
                <b>{c.name}</b>
                <span className="text-muted">{c.role}</span>
                {c.chip ? <span className="vf-chip">{c.chip}</span> : null}
              </PictureOpen>
            ))}
          </div>
          <span className="vf-sample">{tab.sample}</span>
        </div>
      </ExamplePicture>
    </BrowserFrame>
  );
}

function AppScreen({ tab }: { tab: VerifyPlaceApp }) {
  const faceOf = demoPeople(
    "verify-app",
    tab.sessions.map((x) => x.coach),
  );
  return (
    <PhoneFrame className="vf-phone">
      <ExamplePicture className="vf-app" label={tab.alt}>
        <div className="vf-app-head">
          <b>{tab.academy}</b>
          <MarkChip kind="academy" name={tab.chip} />
          <span className="text-muted">{tab.place}</span>
        </div>
        <div className="vf-app-list">
          {tab.sessions.map((s) => (
            <PictureOpen
              key={s.title}
              className="vf-app-item"
              detail={
                <>
                  <span>{s.line}</span>
                  <span className="vf-d-row">
                    <SamplePerson demoId={faceOf(s.coach)} marked name={s.coach} size={32} />
                    <b>{s.coach}</b>
                  </span>
                </>
              }
              title={s.title}
            >
              <SamplePerson demoId={faceOf(s.coach)} marked name={s.coach} size={36} />
              <span className="flex min-w-0 flex-col">
                <b>{s.title}</b>
                <span className="text-muted">
                  {s.line} · {s.coach}
                </span>
              </span>
            </PictureOpen>
          ))}
        </div>
        <div className="vf-app-step">
          <VerifyMark kind="academy" size={18} />
          <span>{tab.step}</span>
        </div>
        <span className="vf-sample">{tab.sample}</span>
      </ExamplePicture>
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
      <ExamplePicture className="vf-staff" label={tab.alt}>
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
          <PicturePress className="vf-release-row" label={`${tab.name} · ${tab.release.chip}`}>
            <VerifyMark kind="guardian" size={18} />
            <b>{tab.name}</b>
            <span className="vf-chip">{tab.release.chip}</span>
            <span className="vf-code vf-end">••• •••</span>
          </PicturePress>
          <span className="text-muted">{tab.release.note}</span>
        </div>
        <span className="vf-sample">{tab.sample}</span>
      </ExamplePicture>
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
      <div className={`vf-shot is-${tab.frame}`}>
        <Screen tab={tab} />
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
