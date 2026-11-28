"use client";

/**
 * The home hero's board, working (owner, 26 Nov: "you said every component is clickable or
 * interactive, and the hero is not"; ACA-2302 follow-up). The same screen as the captured
 * `home/hero-today` (board LandHomeHeroC, styled by the generated `.axl .hhc-*` rules), drawn by React
 * so every part of it answers a press, on the model of the working frames
 * (`kit/live-frame-client.ts`): LOCAL STATE ONLY, nothing is fetched, saved or sent.
 *
 * - The venue segment is a real radio group (React Aria): a press or the arrow keys choose a venue,
 *   and the figures and rows change to that venue's own made-up data (./hero-board-data) with a short
 *   cross-fade (none under reduced motion).
 * - Every row is a real button that opens a small detail made of that row's data (HeroUI Popover):
 *   Escape or the close button shuts it and the focus goes back to the row. Its action either does
 *   its thing (approving a waiting pickup flips it to Approved) or answers with the example note.
 * - After 20 s untouched (the pointer and the focus off it, no detail open) everything goes back to
 *   "All venues" as designed.
 * - It holds while the pointer or the focus is on it (`data-hold`): the hero's callouts pause
 *   (styles/land/home.css). It starts nothing on mount and plays nothing on its own.
 * - It speaks the page's language (ui.md 5e Frames): every word comes in as `copy`, the board read
 *   through the website dictionary on the server (./hero-board), and it takes the page's direction,
 *   so it mirrors in Arabic, Persian and Urdu (the segment's arrow keys follow it).
 */
import { Xmark } from "@gravity-ui/icons";
import { Button as KitButton, Popover } from "@heroui/react";
import { cn } from "@heroui/styles";
import {
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button, I18nProvider, Radio, RadioGroup } from "react-aria-components";

import { fill } from "@/lib/marketing/copy";
import { heroBoardWords, type HeroBoardWords } from "@/lib/marketing/hero-board-words";
import type { FrameWords } from "@/lib/marketing/live-frame-words";

import { useSiteCopyOptional } from "../../../site/site-copy";
import { FitBox } from "../../kit/fit-scale";
import {
  type BoardCopy,
  type BoardRow,
  type BoardScreen,
  DEFAULT_VENUE,
  type VenueId,
  initialsOf,
  meterGap,
  venueOf,
} from "./hero-board-data";

/** A board a visitor changed goes back to its first state after this long untouched (as the frames). */
const IDLE_RESET_MS = 20_000;

/** Money as text: formatted once on the server (./hero-board), so the first render is the same on both. */
type MoneyText = (minor: number) => string;

/** The board's status chip (`.axl .st`), with its mark: the word is never the colour alone. */
function Status({ tone, children }: { tone: "ok" | "warn"; children: string }) {
  return (
    <span className={cn("st", tone === "ok" ? "st-ok" : "st-warn")}>
      <svg aria-hidden="true" className="ic" viewBox="0 0 24 24">
        {tone === "ok" ? <polyline points="5,12 10,17 19,7" /> : <path d="M12 8v5M12 16v.5" />}
      </svg>
      {children}
    </span>
  );
}

/** The left part of a row: a sport bar, a child's cast head, or a household's initials. */
function Lead({ row, lang }: { row: BoardRow; lang: string }) {
  if (row.kind === "session") return <span aria-hidden="true" className="bar" />;
  if (row.kind === "pickup")
    return (
      // a 28 px head inside a scaled product screen, drawn as the captured screens draw it
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" aria-hidden="true" className="av" decoding="async" loading="lazy" src={row.src} />
    );
  return (
    <span aria-hidden="true" className="hhb-ini">
      {initialsOf(row.surname, lang)}
    </span>
  );
}

function RowText({ name, sub }: { name: string; sub: string }) {
  return (
    <span>
      <span className="hhc-nm">{name}</span>
      <span className="hhc-sub">{sub}</span>
    </span>
  );
}

