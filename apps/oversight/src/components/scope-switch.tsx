import type { OversightSession } from "@academorix/oversight-api";
import { Segment } from "@heroui-pro/react/segment";

import { ALL, ScopePicker, useOffices } from "@/components/map-filters";
import { useI18n } from "@/lib/i18n";

/*
 * The office in view on a page header: up to four options (all, then each office in reach) are a segmented
 * control, more are the searchable picker (ui.md: a value from a long list is always a picker). One office in
 * reach: nothing to choose between, nothing drawn. At phone width every option stays visible in equal parts while
 * every label fits uncut; when one would be cut (more than three options, or a label over nine letters) the same
 * options are the picker there instead (UI standard L21): never a sideways scroll, never a cut label.
 */

const MOST_SEGMENTS = 4;
const PHONE_FIT = { options: 3, letters: 9 } as const;

export function ScopeSwitch({
  session,
  value,
  onChange,
}: {
  session: OversightSession;
  value: string;
  onChange: (scope: string) => void;
}) {
  const { t, text } = useI18n();
  const offices = useOffices(session);
  if (offices.length < 2) return null;
  if (offices.length + 1 > MOST_SEGMENTS)
    return <ScopePicker session={session} value={value} onChange={onChange} />;
  const labels = [t("oversight.scope.all"), ...offices.map((o) => text(o.name))];
  const fitsPhone =
    labels.length <= PHONE_FIT.options && labels.every((l) => [...l].length <= PHONE_FIT.letters);
  return (
    <>
      <div className={fitsPhone ? undefined : "hidden sm:block"}>
        <Segment
          aria-label={t("oversight.scope.label")}
          selectedKey={value}
          size="sm"
          onSelectionChange={(key) => onChange(String(key))}
        >
          <Segment.Item id={ALL}>{t("oversight.scope.all")}</Segment.Item>
          {offices.map((o) => (
            <Segment.Item key={o.id} id={o.id}>
              {text(o.name)}
            </Segment.Item>
          ))}
        </Segment>
      </div>
      {fitsPhone ? null : (
        <div className="sm:hidden">
          <ScopePicker session={session} value={value} onChange={onChange} />
        </div>
      )}
    </>
  );
}
