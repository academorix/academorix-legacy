import {
  createElement,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

import { loopPeriod, pickScene, scenePlaying, type SceneKey } from "./story-scene-model";

/*
 * StoryScene (console tour, lead ruling 19 Nov; ui.md "Shared parts"): the host of a slide's live
 * mini-scene. The app registers scene components (real console components in demo mode) by key; the host
 * picks `registry[scene]`, or draws `picture` when the key is empty or unknown (never an error). The scene
 * is a decoration of the slide's words: the frame is `aria-hidden` and `inert`, so nothing in it can take
 * focus or be read twice. The scene gets `playing` and a `cycle` number that goes up on every loop, so it
 * can replay from its first frame; it plays only while on screen, with the page visible, and under reduced
 * motion it is never playing (it shows its final still frame, `cycle` stays 0). The host mirrors in
 * Arabic by inheriting `dir`. The words always come from the slide, never from a scene.
 */
export interface SceneProps {
  playing: boolean;
  cycle: number;
}

export function StoryScene({
  scene,
  registry,
  picture,
  loopMs = 9000,
  className,
}: {
  scene: SceneKey;
  registry: Readonly<Record<string, ComponentType<SceneProps>>>;
  /** Drawn when there is no scene for the key: the slide's brand illustration. */
  picture?: ReactNode;
  /** One play of the scene takes about this long, then it replays (min 3 s; none under reduced motion). */
  loopMs?: number | null;
  className?: string;
}) {
  const Scene = pickScene(registry, scene);
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    const visible = () => setPageVisible(document.visibilityState !== "hidden");
    visible();
    document.addEventListener("visibilitychange", visible);
    const el = ref.current;
    const observer =
      el && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)))
        : null;
    if (el && observer) observer.observe(el);
    return () => {
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", visible);
      observer?.disconnect();
    };
  }, []);

  const playing = scenePlaying({ inView, pageVisible, reducedMotion: reduced });
  const period = loopPeriod(loopMs, reduced);
  useEffect(() => {
    if (!playing || period === null) return;
    const id = window.setInterval(() => setCycle((c) => c + 1), period);
    return () => window.clearInterval(id);
  }, [playing, period]);

  return (
    <div
      aria-hidden
      className={["story-scene", className].filter(Boolean).join(" ")}
      data-playing={playing ? "true" : "false"}
      data-scene={Scene ? (scene ?? undefined) : undefined}
      inert
      ref={ref}
    >
      {Scene ? createElement(Scene, { cycle: reduced ? 0 : cycle, playing }) : picture}
    </div>
  );
}