/** What a row shows on the right. */
function Trail({
  row,
  approved,
  money,
  screen,
}: {
  row: BoardRow;
  approved: boolean;
  money: MoneyText;
  screen: BoardScreen;
}) {
  if (row.kind === "session") {
    if (row.next)
      return (
        <span className="hhc-n">
          <small>{row.time}</small>
        </span>
      );
    const gap = meterGap(row);
    return (
      <span className="hhc-meter" style={gap ? ({ "--gap": gap } as CSSProperties) : undefined}>
        <i aria-hidden="true" />
        <span className="hhc-n">
          {row.present}
          <small>{` ${fill(screen.ofN, { n: row.expected })}`}</small>
        </span>
      </span>
    );
  }
  if (row.kind === "invoice")
    return row.paid ? (
      <Status tone="ok">{screen.paid}</Status>
    ) : (
      <span className="hhc-n">{money(row.amountMinor)}</span>
    );
  return row.waiting && !approved ? (
    <Status tone="warn">{screen.waiting}</Status>
  ) : (
    <Status tone="ok">{screen.approved}</Status>
  );
}

function rowName(row: BoardRow, screen: BoardScreen): string {
  if (row.kind === "session") return row.name;
  if (row.kind === "invoice") return fill(screen.family, { name: row.surname });
  return fill(screen.pickupName, { child: row.child, collector: row.collector });
}

/** Where a session is: "Court 1 · Downtown". */
const placeOf = (row: { place: string; site: string }) => `${row.place} · ${row.site}`;

function rowSub(row: BoardRow, approved: boolean, screen: BoardScreen): string {
  if (row.kind === "session")
    return row.next ? fill(screen.startsAt, { place: row.place, time: row.time }) : placeOf(row);
  if (row.kind === "invoice") return row.sub;
  if (row.waiting && approved) return fill(screen.approvedToday, { relation: row.relation });
  return row.waiting ? row.note : `${row.note} · ${row.time}`;
}

/** The detail's fields: the row's own data under the page's words. */
function fields(
  row: BoardRow,
  w: HeroBoardWords,
  screen: BoardScreen,
  approved: boolean,
  money: MoneyText,
): [string, string][] {
  if (row.kind === "session") {
    const missing = row.expected - row.present;
    return row.next
      ? [
          [w.place, placeOf(row)],
          [w.coach, row.coach],
          [w.starts, row.time],
        ]
      : [
          [w.place, placeOf(row)],
          [w.coach, row.coach],
          [w.started, row.time],
          [w.present, fill(screen.presentOf, { present: row.present, expected: row.expected })],
          [w.missing, missing > 0 ? String(missing) : w.none],
        ];
  }
  if (row.kind === "invoice")
    return [
      [w.item, row.item],
      [w.amount, money(row.amountMinor)],
      [w.status, row.paid ? screen.paid : row.sub],
    ];
  return [
    [w.collector, row.collector],
    [w.relation, row.relation],
    [w.time, row.time],
    [w.status, row.waiting && !approved ? screen.waitingLong : screen.approved],
  ];
}

/** The detail's one action: approving a waiting pickup does its thing; the rest answer with the note. */
function actionOf(row: BoardRow, w: HeroBoardWords, approved: boolean) {
  if (row.kind === "session") return { label: w.openRegister, approve: false };
  if (row.kind === "invoice")
    return { label: row.paid ? w.viewReceipt : w.sendReminder, approve: false };
  if (row.waiting && !approved) return { label: w.approve, approve: true };
  return { label: w.resendCode, approve: false };
}

