import type { OversightSession } from "@academorix/oversight-api";
import { Segment } from "@heroui-pro/react/segment";

import { ALL, ScopePicker, useOffices } from "@/components/map-filters/map-filters";
import { useI18n } from "@/components/i18n/i18n";
import { scopeSwitchShape } from "@/functions/scope-switch";

/*
 * The office in view on a page header: up to four options (all, then each office in reach) are a segmented
 * control, more are the searchable picker (ui.md: a value from a long list is always a picker). One office in
 * reach: nothing to choose between, nothing drawn. At phone width the segmented control spans the width with every
 * option in equal parts while every label fits uncut; when one would be cut (more than three options, or a label over
 * nine letters) the same options are the picker there instead (UI standard L21): never a sideways scroll, never a
 * cut label. The rule is `lib/scope-switch.ts`.
 */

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
  const shape = scopeSwitchShape([t("oversight.scope.all"), ...offices.map((o) => text(o.name))]);
  if (shape === "none") return null;
  if (shape === "picker")
    return <ScopePicker session={session} value={value} onChange={onChange} />;
  const phone = shape === "segment";
  // On a phone the control spans the width and each option takes an equal part; wider, it sizes to its labels.
  const item = phone ? "flex-1 sm:flex-none" : undefined;
  return (
    <>
      <div className={phone ? "w-full sm:w-auto" : "hidden sm:block"}>
        <Segment
          aria-label={t("oversight.scope.label")}
          className={phone ? "w-full sm:w-auto" : undefined}
          selectedKey={value}
          size="sm"
          onSelectionChange={(key) => onChange(String(key))}
        >
          <Segment.Item className={item} id={ALL}>
            {t("oversight.scope.all")}
          </Segment.Item>
          {offices.map((o) => (
            <Segment.Item key={o.id} className={item} id={o.id}>
              {text(o.name)}
            </Segment.Item>
          ))}
        </Segment>
      </div>
      {phone ? null : (
        <div className="sm:hidden">
          <ScopePicker session={session} value={value} onChange={onChange} />
        </div>
      )}
    </>
  );
}
