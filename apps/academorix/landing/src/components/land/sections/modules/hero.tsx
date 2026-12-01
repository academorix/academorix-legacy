import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { ModuleHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { Land, MotionRuntime, motion, PRESS } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { BoardScene, Label, MarkTitle, Scene } from "./parts";

/**
 * `moduleHero` — a capability page's own hero. `center`: the words centred over the scene, which
 * is cut by the bottom of the hero (the product bar sits in the top padding). `split`: the words on
 * the reading-start side, the scene beside them. The phone gets its own composition of the scene.
 *
 * Motion (PAGE-TYPES 8 and 13): the headline lands along the slant, its marked word sweeps once the
 * line is in, the buttons rise 60 ms apart and the scene wipes in behind the speed bars, then plays
 * its one live moment (`src/styles/land/modules.css`).
 */
export function ModuleHero({ section }: SectionProps<ModuleHeroSection>) {
  const id = section.anchor ?? section._key;
  const split = section.layout === "split";
  // the hero's own ground where the scene starts: the wipe's tail
  const ground = split ? "var(--mod-hero-ground)" : "var(--mod-hero-ground-end)";
  const bleed = !split && section.bleed === true;
  // the board draws the console's kanban itself, in its window; the phone keeps its composition
  const desktop = section.board ? (
    <BoardScene
      bg={ground}
      board={section.board}
      className={cn(section.phoneShot && "max-md:hidden")}
      delay={160}
      uid={`${id}-board`}
      variant="scene"
    />
  ) : (
    <Scene
      bg={ground}
      className={cn(section.phoneShot && "max-md:hidden")}
      delay={160}
      priority
      shot={section.shot}
      sizes={bleed ? "(max-width: 1439px) 100vw, 1440px" : "(max-width: 1279px) 94vw, 1200px"}
    />
  );
  const phone = section.phoneShot ? (
    <Scene
      bg={ground}
      className="md:hidden"
      delay={160}
      priority
      shot={section.phoneShot}
      sizes="94vw"
    />
  ) : null;
  const scene = (
    <div
      className={cn("mod-hero-scene", split && "is-split")}
      style={
        !split && !bleed && section.sceneHeight && !section.board
          ? ({ "--mod-scene-ratio": `1200 / ${section.sceneHeight}` } as CSSProperties)
          : undefined
      }
    >
      {desktop}
      {phone}
    </div>
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("mod-hero", split ? "is-split" : "is-center")}
      id={id}
    >
      <MotionRuntime />
      <div className={cn("ld-wrap", split && "mod-hero-grid")}>
        <div className="mod-hero-t" data-motion="mark">
          {split ? (
            section.eyebrow ? (
              <Label note={section.eyebrowNote}>{section.eyebrow}</Label>
            ) : null
          ) : section.eyebrow ? (
            <Eyebrow>{section.eyebrow}</Eyebrow>
          ) : null}
          <h1 className="mod-h1" id={`${id}-heading`}>
            <Land>
              <MarkTitle mark={section.titleMark} look={section.markStyle} title={section.title} />
            </Land>
          </h1>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <div
              className={cn("ld-actions", !split && "justify-center")}
              {...motion("stagger")}
              style={{ "--mo-delay": "200ms" } as CSSProperties}
            >
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  className={PRESS}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary"
                      ? "ghost"
                      : (c.variant ?? (i ? "secondary" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </div>
          ) : null}
          {section.note ? <p className="ld-fine">{section.note}</p> : null}
        </div>
        {split ? scene : null}
      </div>
      {split ? null : bleed ? (
        <>
          {/* runs to the window's edges, 1 to 1 up to 1440 px; the phone composition stays in the column */}
          <div className="mod-hero-scene is-bleed max-md:hidden">{desktop}</div>
          {phone ? (
            <div className="ld-wrap md:hidden">
              <div className="mod-hero-scene">{phone}</div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="ld-wrap">{scene}</div>
      )}
    </section>
  );
}
