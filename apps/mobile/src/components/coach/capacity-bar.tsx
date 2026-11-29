import { ProgressBar } from "heroui-native-pro";

import { useT } from "@/src/components/i18n/i18n";

/** Filled places vs team capacity (HeroUI Pro `ProgressBar`); the count is written beside it by callers. */
export function CapacityBar({ count, capacity }: { count: number; capacity: number }) {
  const t = useT();
  const pct = capacity > 0 ? Math.min(100, Math.round((count / capacity) * 100)) : 0;
  return (
    <ProgressBar
      value={pct}
      size="sm"
      accessibilityLabel={t("mobile.viz.capacity", { count, capacity })}
    >
      <ProgressBar.Track>
        <ProgressBar.Fill className={pct >= 100 ? "bg-warning" : "bg-mark"} />
      </ProgressBar.Track>
    </ProgressBar>
  );
}
