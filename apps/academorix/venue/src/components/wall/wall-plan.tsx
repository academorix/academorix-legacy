import { planDrawing, type VenueLive, type VenueModel } from "@academorix/venue";
import { useMemo } from "react";

import { layoutChips, type ChipCandidate, type ChipForm } from "../live/chip-layout";
import { VenuePlan } from "@/components/plan/venue-plan";
import { useBox } from "./use-box";
import { estimateChip, fitPlan, STATUS_DOT, WALL_CHIP_CLASS, wallFontPx } from "./wall-state";

/*
 * The wall's Plan (reduced motion, or a device with no 3D): the same drawing as the live page's Plan with the
 * same large labels as the 3D wall (a name, a status word and counts), as HTML over the drawing so the font can
 * grow with the screen. Nothing on it can be chosen or focused (`inert`): a wall has no controls. The drawing
 * of a real place never mirrors, so the label layer is pinned left to right too (W11).
 */

export interface WallPlanProps {
  model: VenueModel;
  live: VenueLive | null;
  ariaLabel: string;
  labelOf(spaceId: string): string;
  detailOf(spaceId: string): string | null;
}

interface Placed {
  id: string;
  name: string;
  detail: string | null;
  status: string | null;
  form: ChipForm;
  x: number;
  y: number;
}

const none = () => undefined;

export function WallPlan(p: WallPlanProps) {
  const [ref, size] = useBox<HTMLDivElement>();
  const fontPx = wallFontPx(size.w);
  const { labelOf, detailOf, live } = p;
  const drawing = useMemo(() => planDrawing(p.model, 0), [p.model]);

  const placed: Placed[] = useMemo(() => {
    if (!size.w || !size.h) return [];
    const fit = fitPlan(size, drawing.size);
    const info = new Map<string, { name: string; detail: string | null; status: string | null }>();
    const candidates: ChipCandidate[] = [];
    for (const s of drawing.spaces) {
      if (s.group) continue;
      const name = labelOf(s.id);
      const detail = detailOf(s.id);
      const status = live?.spaces[s.id]?.status ?? null;
      const busy = Boolean(status && status !== "free");
      const full = estimateChip((detail ? `${name} ${detail} ` : name).length, fontPx, busy);
      const short = estimateChip(name.length, fontPx, false);
      info.set(s.id, { name, detail, status });
      candidates.push({
        id: s.id,
        // the label sits on the space's centre (a chip's anchor is its bottom centre)
        x: fit.x(s.rect[0] + s.rect[2] / 2),
        y: fit.y(s.rect[1] + s.rect[3] / 2) + full.h / 2,
        visible: true,
        status: status ?? undefined,
        area: Math.max(0, s.rect[2] * s.rect[3]),
        selected: false,
        hovered: false,
        full,
        short,
      });
    }
    return layoutChips(candidates).map((c) => ({ ...c, ...info.get(c.id)! }));
  }, [size, drawing, fontPx, labelOf, detailOf, live]);

  return (
    <div ref={ref} className="relative h-full w-full overflow-hidden" dir="ltr">
      <div inert className="h-full w-full">
        <VenuePlan
          ariaLabel={p.ariaLabel}
          hovered={null}
          label={p.labelOf}
          level={0}
          live={p.live}
          model={p.model}
          selected={null}
          onHover={none}
          onSelect={none}
        />
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ fontSize: fontPx }}
      >
        {placed
          .filter((c) => c.form !== "hidden")
          .map((c) => (
            <span
              key={c.id}
              className={`${WALL_CHIP_CLASS} start-0`}
              data-space={c.id}
              style={{ transform: `translate3d(${Math.round(c.x)}px, ${Math.round(c.y)}px, 0)` }}
            >
              {c.form === "full" && c.status && c.status !== "free" ? (
                <span
                  className={`size-[0.6em] shrink-0 rounded-full ${STATUS_DOT[c.status as keyof typeof STATUS_DOT]}`}
                />
              ) : null}
              <span className="truncate font-semibold">{c.name}</span>
              {c.form === "full" && c.detail ? (
                <span className="truncate text-muted">{c.detail}</span>
              ) : null}
            </span>
          ))}
      </div>
    </div>
  );
}
