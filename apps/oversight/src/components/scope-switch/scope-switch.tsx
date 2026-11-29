import type { OversightSession } from "@academorix/oversight-api";
import { Segment } from "@heroui-pro/react/segment";

import { ALL, ScopePicker, useOffices } from "@/components/map-filters/map-filters";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The office in view on a page header: up to four options (all, then each office in reach) are a segmented
 * control, more are the searchable picker (ui.md: a value from a long list is always a picker). One office in
 * reach: nothing to choose between, nothing drawn.
 */

const MOST_SEGMENTS = 4;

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
  return (
    <div className="max-w-full overflow-x-auto">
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
  );
}
