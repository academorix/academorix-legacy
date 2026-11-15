import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { ModuleHeroSection } from "@/lib/marketing/content";

import { Eyebrow } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import type { SectionProps } from "../types";
import { Label, MarkTitle, Pic } from "./parts";

/**
 * `moduleHero` — a capability page's own hero. `center`: the words centred over the scene, which
 * is cut by the bottom of the hero (the product bar sits in the top padding). `split`: the words on
 * the reading-start side, the scene beside them. The phone gets its own composition of the scene.
 */
export function ModuleHero({ section }: SectionProps<ModuleHeroSection>) {
  const id = section.anchor ?? section._key;
  const split = section.layout === "split";
  const scene = (
    <div
      className={cn("mod-hero-scene", split && "is-split")}
      style={
        !split && section.sceneHeight
          ? ({ "--mod-scene-ratio": `1200 / ${section.sceneHeight}` } as CSSProperties)
          : undefined
      }
    >
      <div className={cn(section.phoneShot && "max-md:hidden")}>
        <Pic priority shot={section.shot} sizes="(max-width: 1279px) 94vw, 1200px" />
      </div>
      {section.phoneShot ? (
        <div className="md:hidden">
          <Pic priority shot={section.phoneShot} sizes="94vw" />
        </div>
      ) : null}
    </div>
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("mod-hero", split ? "is-split" : "is-center")}
      id={id}
    >
      <div className={cn("ld-wrap", split && "mod-hero-grid")}>
        <div className="mod-hero-t">
          {split ? (
            section.eyebrow ? (
              <Label note={section.eyebrowNote}>{section.eyebrow}</Label>
            ) : null
          ) : section.eyebrow ? (
            <Eyebrow>{section.eyebrow}</Eyebrow>
          ) : null}
          <h1 className="mod-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} style={section.markStyle} title={section.title} />
          </h1>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <Actions className={split ? undefined : "justify-center"}>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary" ? "ghost" : (c.variant ?? (i ? "outline" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
          {section.note ? <p className="ld-fine">{section.note}</p> : null}
        </div>
        {split ? scene : null}
      </div>
      {split ? null : <div className="ld-wrap">{scene}</div>}
    </section>
  );
}
