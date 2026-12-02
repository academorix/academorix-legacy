import { useSyncExternalStore } from "react";

/*
 * The person's reduced-motion setting for the AI look (AiStatus, AiThinking). `ai.css` already
 * stills the bars and the edge under `prefers-reduced-motion`; this lets a component also stop
 * asking for motion (`aiStateMotion` / `aiThinkingMotion` in `@academorix/brand/ai-states`).
 */
const QUERY = "(prefers-reduced-motion: reduce)";

const subscribe = (onChange: () => void) => {
  const m = typeof window !== "undefined" ? window.matchMedia?.(QUERY) : undefined;
  m?.addEventListener("change", onChange);
  return () => m?.removeEventListener("change", onChange);
};

const read = () => typeof window !== "undefined" && !!window.matchMedia?.(QUERY).matches;

export function useAiReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
