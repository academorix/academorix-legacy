import { Button } from "@heroui/react";

import { IDLE_CHOICES, type IdleMinutes } from "@/lib/kiosk-lock";
import { useT } from "@/lib/i18n";

/** How long the station may sit untouched before it locks. */
export function IdlePicker({
  value,
  onChange,
}: {
  value: IdleMinutes;
  onChange: (next: IdleMinutes) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p className="type-label text-muted" id="kiosk-idle-label">
        {t("console.kiosk.idle.label")}
      </p>
      <div aria-labelledby="kiosk-idle-label" className="flex flex-wrap gap-2" role="group">
        {IDLE_CHOICES.map((m) => (
          <Button
            key={m}
            aria-pressed={value === m}
            size="sm"
            variant={value === m ? "secondary" : "ghost"}
            onPress={() => onChange(m)}
          >
            {t("console.kiosk.idle.minutes", { count: m })}
          </Button>
        ))}
      </div>
    </div>
  );
}
