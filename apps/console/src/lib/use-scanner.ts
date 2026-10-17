import { useEffect } from "react";

import { createScanBuffer } from "./scanner";

/** Calls `onScan` with each code a HID scanner types; slow human typing is ignored. */
export function useScanner(onScan: (code: string) => void) {
  useEffect(() => {
    const buffer = createScanBuffer();
    const onKey = (e: KeyboardEvent) => {
      const code = buffer.push(e.key, e.timeStamp);
      if (code) {
        e.preventDefault();
        onScan(code);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onScan]);
}
