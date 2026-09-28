import { SpeedMeter } from "@/components/viz/speed-meter";

/** Filled places vs team capacity, as a speed bar; the count is written beside it by callers. */
export function CapacityBar({ count, capacity }: { count: number; capacity: number }) {
  return (
    <SpeedMeter
      value={capacity > 0 ? Math.min(1, count / capacity) : 0}
      height={6}
      accessibilityLabel={`${count} of ${capacity} places filled`}
    />
  );
}
