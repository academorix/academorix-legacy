import { Copy } from "@gravity-ui/icons";

import { IconButton } from "@/components/kit-console/icon-button";
import { notify } from "@/lib/notify";

/*
 * A code sample set in its own panel, with a button that copies it (ui.md: codes and samples are
 * Geist Mono inside `dir="ltr"`, never mirrored). The words of the button and of the toast come
 * from the caller, so the screen names what was copied. A blocked clipboard copies nothing and
 * claims nothing.
 */
export function CodePanel({
  code,
  label,
  copyLabel,
  copiedLabel,
}: {
  code: string;
  /** The sample's accessible name. */
  label: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  return (
    <div className="relative rounded-control bg-surface-secondary" dir="ltr">
      <div className="absolute end-1 top-1">
        <IconButton
          label={copyLabel}
          onPress={() => {
            try {
              void navigator.clipboard.writeText(code).then(
                () => notify.success(copiedLabel),
                () => undefined,
              );
            } catch {
              /* the clipboard is blocked: nothing was copied and nothing is claimed */
            }
          }}
        >
          <Copy aria-hidden className="size-4" />
        </IconButton>
      </div>
      <pre
        aria-label={label}
        className="p-3 pe-12 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
      >
        {code}
      </pre>
    </div>
  );
}
