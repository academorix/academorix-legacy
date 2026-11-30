import {
  resolveKeyframes,
  type BoardCommand,
  type BoardContent,
  type BoardToken,
} from "@academorix/domain";
import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { playerMoments, stepMoment, type MomentReason } from "./moment-model";
import { SelectInput, TextInput } from "./studio-kit";
import { formatBallStarter, parseBallStarter, slotInZone, zoneOccupants } from "./zone-model";

interface PanelProps {
  content: BoardContent;
  /** The step shown on the board (0 = as drawn). */
  active: number;
  onActive: (k: number) => void;
  readOnly: boolean;
  exec: (cmd: BoardCommand, coalesceKey?: string) => void;
}

const people = (c: BoardContent): BoardToken[] => c.tokens.filter((t) => t.kind !== "ball");
const tokenName = (t: BoardToken) =>
  t.label || (t.number != null ? `#${t.number}` : t.role || t.id);

/**
 * Zone instructions (zone assignment), the ball starter and "find your moment", for a set on the
 * board. Zones, positions and the ball token are the board's own; nothing new is stored beyond
 * the zone label (the instruction) and the ball token's note (the starter + cue).
 */
export function ZoneInstructionsPanel({
  content,
  active,
  onActive: _a,
  readOnly,
  exec,
}: PanelProps) {
  const t = useT();
  const players = people(content);
  const positions = useMemo(
    () => resolveKeyframes(content)[Math.min(active, content.frames.length)]!,
    [content, active],
  );
  const occupants = useMemo(
    () =>
      zoneOccupants(
        content.zones,
        people(content).map((p) => p.id),
        positions,
      ),
    [content, positions],
  );

  const moveTo = (tokenId: string, zoneId: string) => {
    const z = content.zones.find((x) => x.id === zoneId);
    if (!z) return;
    const here = occupants[zoneId] ?? [];
    const p = slotInZone(z, here.length, here.length + 1);
    if (active > 0 && content.frames[active - 1]) {
      exec({
        type: "frame_positions",
        frameId: content.frames[active - 1]!.id,
        positions: { [tokenId]: p },
      });
    } else {
      exec({ type: "update", id: tokenId, patch: { x: p.x, y: p.y } });
    }
  };

  return (
    <Card className="gap-2 p-3">
      <p className="type-label text-muted">{t("console.studio.zones.title")}</p>
      {!content.zones.length ? (
        <p className="type-small text-muted">{t("console.studio.zones.none")}</p>
      ) : null}
      {content.zones.map((z, i) => {
        const here = occupants[z.id] ?? [];
        return (
          <div key={z.id} className="space-y-1 border-b border-border pb-2 last:border-b-0">
            <TextInput
              disabled={readOnly}
              label={t("console.studio.zones.instruction", { n: i + 1 })}
              maxLength={40}
              value={z.label ?? ""}
              onChange={(v) =>
                exec({ type: "update", id: z.id, patch: { label: v || null } }, `zone:${z.id}`)
              }
            />
            <p className="type-small text-muted">
              {here.length
                ? here
                    .map((id) => players.find((p) => p.id === id))
                    .filter((p): p is BoardToken => !!p)
                    .map(tokenName)
                    .join(", ")
                : t("console.studio.zones.empty")}
            </p>
            {!readOnly && players.length ? (
              <SelectInput
                label={t("console.studio.zones.assign")}
                options={[
                  { id: "", label: t("console.studio.zones.pickPlayer") },
                  ...players
                    .filter((p) => !here.includes(p.id))
                    .map((p) => ({ id: p.id, label: tokenName(p) })),
                ]}
                value=""
                onChange={(id) => id && moveTo(id, z.id)}
              />
            ) : null}
          </div>
        );
      })}
    </Card>
  );
}

/** Which player or coach starts the ball, and the cue that starts it. */
export function BallStarterPanel({ content, readOnly, exec }: PanelProps) {
  const t = useT();
  const ball = content.tokens.find((x) => x.kind === "ball");
  if (!ball) return null;
  const starter = parseBallStarter(ball.note);
  const who = content.tokens.filter((x) => x.kind === "player" || x.kind === "coach");
  const write = (tokenId: string, cue: string, key?: string) =>
    exec(
      {
        type: "update",
        id: ball.id,
        patch: { note: formatBallStarter(tokenId ? { tokenId, cue } : null) },
      },
      key,
    );
  return (
    <Card className="gap-2 p-3">
      <p className="type-label text-muted">{t("console.studio.zones.ballStarter")}</p>
      <SelectInput
        disabled={readOnly}
        label={t("console.studio.zones.startedBy")}
        options={[
          { id: "", label: t("console.studio.zones.nobody") },
          ...who.map((p) => ({ id: p.id, label: tokenName(p) })),
        ]}
        value={starter?.tokenId ?? ""}
        onChange={(id) => write(id, starter?.cue ?? "")}
      />
      <TextInput
        disabled={readOnly || !starter}
        label={t("console.studio.zones.starterCue")}
        maxLength={120}
        value={starter?.cue ?? ""}
        onChange={(v) => starter && write(starter.tokenId, v, `starter:${ball.id}`)}
      />
    </Card>
  );
}

/** Step through the set to the moments a chosen player acts. */
export function MomentFinder({ content, active, onActive }: PanelProps) {
  const t = useT();
  const players = people(content);
  const [pick, setPick] = useState("");
  const tokenId = pick || players[0]?.id || "";
  const moments = (() => {
    if (!tokenId) return [];
    const ball = content.tokens.find((x) => x.kind === "ball");
    return playerMoments({
      tokenId,
      keyframes: resolveKeyframes(content),
      arrows: content.arrows,
      startsBall: parseBallStarter(ball?.note)?.tokenId === tokenId,
    });
  })();
  const reason: Record<MomentReason, string> = {
    starts: t("console.studio.zones.reasonStarts"),
    moves: t("console.studio.zones.reasonMoves"),
    arrow: t("console.studio.zones.reasonArrow"),
  };
  const current = moments.find((m) => m.frame === active);
  const go = (dir: 1 | -1) => {
    const m = stepMoment(moments, active, dir);
    if (m) onActive(m.frame);
  };
  return (
    <Card className="gap-2 p-3">
      <p className="type-label text-muted">{t("console.studio.zones.findMoment")}</p>
      {!players.length ? (
        <p className="type-small text-muted">{t("console.studio.zones.noPlayers")}</p>
      ) : (
        <>
          <SelectInput
            label={t("console.studio.zones.player")}
            options={players.map((p) => ({ id: p.id, label: tokenName(p) }))}
            value={tokenId}
            onChange={setPick}
          />
          <div className="flex items-center gap-2">
            <Button
              isIconOnly
              aria-label={t("console.studio.zones.prevMoment")}
              isDisabled={!moments.length}
              size="sm"
              variant="secondary"
              onPress={() => go(-1)}
            >
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Button
              isIconOnly
              aria-label={t("console.studio.zones.nextMoment")}
              isDisabled={!moments.length}
              size="sm"
              variant="secondary"
              onPress={() => go(1)}
            >
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <p aria-live="polite" className="type-small text-muted">
              {!moments.length
                ? t("console.studio.zones.noMoments")
                : current
                  ? t("console.studio.zones.atMoment", {
                      step: current.frame,
                      reason: reason[current.reason],
                    })
                  : t("console.studio.zones.momentCount", { count: moments.length })}
            </p>
          </div>
        </>
      )}
    </Card>
  );
}