function BoardRowButton({
  row,
  words,
  screen,
  lang,
  open,
  approved,
  note,
  money,
  onOpen,
  onAction,
}: {
  money: MoneyText;
  row: BoardRow;
  words: HeroBoardWords;
  screen: BoardScreen;
  lang: string;
  open: boolean;
  approved: boolean;
  note: string;
  onOpen: (open: boolean) => void;
  onAction: (approve: boolean) => void;
}) {
  const headId = useId();
  const name = rowName(row, screen);
  const act = actionOf(row, words, approved);
  const hot = row.kind === "pickup" && row.waiting && !approved;
  return (
    <Popover isOpen={open} onOpenChange={onOpen}>
      <Button
        className={cn(
          "hhc-li hhb-row",
          row.kind === "session" ? `p-${row.tone}` : "wav",
          hot && "hot",
        )}
      >
        <Lead lang={lang} row={row} />
        <RowText name={name} sub={rowSub(row, approved, screen)} />
        <Trail approved={approved} money={money} row={row} screen={screen} />
      </Button>
      <Popover.Content className="hhb-pop" offset={6} placement="bottom">
        <Popover.Dialog aria-labelledby={headId} className="hhb-dlg">
          <div className="hhb-pop-h">
            <b className="hhb-pop-t" id={headId}>
              <span className="sr-only">{words.details}: </span>
              {name}
            </b>
            <KitButton
              isIconOnly
              aria-label={words.close}
              size="sm"
              variant="ghost"
              onPress={() => onOpen(false)}
            >
              <Xmark aria-hidden="true" />
            </KitButton>
          </div>
          <dl className="hhb-pop-dl">
            {fields(row, words, screen, approved, money).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <KitButton
            className="w-full"
            size="sm"
            variant="secondary"
            onPress={() => onAction(act.approve)}
          >
            {act.label}
          </KitButton>
          <p aria-live="polite" className="hhb-pop-note" role="status">
            {note}
          </p>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

export function HeroBoard({
  viewW,
  viewH,
  theme,
  rootClass,
  lang,
  dir,
  copy: board,
  amounts,
}: {
  /** Every amount the board shows, minor units to text, formatted on the server (`priceText`). */
  amounts: Readonly<Record<number, string>>;
  /** The board's size in px (the captured screen's). */
  viewW: number;
  viewH: number;
  /** The screen's theme; unset, it follows the page (as `LiveShot`). */
  theme?: "light" | "dark";
  /** The generated screen's root class (the captured rules' scope). */
  rootClass?: string;
  /** The page's language tag ("ar") and direction: the board speaks and mirrors with the page. */
  lang: string;
  dir: "ltr" | "rtl";
  /** Every word the board shows, in the page's language (./hero-board `boardCopy`). */
  copy: BoardCopy;
}) {
  const copy = useSiteCopyOptional();
  const frames = (copy?.settings.land as { frames?: Partial<FrameWords> } | undefined)?.frames;
  const words = heroBoardWords(board.words, frames);
  const screen = board.screen;

  const [venueId, setVenueId] = useState<VenueId>(DEFAULT_VENUE);
  const [approved, setApproved] = useState<ReadonlySet<string>>(() => new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<{ row: string; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  /** Once a visitor changed something the figures no longer roll in (they would replay on a swap). */
  const [touched, setTouched] = useState(false);
  const [held, setHeld] = useState(false);
  /** Bumped by every change, so the idle clock starts again. */
  const [beat, setBeat] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const money: MoneyText = (minor) => amounts[minor] ?? String(minor);

  const changed = useCallback(() => {
    setDirty(true);
    setTouched(true);
    setBeat((b) => b + 1);
  }, []);

  const reset = useCallback(() => {
    setVenueId(DEFAULT_VENUE);
    setApproved(new Set());
    setOpen(null);
    setNote(null);
    setDirty(false);
  }, []);

  // 20 s untouched: back to the board as designed (never while it is held or a detail is open)
  useEffect(() => {
    // every change (`beat`) starts the clock again
    if (!dirty || held || open || beat < 0) return;
    const t = window.setTimeout(reset, IDLE_RESET_MS);
    return () => window.clearTimeout(t);
  }, [dirty, held, open, beat, reset]);

  const venue = venueOf(board.venues, venueId);

  const onPointerEnter = (e: PointerEvent) => {
    if (e.pointerType === "mouse") setHeld(true);
  };
  const onPointerLeave = () => {
    if (!box.current?.contains(document.activeElement)) setHeld(false);
  };
  const onBlur = (e: FocusEvent) => {
    if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
      setHeld(false);
  };

  const rowProps = (row: BoardRow) => ({
    row,
    words,
    screen,
    lang,
    open: open === row.id,
    approved: approved.has(row.id),
    note: note?.row === row.id ? note.text : "",
    money,
    onOpen: (o: boolean) => {
      setOpen(o ? row.id : null);
      if (!o) setNote(null);
      changed();
    },
    onAction: (approve: boolean) => {
      if (approve) setApproved((s) => new Set(s).add(row.id));
      setNote({ row: row.id, text: approve ? words.approved : words.hint });
      changed();
    },
  });

  const card = (q: string, big: ReactNode, rows: readonly BoardRow[]) => (
    <div aria-label={q} className="hhc-p" role="group">
      <span aria-hidden="true" className="hhc-q">
        <i />
        {q}
      </span>
      {big}
      <div className="hhc-list">
        {rows.map((row) => (
          <BoardRowButton key={row.id} {...rowProps(row)} />
        ))}
      </div>
    </div>
  );

  return (
    <FitBox
      aria-label={words.region}
      className="hhb relative block w-full overflow-clip"
      data-changed={touched ? "" : undefined}
      data-hold={held || open ? "" : undefined}
      data-ld-nocount=""
      dir={dir}
      fit={{ w: viewW }}
      role="region"
      style={
        {
          aspectRatio: `${viewW} / ${viewH}`,
          containerType: "inline-size",
          "--ld-view-w": `${viewW}px`,
        } as CSSProperties
      }
      onBlur={onBlur}
      onFocus={() => setHeld(true)}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div
        ref={box}
        className={cn("axl", theme, rootClass)}
        data-fit-in=""
        lang={lang}
        style={{
          width: `${viewW}px`,
          height: `${viewH}px`,
          position: "absolute",
          insetBlockStart: 0,
          insetInlineStart: 0,
          margin: 0,
          // the start corner: the box is anchored at the inline start, so it scales from there
          transformOrigin: dir === "rtl" ? "100% 0" : "0 0",
          transform: "scale(var(--shot-scale, 1))",
        }}
      >
        <div className="hhc-in" style={{ margin: 0, width: viewW, height: viewH }}>
          <div className="hhc-top">
            <span className="hhc-crumb">
              <span>{screen.crumbHome}</span>
              <svg aria-hidden="true" className="ic rtl:-scale-x-100" viewBox="0 0 24 24">
                <path d="M9 6l6 6-6 6" />
              </svg>
              <b>{screen.crumbToday}</b>
            </span>
            <span className="grow" />
            <span className="hhc-live">
              <i aria-hidden="true" />
              {screen.live}
            </span>
            {/* the segment's arrow keys run with the page's direction */}
            <I18nProvider locale={lang}>
              <RadioGroup
                aria-label={words.venues}
                className="seg hhb-seg"
                orientation="horizontal"
                value={venueId}
                onChange={(v) => {
                  setVenueId(v as VenueId);
                  setOpen(null);
                  setNote(null);
                  changed();
                }}
              >
                {board.venues.map((v) => (
                  <Radio
                    key={v.id}
                    className={({ isSelected }) => cn("hhb-opt", isSelected && "on") ?? ""}
                    value={v.id}
                  >
                    {v.label}
                  </Radio>
                ))}
              </RadioGroup>
            </I18nProvider>
          </div>
          <div className="hhc-ttl">
            <b>{board.time}</b>
            <span>{`${board.academy} · ${venue.running}`}</span>
          </div>
          <div key={venueId} className={cn("hhc-cols", touched && "hhb-swap")}>
            {card(
              screen.qIn,
              <span className="hhc-big">
                <b>{venue.inCount}</b>
                <span>{fill(screen.inLine, { n: venue.expected })}</span>
              </span>,
              venue.sessions,
            )}
            {card(
              screen.qOwe,
              <span className="hhc-big">
                <b className="m">{money(venue.overdueMinor)}</b>
                <span>
                  {screen.overdue}
                  <br />
                  {fill(screen.invoices, { n: venue.invoices })}
                </span>
              </span>,
              venue.money,
            )}
            {card(
              screen.qCollect,
              <span className="hhc-big">
                <b>{venue.pickups}</b>
                <span>{screen.pickups}</span>
              </span>,
              venue.collecting,
            )}
          </div>
        </div>
      </div>
    </FitBox>
  );
}
