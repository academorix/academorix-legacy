import { useTenant } from "@academorix/tenancy";

import { Crest } from "@/components/dashboard/settings/branding-editor/preview-frame";

import { useStagedTheme } from "./samples";

/*
 * The academy's crest in the editor's top bar (canvas EditorMain: the crest beside "Website" and
 * the academy's name). Drawn from the brand as staged in the editor, so a new logo shows here
 * before Publish; the academy's initials on its brand colour while there is no logo. Decorative:
 * the name beside it says whose website this is.
 */
export function EditorCrest({ size }: { size: number }) {
  const { tenant } = useTenant();
  const { output, mode } = useStagedTheme();
  if (!output) return null;
  return (
    <span aria-hidden className="flex shrink-0">
      <Crest academyName={tenant?.name ?? ""} mode={mode} output={output} size={size} />
    </span>
  );
}
