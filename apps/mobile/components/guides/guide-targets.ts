import type { ViewInstance } from "react-native";

/*
 * Mobile guide anchors (plan ai-full-scope §15): `<GuideTarget guideId="…">` gives a control the
 * same stable name the console uses (as `nativeID` and `testID`, so Maestro and the guide player
 * find it) and registers it here while it is mounted. The guide player and AI spotlight measure a
 * registered target on screen; the Sidekick only ever knows the names, from the build-time
 * manifest — never the screen's content.
 */

const targets = new Map<string, ViewInstance>();
const listeners = new Set<() => void>();

export function registerGuideTarget(guideId: string, view: ViewInstance | null): () => void {
  if (!view) return () => undefined;
  targets.set(guideId, view);
  listeners.forEach((l) => l());
  return () => {
    if (targets.get(guideId) === view) targets.delete(guideId);
    listeners.forEach((l) => l());
  };
}

export interface TargetBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The target's box in the window, or null when it isn't on screen. */
export function measureGuideTarget(guideId: string): Promise<TargetBox | null> {
  const view = targets.get(guideId);
  if (!view) return Promise.resolve(null);
  return new Promise((resolve) =>
    view.measureInWindow((x, y, width, height) =>
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null),
    ),
  );
}

export function onGuideTargetsChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const hasGuideTarget = (guideId: string) => targets.has(guideId);

const pressListeners = new Set<(guideId: string) => void>();

/** The person pressed inside a target (its own control handles the press as usual). */
export function notifyGuideTargetPressed(guideId: string): void {
  pressListeners.forEach((l) => l(guideId));
}

export function onGuideTargetPressed(l: (guideId: string) => void): () => void {
  pressListeners.add(l);
  return () => pressListeners.delete(l);
}
