import { Radio, RadioGroup } from "@heroui/react";
import { clsx } from "clsx";
import { useId, type ReactNode } from "react";

import {
  PREVIEW_H,
  PREVIEW_TOP,
  PREVIEW_W,
  densityPreviewRows,
  sidebarPreviewWidth,
  type PreviewDensity,
  type PreviewSidebar,
} from "./choice-previews-model";

/*
 * Illustrated choice cards (row 20.34; owner answer §20 "Illustrated choices"): a HeroUI radio
 * group drawn as cards, each with a small preview of what the choice looks like — for choices
 * that are visual (theme, density, layout, sidebar behaviour), like Azure's Appearance page.
 * The previews are drawn from tokens, so inside an academy they take the academy accent.
 * Selection is shown by the radio dot and the accent border, never colour alone; keyboard:
 * arrows move, the group is one tab stop. The preview is decorative (`aria-hidden`); the label
 * carries the meaning.
 */

export type ChoiceCardOption<T extends string> = {
  id: T;
  label: string;
  /** One short line under the label (optional; most visual choices need none). */
  description?: string;
  preview: ReactNode;
  isDisabled?: boolean;
};

export function ChoiceCards<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  isDisabled,
  className,
  look = "default",
}: {
  ariaLabel: string;
  options: readonly ChoiceCardOption<T>[];
  value: T;
  onChange: (value: T) => void;
  isDisabled?: boolean;
  className?: string;
  /**
   * `board`: the Website editor's cards (canvas EditorMain `w7-pc`): a field-filled card with a 1 px
   * edge and 4 px corners, the preview in a page-coloured frame, the radio and its name under it
   * (the name may wrap), the chosen card tinted with a 2 px mark edge. Opt in; nothing else changes.
   */
  look?: "default" | "board";
}) {
  const board = look === "board";
  return (
    <RadioGroup
      aria-label={ariaLabel}
      className={clsx("grid w-full grid-cols-3 gap-2", className)}
      isDisabled={isDisabled}
      orientation="horizontal"
      value={value}
      variant="secondary"
      onChange={(v) => {
        const next = options.find((o) => o.id === v);
        if (next) onChange(next.id);
      }}
    >
      {options.map((o) => (
        <Radio key={o.id} className="mt-0! min-w-0" isDisabled={o.isDisabled} value={o.id}>
          <Radio.Content
            className={clsx(
              "group flex w-full cursor-pointer flex-col transition-colors data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-60",
              board
                ? "gap-1.5 rounded-[4px] bg-field-background p-2 shadow-[inset_0_0_0_1px_var(--field-border)] data-[hovered=true]:bg-surface-secondary data-[selected=true]:bg-accent-soft data-[selected=true]:shadow-[inset_0_0_0_2px_var(--mark)]"
                : "gap-2 rounded-lg border border-separator p-2 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-mark data-[selected=true]:bg-accent-soft/40",
            )}
          >
            <span
              aria-hidden
              className={clsx(
                "block w-full overflow-hidden",
                board
                  ? "h-12 rounded-[4px] bg-background p-1.5 shadow-[inset_0_0_0_1px_var(--separator)] [&>*]:aspect-auto! [&>*]:h-full [&>*]:rounded-[2px]"
                  : "rounded-md border border-separator",
              )}
            >
              {o.preview}
            </span>
            <span
              className={clsx("flex min-w-0 gap-1.5", board ? "items-start" : "items-center gap-2")}
            >
              <Radio.Control className={board ? "mt-px shrink-0" : undefined}>
                <Radio.Indicator />
              </Radio.Control>
              <span
                className={
                  board
                    ? "text-[13px] leading-snug font-semibold!"
                    : "truncate type-caption font-medium"
                }
              >
                {o.label}
              </span>
            </span>
            {o.description ? <span className="type-small text-muted">{o.description}</span> : null}
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

// --- previews ---------------------------------------------------------------------------------

function Frame({ children }: { children: ReactNode }) {
  return (
    <svg
      className="block h-auto w-full rtl:-scale-x-100"
      focusable="false"
      viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}
    >
      {children}
    </svg>
  );
}

/** One mini console in a fixed palette (light or dark), whatever the current theme is. */
function ModeScene({
  tone,
  x = 0,
  w = PREVIEW_W,
}: {
  tone: "light" | "dark";
  x?: number;
  w?: number;
}) {
  const page = tone === "light" ? "fill-(--paper)" : "fill-(--night)";
  const panel = tone === "light" ? "fill-(--white)" : "fill-(--graphite)";
  const ink = tone === "light" ? "fill-(--graphite)" : "fill-(--chalk)";
  return (
    <g>
      <rect className={page} height={PREVIEW_H} width={w} x={x} y={0} />
      <rect className={panel} height={PREVIEW_H} width={24} x={x} y={0} />
      <rect className="fill-accent" height={4} rx={1} width={14} x={x + 5} y={8} />
      <rect className={clsx(ink, "opacity-40")} height={3} rx={1} width={14} x={x + 5} y={18} />
      <rect className={clsx(ink, "opacity-40")} height={3} rx={1} width={12} x={x + 5} y={26} />
      <rect className={clsx(ink, "opacity-40")} height={3} rx={1} width={14} x={x + 5} y={34} />
      <rect className={ink} height={5} rx={1} width={Math.max(w - 44, 10)} x={x + 32} y={10} />
      <rect className={panel} height={30} rx={2} width={Math.max(w - 38, 12)} x={x + 30} y={22} />
      <rect className="fill-accent" height={5} rx={1} width={16} x={x + 34} y={28} />
    </g>
  );
}

/** Theme mode: light, dark, or system (half and half). */
export function ModePreview({ mode }: { mode: "light" | "dark" | "system" }) {
  const clipId = `choice-mode-${useId().replaceAll(":", "")}`;
  if (mode === "system") {
    return (
      <Frame>
        <defs>
          <clipPath id={clipId}>
            <rect height={PREVIEW_H} width={PREVIEW_W / 2} x={PREVIEW_W / 2} y={0} />
          </clipPath>
        </defs>
        <ModeScene tone="light" />
        <g clipPath={`url(#${clipId})`}>
          <ModeScene tone="dark" />
        </g>
      </Frame>
    );
  }
  return (
    <Frame>
      <ModeScene tone={mode} />
    </Frame>
  );
}

/** Density: the same list with more or fewer rows in the frame. Current theme tokens. */
export function DensityPreview({ density }: { density: PreviewDensity }) {
  return (
    <Frame>
      <rect className="fill-surface" height={PREVIEW_H} width={PREVIEW_W} />
      <rect className="fill-surface-secondary" height={PREVIEW_TOP} width={PREVIEW_W} />
      <rect className="fill-accent" height={4} rx={1} width={18} x={6} y={4} />
      {densityPreviewRows(density).map((row, i) => (
        <g key={row.y}>
          <rect
            className={i === 0 ? "fill-accent" : "fill-muted opacity-50"}
            height={row.h}
            rx={1}
            width={row.h}
            x={8}
            y={row.y}
          />
          <rect
            className="fill-muted opacity-40"
            height={Math.max(row.h - 2, 2)}
            rx={1}
            width={i % 2 === 0 ? 64 : 52}
            x={8 + row.h + 6}
            y={row.y + 1}
          />
          <rect
            className="fill-separator"
            height={0.75}
            width={PREVIEW_W - 16}
            x={8}
            y={row.y + row.h + 1.5}
          />
        </g>
      ))}
    </Frame>
  );
}

/** Sidebar behaviour: expanded labels, the collapsed icon rail, or auto (follows the window). */
export function SidebarPreview({ mode }: { mode: PreviewSidebar }) {
  const w = sidebarPreviewWidth(mode);
  const items = [16, 26, 36, 46];
  return (
    <Frame>
      <rect className="fill-surface" height={PREVIEW_H} width={PREVIEW_W} />
      <rect className="fill-surface-secondary" height={PREVIEW_H} width={w} />
      {mode === "auto" ? (
        <line
          className="stroke-muted"
          strokeDasharray="3 2"
          strokeWidth={1}
          x1={w}
          x2={w}
          y1={0}
          y2={PREVIEW_H}
        />
      ) : null}
      {items.map((y, i) => (
        <g key={y}>
          <rect
            className={i === 0 ? "fill-accent" : "fill-muted opacity-50"}
            height={5}
            rx={1}
            width={5}
            x={w >= 20 ? 5 : (w - 5) / 2}
            y={y}
          />
          {w >= 20 ? (
            <rect
              className="fill-muted opacity-40"
              height={3}
              rx={1}
              width={w - 16}
              x={12}
              y={y + 1}
            />
          ) : null}
        </g>
      ))}
      <rect className="fill-muted opacity-60" height={5} rx={1} width={40} x={w + 8} y={8} />
      <rect
        className="fill-surface-secondary"
        height={36}
        rx={2}
        width={PREVIEW_W - w - 16}
        x={w + 8}
        y={20}
      />
      <rect className="fill-accent" height={5} rx={1} width={16} x={w + 12} y={26} />
    </Frame>
  );
}
