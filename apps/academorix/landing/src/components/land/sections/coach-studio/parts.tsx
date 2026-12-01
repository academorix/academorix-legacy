/**
 * Small parts of the Coach Studio page, drawn as the boards draw them: layer chips, shirt numbers in
 * a line of words, and the product pieces beside a lifted layer (a row of chips, a card, the
 * Assistant's draft card). These are pictures of the product in words: drawn, chips and the card's
 * buttons are plain text with the product's look and never take a press. With `live` (a row inside a
 * `kit/example-picture` box, ./row) they answer a press through ./parts-client: a chip with a state
 * flips, the step chips switch, the rest shows the example note (ui.md "Frames"); a drill of a plan
 * and a day of a week are rows that open their detail in the box's drawer (./session).
 */
import {
  ArrowShapeTurnUpRight,
  Calendar,
  Check,
  CircleCheckFill,
  Eye,
  EyeSlash,
  Layers,
  Lock,
  Persons,
  Play,
  Square,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { StudioBlock, StudioChip, StudioLayerWords } from "@/src/constants/marketing/content";

import { AiMark } from "#components/land/brand/ai-mark";
import { ExampleRow } from "#components/land/kit/example-controls";
import { Photo } from "#components/land/kit/photo";
import { ActionLive, ChipLive, StepsLive } from "./parts-client";

/** A line of words where `{n}` paints a shirt number and `[[words]]` an attached chip. */
export function Shirts({ text }: { text: string }) {
  const parts = text.split(/(\{\d+\}|\[\[[^\]]+\]\])/);
  return (
    <>
      {parts.map((p, i) => {
        const shirt = /^\{(\d+)\}$/.exec(p);
        if (shirt)
          return (
            <span key={i} className="csl-shirt">
              {shirt[1]}
            </span>
          );
        const chip = /^\[\[(.+)\]\]$/.exec(p);
        if (chip)
          return (
            <span key={i} className="csl-lchip on">
              <Check aria-hidden="true" />
              {chip[1]}
            </span>
          );
        return p;
      })}
    </>
  );
}

/** One chip: on (tint and its mark), off (muted, struck eye) or plain. */
function Chip({
  chip,
  icon,
  words,
}: {
  chip: StudioChip;
  icon: "check" | "eye";
  words?: StudioLayerWords;
}) {
  const on = chip.state === "on";
  const off = chip.state === "off";
  const Mark = off ? EyeSlash : on ? (icon === "eye" ? Eye : Check) : null;
  // A layer chip says "shown" or "hidden" to a screen reader; the eye says it to the eye.
  const said = icon === "eye" && words ? (on ? words.shown : off ? words.hidden : null) : null;
  return (
    <li className={cn("csl-lchip", on && "on", off && "csl-off")}>
      {Mark ? <Mark aria-hidden="true" /> : null}
      {chip.label}
      {said ? <span className="sr-only">: {said}</span> : null}
    </li>
  );
}

/** A row of chips with an optional label over it. */
export function LayerChips({
  chips,
  icon = "check",
  label,
  title,
  words,
  className,
  live,
}: {
  chips: readonly StudioChip[];
  icon?: "check" | "eye";
  /** Accessible name of the list when there is no visible title. */
  label?: string;
  /** A visible label over the chips. */
  title?: string;
  words?: StudioLayerWords;
  className?: string;
  /** The chips answer a press (inside an example picture). */
  live?: boolean;
}) {
  const list = (
    <ul aria-label={title ? undefined : label} className={cn("csl-chips", !title && className)}>
      {chips.map((c) =>
        live ? (
          <ChipLive key={c.label} chip={c} icon={icon} words={words} />
        ) : (
          <Chip key={c.label} chip={c} icon={icon} words={words} />
        ),
      )}
    </ul>
  );
  if (!title) return list;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <p className="ld-label m-0 text-muted">{title}</p>
      {list}
    </div>
  );
}

const HEAD_ICON = {
  zone: Square,
  steps: Layers,
  share: ArrowShapeTurnUpRight,
  players: Persons,
  plan: Calendar,
  week: Calendar,
} as const;

/** A staff member's official photo with its verified mark (staff only; never a child). */
function StaffPhoto({ id, locale }: { id: string; locale: Locale }) {
  return (
    <span className="csl-av">
      <span className="csl-av-img">
        <Photo alt="" fill id={id} locale={locale} sizes="28px" />
      </span>
      <CircleCheckFill aria-hidden="true" className="csl-av-ok" />
    </span>
  );
}

