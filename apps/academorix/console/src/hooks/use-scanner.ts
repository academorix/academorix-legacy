import { useEffect, useRef } from "react";

import { createScanBuffer, withoutScan } from "../functions/scanner.function";

/** The scanned code was typed into a field before it was known to be a scan: take it back out. */
function clearScanFrom(el: Element | null, code: string) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  const next = withoutScan(el.value, code);
  if (next === el.value) return;
  // React tracks the value through the native setter; a plain assignment would be ignored.
  const proto = el instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set?.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Calls `onScan` with each code a HID scanner types; slow human typing is ignored and key
 * combinations (shortcuts) never count. While `enabled` is false nothing is listened to.
 */
export function useScanner(onScan: (code: string) => void, enabled = true) {
  const latest = useRef(onScan);
  useEffect(() => {
    latest.current = onScan;
  });

  useEffect(() => {
    if (!enabled) return;
    const buffer = createScanBuffer();
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) {
        buffer.reset();
        return;
      }
      const code = buffer.push(e.key, e.timeStamp);
      if (!code) return;
      e.preventDefault();
      clearScanFrom(document.activeElement, code);
      latest.current(code);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled]);
}
