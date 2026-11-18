import { useCallback, useEffect, useRef, useState } from "react";

type ClipboardLike = Pick<Clipboard, "writeText">;

/** Copies text to the clipboard; false when the browser refuses or has no clipboard (an insecure page). */
export async function copyText(
  text: string,
  clipboard: ClipboardLike | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator.clipboard,
): Promise<boolean> {
  if (!clipboard) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * `copy(text)` and a `copied` flag that shows for `resetMs` (default 2000) after a copy that worked,
 * for the "Copied" flash. The timer is cleared when the component goes away.
 */
export function useCopy(resetMs = 2000) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await copyText(text);
      if (ok) {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), resetMs);
      }
      return ok;
    },
    [resetMs],
  );
  return { copied, copy };
}
