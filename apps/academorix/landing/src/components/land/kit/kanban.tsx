/**
 * The kanban: ONE board pattern for the whole site, copied from the console's HeroUI Pro board
 * (design lane boards ViewsRule, EnrolmentViews, TasksViews and IssuesViews; apps/academorix/docs/src/internal/standards/ui.md).
 *
 * Anatomy, with the console's measurements (src/styles/land/kanban.css):
 * - a column: surface-secondary, radius `lg`, 8 px padding, 8 px between cards, 16 px between
 *   columns (12 on a phone). It holds its own scroll: the board never grows. A column that holds
 *   more than it shows fades at the foot and says so in one muted line.
 * - the head: the status word (14 px / 600) then the count; a 3 px status bar under it. The word
 *   is never replaced by an icon, and the colour is never the only signal.
 * - a card: the column's width less 16, 12 px padding, radius from the theme, a hairline; the title
 *   is 14 px / 600 on at most two lines, then one muted line, then the facts row (24 px): the
 *   owner's face, the date, and ONE chip (an icon and words, 22 px).
 * - a card that moved: when the board comes into view it glides from its old column to its new one
 *   (lifted, 1.5 degrees, a dashed gap behind it) and the two counts follow; the cards under the gap
 *   glide up into it with a transform (no layout property is animated). Once per visit; reduced
 *   motion and no script show the settled board. Heights are fixed, so nothing shifts.
 * - on a phone the board is one column at a time: the column tabs on top, a swipe of columns.
 *
 * The board answers a press (ui.md "Frames"; kit/example-picture): a card opens its detail in the
 * family's in-frame drawer at the end of the board: the column as the stage chip, the title and its
 * line, the fields (owner, when, status), the next step and the activity when the card has them, and
 * the actions in the footer (picture controls: a press shows the example note). A column's head and
 * its "more" line show the example note. The drawer closes after 20 s untouched. Local state only.
 * The drawer's labels are the frames' words (src/functions/marketing/live-frame-words.function.ts).
 *
 * Server component; the small client island (`kanban-client.tsx`) does the glide, the tabs and the
 * card's press.
 * Every word comes from the content (`KanbanBoard`); people are the fictional cast. A person is
 * `PersonAvatar` (CTO, 27 Nov: never initials), their cast character: the fictional cast has no
 * ids, so a board numbers its people in the order they first appear (`boardPeople`, never a seed
 * from the name) and one person keeps one face on every card and in every language. Icons are the
 * Gravity set, no drawing of its own.
 */
import { CircleCheck, CircleInfo, CircleXmark, Clock, Plus } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, CSSProperties, SVGProps } from "react";

import type {
  KanbanBoard,
  KanbanCard,
  KanbanChip,
  KanbanColumn,
  KanbanTone,
} from "@/src/constants/marketing/content";

import { ExamplePicture, FrameWord, PicturePress } from "./example-picture";
import { KanbanCardPress, KanbanFace, KanbanFlow, type KanbanCardDetail } from "./kanban-client";

const CHIP_ICON: Record<KanbanTone, ComponentType<SVGProps<SVGSVGElement>>> = {
  neutral: CircleInfo,
  info: CircleInfo,
  accent: CircleInfo,
  warn: Clock,
  ok: CircleCheck,
  bad: CircleXmark,
};
const CHIP_TONE: Record<KanbanTone, string> = {
  neutral: "",
  info: "new",
  accent: "new",
  warn: "warn",
  ok: "ok",
  bad: "bad",
};

/** Who is on a board, by name, to a demo id in the order they first appear: the coach, then the cards. */
type People = ReadonlyMap<string, string>;

function boardPeople(board: KanbanBoard): People {
  const ids = new Map<string, string>();
  const add = (name: string | undefined) => {
    if (name && !ids.has(name)) ids.set(name, `kanban-person-${ids.size + 1}`);
  };
  add(board.session?.coach);
  for (const column of board.columns) for (const card of column.cards) add(card.owner);
  return ids;
}

const demoIdOf = (people: People, name: string) => people.get(name) ?? "kanban-person-0";

function Chip({ chip }: { chip: KanbanChip }) {
  const I = CHIP_ICON[chip.tone];
  return (
    <span className={cn("ld-st", CHIP_TONE[chip.tone])}>
      <I aria-hidden="true" />
      {chip.label}
    </span>
  );
}