/** The parts of a card, in the boards' order. */
function CardBody({
  block,
  locale,
  words,
  live,
}: {
  block: StudioBlock;
  locale: Locale;
  words?: StudioLayerWords;
  live?: boolean;
}) {
  const Icon = block.icon && block.icon !== "ai" ? HEAD_ICON[block.icon] : null;
  const head: ReactNode =
    block.title || block.meta || block.badge ? (
      <p className="csl-ch">
        {block.icon === "ai" ? <AiMark className="size-4 text-(--ai-ink)" /> : null}
        {Icon ? <Icon aria-hidden="true" /> : null}
        <span className="min-w-0">{block.title}</span>
        <span className="grow" />
        {block.meta ? <span className="ld-small text-muted">{block.meta}</span> : null}
        {block.badge ? (
          <span className="ld-st">
            <Lock aria-hidden="true" />
            {block.badge}
          </span>
        ) : null}
      </p>
    ) : null;
  return (
    <>
      {head}
      {block.fields?.length ? (
        <dl className="csl-fields">
          {block.fields.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd className="csl-fld">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {block.chips?.length ? (
        <LayerChips chips={block.chips} icon={block.chipIcon} live={live} words={words} />
      ) : null}
      {block.steps?.length && live ? (
        <StepsLive label={block.title ?? ""} step={block.step ?? 0} steps={block.steps} />
      ) : null}
      {block.steps?.length && !live ? (
        <div aria-hidden="true" className="csl-tl">
          <span className="csl-playb">
            <Play />
          </span>
          <span className="csl-stepchips">
            {block.steps.map((s, i) => (
              <span key={s} className={cn("csl-step", i === (block.step ?? 0) && "on")}>
                {s}
              </span>
            ))}
          </span>
          <span className="csl-track">
            <span
              className="csl-fill"
              style={{ "--f": ((block.step ?? 0) + 0.5) / block.steps.length } as CSSProperties}
            />
          </span>
        </div>
      ) : null}
      {block.runs?.length ? (
        <ol className="csl-runs">
          {block.runs.map((r, i) =>
            live ? (
              <li key={r}>
                <ExampleRow
                  className="flex min-h-10 w-full items-center gap-3 rounded-(--radius) text-start"
                  detail={
                    <>
                      {block.title ? <span className="text-muted">{block.title}</span> : null}
                      <span className="leading-[1.8]">
                        <Shirts text={r} />
                      </span>
                    </>
                  }
                  title={`${i + 1}. ${r.replace(/\{(\d+)\}/g, "$1").replace(/\[\[([^\]]+)\]\]/g, "$1")}`}
                >
                  <i aria-hidden="true">{i + 1}</i>
                  <span className="leading-[1.8]">
                    <Shirts text={r} />
                  </span>
                </ExampleRow>
              </li>
            ) : (
              <li key={r}>
                <i aria-hidden="true">{i + 1}</i>
                <span>
                  <Shirts text={r} />
                </span>
              </li>
            ),
          )}
        </ol>
      ) : null}
      {block.week?.length ? (
        <ul className="csl-week">
          {block.week.map((w) => {
            const row = (
              <>
                <span className="d">{w.day}</span>
                <span className="w">
                  <b>{w.title}</b>
                  <small>{w.meta}</small>
                </span>
                <span className="csl-lchip on">
                  <Check aria-hidden="true" />
                  {w.chip}
                </span>
              </>
            );
            // a live row is a button with the row's look; the line between rows moves to its item
            return live ? (
              <li key={w.day + w.title} className="border-t border-(--separator) first:border-t-0">
                <ExampleRow
                  className="csl-wk w-full rounded-(--radius) text-start"
                  detail={
                    <>
                      <span className="text-muted">{w.day}</span>
                      <span>{w.meta}</span>
                      <span className="csl-lchip on self-start">
                        <Check aria-hidden="true" />
                        {w.chip}
                      </span>
                    </>
                  }
                  title={w.title}
                >
                  {row}
                </ExampleRow>
              </li>
            ) : (
              <li key={w.day + w.title} className="csl-wk">
                {row}
              </li>
            );
          })}
        </ul>
      ) : null}
      {block.messages?.map((m) => (
        <div key={m.name + m.time} className="csl-msg">
          <StaffPhoto id={m.photo} locale={locale} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <b>
              {m.name}
              <small>{m.time}</small>
            </b>
            <span>
              {m.mention ? <span className="csl-men">{m.mention}</span> : null}
              {m.mention ? " " : null}
              {m.text}
            </span>
          </span>
        </div>
      ))}
      {block.progress ? (
        <div className="flex flex-col gap-2">
          <p className="ld-small m-0 flex justify-between gap-3">
            <span>{block.progress.label}</span>
            {block.progress.meta ? <span className="text-muted">{block.progress.meta}</span> : null}
          </p>
          <span aria-hidden="true" className="csl-prog">
            <i style={{ "--f": block.progress.done / block.progress.total } as CSSProperties} />
          </span>
        </div>
      ) : null}
      {block.body ? <p className="m-0">{block.body}</p> : null}
      {block.actions?.length ? (
        <p className="m-0 flex flex-wrap gap-2">
          {block.actions.map((a, i) =>
            live ? (
              <ActionLive key={a} main={i === block.actions!.length - 1} text={a} />
            ) : (
              <span
                key={a}
                className={cn("csl-mbtn", i === block.actions!.length - 1 && "csl-mbtn-main")}
              >
                {a}
              </span>
            ),
          )}
        </p>
      ) : null}
      {block.cap ? <p className="ld-fine m-0 text-muted">{block.cap}</p> : null}
      {block.note ? <p className="ld-small m-0 text-muted">{block.note}</p> : null}
    </>
  );
}

/** One block beside a lifted layer (`live`: it answers a press, inside an example picture). */
export function Block({
  block,
  locale,
  words,
  live,
}: {
  block: StudioBlock;
  locale: Locale;
  words?: StudioLayerWords;
  live?: boolean;
}) {
  // A phone shows every block desktop shows (ACA-2291): a desktop block draws at every width, and the
  // shorter copy a phone board drew (`only: "phone"`) is never drawn.
  if (block.only === "phone") return null;
  if (block.kind === "chips")
    return (
      <LayerChips
        chips={block.chips ?? []}
        icon={block.chipIcon}
        live={live}
        title={block.title}
        words={words}
      />
    );
  return (
    <div className={block.kind === "draft" ? "csl-draft" : "csl-card"}>
      <CardBody block={block} live={live} locale={locale} words={words} />
    </div>
  );
}
