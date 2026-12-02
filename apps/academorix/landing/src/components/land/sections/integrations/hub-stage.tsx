"use client";

/**
 * The integrations hub's drawing as a motion island (ACA-2609; board AppsStoreHub; apps/academorix/docs/src/internal/standards/
 * ui.md "The integrations hub", Motion): the drawing itself is server markup passed as `children`;
 * this part only decides when it moves.
 *
 * The tiles' drift and the lime dots' run are the page's CSS (`styles/land/integrations.css`,
 * transform only), and they run only while the stage carries `data-run`: in view, the tab visible, no
 * pointer or keyboard focus on the drawing (the landing's one in-view rule, `useDemoInView`), and not
 * paused by the visitor. A pause holds every tile and dot where it is. Under reduced motion nothing
 * runs (the hook never reports running) and the button is not drawn: the settled drawing is the board.
 *
 * The button's name says what pressing does ("Pause animation", "Play animation"), so it is a plain
 * button, never a pressed toggle (WEB-T26), and it never holds the motion itself (`data-demo-free`).
 */
import { Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";

import { useDemoInView } from "../../kit/in-view";

export function HubStage({
  labels,
  children,
}: {
  labels: { pause: string; play: string };
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const demo = useDemoInView(ref);
  const run = demo.running && !paused;
  return (
    <div className="ih-stage">
      <div ref={ref} aria-hidden="true" className="ih-map" data-run={run ? "" : undefined}>
        {children}
      </div>
      {demo.reduced ? null : (
        <Button
          // the drawing's own control: pressing or focusing it never holds the motion (kit/in-view.ts)
          data-demo-free=""
          className="ih-pause"
          size="sm"
          variant="ghost"
          onPress={() => setPaused((p) => !p)}
        >
          {paused ? (
            <Play aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          ) : (
            <Pause aria-hidden="true" className="size-4" />
          )}
          {paused ? labels.play : labels.pause}
        </Button>
      )}
    </div>
  );
}