/**
 * What a card's drawer shows: the column as the stage chip (its bar and word), the card's line as the
 * meta, the fields (owner, when, status), the next step and the activity when the card has them, and
 * the actions (the quiet "Open the record" and the next step as the main one).
 */
function cardDetail(card: KanbanCard, column: KanbanColumn, people: People): KanbanCardDetail {
  return {
    stage: (
      <span
        className="kb-d-col"
        style={{ "--kb-c": `var(--kb-tone-${column.tone})` } as CSSProperties}
      >
        <i aria-hidden="true" />
        {column.title}
      </span>
    ),
    meta: card.meta,
    body: (
      <>
        <dl className="kb-d-fields">
          {card.owner ? (
            <div>
              <dt>
                <FrameWord name="owner" />
              </dt>
              <dd className="kb-d-row">
                <KanbanFace decorative demoId={demoIdOf(people, card.owner)} name={card.owner} />
                <b>{card.owner}</b>
              </dd>
            </div>
          ) : null}
          {card.date ? (
            <div>
              <dt>
                <FrameWord name="when" />
              </dt>
              <dd>
                <span className="kb-date">{card.date}</span>
              </dd>
            </div>
          ) : null}
          {card.chip ? (
            <div>
              <dt>
                <FrameWord name="status" />
              </dt>
              <dd>
                <Chip chip={card.chip} />
              </dd>
            </div>
          ) : null}
          {card.next ? (
            <div>
              <dt>
                <FrameWord name="nextStep" />
              </dt>
              <dd>
                <b>{card.next}</b>
              </dd>
            </div>
          ) : null}
        </dl>
        {card.activity?.length ? (
          <div className="kb-d-activity">
            <b className="kb-d-h">
              <FrameWord name="activity" />
            </b>
            <ol>
              {card.activity.map((a) => (
                <li key={a.text + (a.when ?? "")}>
                  <span>{a.text}</span>
                  {a.when ? <span className="kb-date">{a.when}</span> : null}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </>
    ),
    actions: (
      <>
        <PicturePress className="kb-d-act">
          <FrameWord name="openRecord" />
        </PicturePress>
        {card.next ? <PicturePress className="kb-d-act is-main">{card.next}</PicturePress> : null}
      </>
    ),
  };
}

function Card({
  card,
  column,
  people,
}: {
  card: KanbanCard;
  column: KanbanColumn;
  people: People;
}) {
  return (
    <KanbanCardPress detail={cardDetail(card, column, people)} title={card.title}>
      <b className="kb-title">{card.title}</b>
      {card.meta ? <span className="kb-meta">{card.meta}</span> : null}
      <span className="kb-facts">
        {card.owner ? (
          <KanbanFace demoId={demoIdOf(people, card.owner)} name={card.owner} />
        ) : (
          <span aria-hidden="true" className="kb-av is-none" />
        )}
        {card.date ? <span className="kb-date">{card.date}</span> : null}
        <span className="kb-grow" />
        {card.chip ? <Chip chip={card.chip} /> : null}
      </span>
    </KanbanCardPress>
  );
}

/** The count a column shows before its card arrives or after its card leaves (one off). */
function beforeCount(columns: readonly KanbanColumn[], i: number): number {
  let n = columns[i].count;
  columns[i].cards.forEach((c) => {
    if (c.moveFrom !== undefined) n -= 1;
  });
  columns.forEach((col, j) => {
    if (j !== i) col.cards.forEach((c) => (c.moveFrom === i ? (n += 1) : null));
  });
  return n;
}

function Column({
  column,
  index,
  all,
  id,
  people,
}: {
  column: KanbanColumn;
  index: number;
  all: readonly KanbanColumn[];
  id: string;
  people: People;
}) {
  const before = beforeCount(all, index);
  const hasMore = column.count > column.cards.length || Boolean(column.more);
  const style = { "--kb-c": `var(--kb-tone-${column.tone})` } as CSSProperties;
  return (
    <section
      aria-labelledby={`${id}-h`}
      className={cn("kb-col", hasMore && "has-more")}
      data-kb-col={index}
      id={id}
      style={style}
    >
      <PicturePress className="kb-head">
        <span className="kb-word" id={`${id}-h`}>
          {column.title}
        </span>
        <span className="kb-n" data-kb-n={column.count} data-kb-n0={before}>
          {column.count}
        </span>
      </PicturePress>
      <span aria-hidden="true" className="kb-bar" />
      {column.note ? <span className="kb-note">{column.note}</span> : null}
      <ul className="kb-list">
        {/* the gaps cards left behind: collapsed in the settled board, open while one glides */}
        {all.flatMap((from, j) =>
          from.cards.map((c, k) =>
            c.moveFrom === index ? (
              <li
                aria-hidden="true"
                className="kb-gap"
                data-kb-gap={`${j}-${k}`}
                key={`g${j}-${k}`}
              >
                <i />
              </li>
            ) : null,
          ),
        )}
        {column.cards.map((card, k) => (
          <li
            className={cn("kb-item", card.moveFrom !== undefined && "kb-mv")}
            data-kb-from={card.moveFrom}
            data-kb-mv={card.moveFrom !== undefined ? `${index}-${k}` : undefined}
            key={`${card.title}-${k}`}
          >
            <Card card={card} column={column} people={people} />
          </li>
        ))}
      </ul>
      {column.more ? (
        <PicturePress className="kb-more">
          <Plus aria-hidden="true" />
          {column.more}
        </PicturePress>
      ) : null}
    </section>
  );
}

/**
 * A board in the pattern. `variant="scene"` is the page's own screen (a head, then the columns);
 * `variant="tray"` sits in a figure's tray under a session header. Fixed heights per variant.
 */
export function Kanban({
  board,
  variant = "tray",
  uid,
  className,
}: {
  board: KanbanBoard;
  variant?: "scene" | "tray";
  /** A stable id prefix (two boards on a page never share ids). */
  uid: string;
  className?: string;
}) {
  const s = board.session;
  const people = boardPeople(board);
  return (
    <ExamplePicture
      className={cn("kb", `is-${variant}`, className)}
      label={board.label}
      style={{ "--kb-cols": board.columns.length } as CSSProperties}
    >
      {board.heading ? (
        <header className="kb-page">
          <b className="kb-page-t">{board.heading}</b>
          {board.subheading ? <span className="kb-page-s">{board.subheading}</span> : null}
        </header>
      ) : null}
      {s ? (
        <div className="kb-session">
          <div className="kb-s-cell">
            <span className="kb-s-row">
              <span className="kb-tag">{s.team}</span>
              {s.detail ? <span className="kb-s-muted">{s.detail}</span> : null}
            </span>
            <span className="kb-s-row">
              <b className="kb-s-when">{s.when}</b>
              {s.chip ? <Chip chip={s.chip} /> : null}
            </span>
            {s.place ? <span className="kb-s-cap">{s.place}</span> : null}
          </div>
          <div className="kb-s-cell">
            <span className="kb-s-row is-sp">
              <b className="kb-s-small">{s.placesLabel}</b>
              <b className="kb-s-places">{s.placesValue}</b>
            </span>
            <span aria-label={s.fillLabel} className="kb-fill" role="img">
              <i style={{ width: `${Math.min(100, Math.max(0, s.fill))}%` }} />
            </span>
            {s.placesNote ? <span className="kb-s-cap">{s.placesNote}</span> : null}
          </div>
          <div className="kb-s-cell">
            <span className="kb-s-row">
              <KanbanFace decorative demoId={demoIdOf(people, s.coach)} name={s.coach} />
              <span className="kb-s-who">
                <b className="kb-s-small">{s.coach}</b>
                {s.coachNote ? <span className="kb-s-cap">{s.coachNote}</span> : null}
              </span>
            </span>
          </div>
        </div>
      ) : null}
      <KanbanFlow
        label={board.label}
        playKey={uid}
        tabs={board.columns.map((c, i) => ({ id: `${uid}-c${i}`, title: c.title, count: c.count }))}
      >
        {board.columns.map((c, i) => (
          <Column
            all={board.columns}
            column={c}
            id={`${uid}-c${i}`}
            index={i}
            key={c.title + i}
            people={people}
          />
        ))}
      </KanbanFlow>
    </ExamplePicture>
  );
}
