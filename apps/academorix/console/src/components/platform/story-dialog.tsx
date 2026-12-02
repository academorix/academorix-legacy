import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button, Modal } from "@heroui/react";
import { slideWords } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { lazy, Suspense, useRef, useState } from "react";

import { NAV } from "@/components/dashboard/nav";
import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useI18n } from "@/components/i18n/i18n";
import { GuideProgress } from "@/components/walkthroughs/guide-player";
import { arrowStep } from "@/components/walkthroughs/guide-player-model";
import type { ConsoleStory } from "@/components/walkthroughs/model";

/** How a story dialog ended; the host records it and runs the follow-up. */
export type StoryEnd =
  | { method: "skip" | "close" | "escape"; slideIndex: number }
  | { method: "done" | "learn"; slideIndex: number }
  | { method: "cta"; slideIndex: number; ctaId: string };

export type StoryAdvance = "key" | "button";

/** The section's pictogram shows while the illustration chunk loads, or if it fails to. */
const pictogramFor = (illustration: string) => NAV.find((e) => e.id === illustration)?.pictogram;

/** The UI-snippet illustration is its own chunk; a failed load renders the slide without it (design: error handling). */
const StoryIllustration = lazy(() =>
  import("./story-illustration").catch(() => ({ default: () => null })),
);

/*
 * The Story Dialog (spec 053): a HeroUI Modal carousel, manual advance (decision O3 — a modal
 * always holds focus, so APG's pause-on-focus would stop any rotation anyway). Left / Right
 * mirror in RTL. Every way out (Skip, ×, Escape, Done, a call to action, Learn more) is
 * reported once through `onEnd`; the host decides what to remember.
 */
export function StoryDialog({
  story,
  ctaAvailable,
  onSlide,
  onEnd,
}: {
  story: ConsoleStory;
  /** Whether this call to action can run for this viewer (route openable, action permitted). */
  ctaAvailable: (cta: NonNullable<ConsoleStory["slides"][number]["cta"]>) => boolean;
  onSlide: (index: number, advance: StoryAdvance) => void;
  onEnd: (end: StoryEnd) => void;
}) {
  const { t, dir } = useI18n();
  const [index, setIndex] = useState(0);
  const [moved, setMoved] = useState(false);
  const ended = useRef(false);
  const method = useRef<"close" | "escape">("close");
  const total = story.slides.length;
  const slide = story.slides[index]!;
  const last = index === total - 1;
  const cta = slide.cta && ctaAvailable(slide.cta) ? slide.cta : undefined;
  // A platform tour's slide carries its own words and picture; a code story's come from the catalogues.
  const words = slideWords(slide, (k) => t(k as AcademorixMessageKey));

  const end = (e: StoryEnd) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(e);
  };
  const go = (next: number, advance: StoryAdvance) => {
    if (next < 0 || next >= total) return;
    setMoved(true);
    setIndex(next);
    onSlide(next, advance);
  };

  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(open) => {
        if (!open) end({ method: method.current, slideIndex: index });
      }}
    >
      <Modal.Container size="lg">
        <Modal.Dialog aria-label={t("tours.dialog.label")} data-testid="story-dialog">
          {/* Capture: Escape is consumed by the overlay before it would bubble. */}
          <div
            className="flex min-h-0 flex-col"
            onKeyDownCapture={(e) => {
              if (e.key === "Escape") method.current = "escape";
              // The guide player's rule: arrows follow reading order (mirrored in RTL).
              const step = arrowStep(e.key, dir === "rtl" ? "rtl" : "ltr");
              if (step) go(index + step, "key");
            }}
          >
            <Modal.Header className="gap-3">
              <div className="flex w-full items-center gap-3">
                {/* The guide player's dots (one look for stories, tours, coach marks, AI guides). */}
                <div className="min-w-0 flex-1">
                  <GuideProgress
                    index={index}
                    label={t("tours.progress", { n: index + 1, total })}
                    total={total}
                  />
                </div>
              </div>
            </Modal.Header>
            <Modal.Body>
              <div
                aria-label={t("tours.slide.label", { n: index + 1, total })}
                aria-roledescription={t("tours.slide.role")}
                className="flex flex-col gap-5"
                role="group"
              >
                <div
                  aria-hidden
                  inert
                  className="grid aspect-video place-items-center rounded-surface bg-surface-secondary text-mark"
                  data-scene={slide.scene}
                  data-spotlight={slide.spotlight}
                >
                  {slide.picture ? (
                    // One picture per slide, from the platform tour (a brand illustration, no words).
                    <SpotIllustration
                      className="h-full max-h-56 w-auto"
                      name={slide.picture as SpotName}
                    />
                  ) : (
                    <Suspense
                      fallback={
                        pictogramFor(slide.illustration) ? (
                          <Pictogram name={pictogramFor(slide.illustration)!} size={96} />
                        ) : null
                      }
                    >
                      <StoryIllustration surface={slide.illustration} />
                    </Suspense>
                  )}
                </div>
                <div className="space-y-2">
                  <h2 className="type-title type-h3">{words.title}</h2>
                  <p className="text-muted">{words.body}</p>
                </div>
              </div>
              {/* The title only, and only after the person moved it. */}
              <p aria-atomic aria-live={moved ? "polite" : "off"} className="sr-only">
                {moved ? words.title : ""}
              </p>
            </Modal.Body>
            <Modal.Footer className="flex-wrap justify-between gap-2">
              <Button
                isDisabled={index === 0}
                size="sm"
                variant="secondary"
                onPress={() => go(index - 1, "button")}
              >
                <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("tours.previous")}
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {last ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => end({ method: "learn", slideIndex: index })}
                    >
                      {t("tours.learnMore")}
                    </Button>
                    {cta ? (
                      <Button
                        data-testid="story-cta"
                        size="sm"
                        variant="primary"
                        onPress={() => end({ method: "cta", slideIndex: index, ctaId: cta.id })}
                      >
                        {cta.text ?? t(cta.label)}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant={cta ? "secondary" : "primary"}
                      onPress={() => end({ method: "done", slideIndex: index })}
                    >
                      {t("tours.done")}
                    </Button>
                  </>
                ) : (
                  <>
                    {/* One set of controls (R1-10): Back, Skip and Next all live in the foot. */}
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => end({ method: "skip", slideIndex: index })}
                    >
                      {t("tours.skip")}
                    </Button>
                    <Button size="sm" variant="primary" onPress={() => go(index + 1, "button")}>
                      {t("tours.next")}
                      <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
                    </Button>
                  </>
                )}
              </div>
            </Modal.Footer>
          </div>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
