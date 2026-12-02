import { useT } from "@/components/i18n/i18n";
import { ArrowRotateLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { CARD_BOX_H, CARD_BOX_W } from "./card-size";

/*
 * CardFlip: the player card is a real flip card (apps/academorix/docs/src/internal/standards/ui.md 5f): a 3D turn about the
 * vertical axis, a crossfade under reduced motion. The front keeps its holo tilt; the back is the
 * same frame. One button turns it (named for what it does, 44 px on touch, Enter / Space, focus
 * ring); the face that is turned away is inert, so a screen reader and the Tab key meet one face.
 *
 * Right to left: the turn runs the other way (`--flip-dir`), nothing uses left / right.
 */
export function CardFlip({ front, back }: { front: ReactNode; back: ReactNode }) {
  const t = useT();
  const [flipped, setFlipped] = useState(false);
  return (
    <div className="flex flex-col items-center gap-3">
      <div
        className="group [--flip-dir:1] rtl:[--flip-dir:-1]"
        data-flipped={flipped}
        style={{ perspective: "1400px", width: CARD_BOX_W, height: CARD_BOX_H }}
      >
        <div className="grid size-full transition-transform duration-[var(--motion-sweep,420ms)] ease-[var(--ease-sweep,ease-in-out)] [transform-style:preserve-3d] group-data-[flipped=true]:[transform:rotateY(calc(var(--flip-dir)*180deg))] motion-reduce:transition-none motion-reduce:group-data-[flipped=true]:[transform:none]!">
          <div
            className="[backface-visibility:hidden] [grid-area:1/1] motion-reduce:transition-opacity motion-reduce:duration-[var(--motion-snap,200ms)] motion-reduce:group-data-[flipped=true]:opacity-0"
            inert={flipped || undefined}
          >
            {front}
          </div>
          <div
            className="[backface-visibility:hidden] [grid-area:1/1] [transform:rotateY(180deg)] motion-reduce:opacity-0 motion-reduce:transition-opacity motion-reduce:duration-[var(--motion-snap,200ms)] motion-reduce:[transform:none]! motion-reduce:group-data-[flipped=true]:opacity-100"
            inert={!flipped || undefined}
          >
            {back}
          </div>
        </div>
      </div>
      <Button
        className="min-h-11 sm:min-h-8"
        size="sm"
        variant="secondary"
        onPress={() => setFlipped((f) => !f)}
      >
        <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {flipped ? t("console.playerCard.flip.showFront") : t("console.playerCard.flip.showBack")}
      </Button>
    </div>
  );
}
