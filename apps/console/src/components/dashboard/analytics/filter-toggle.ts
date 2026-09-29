import { ALL } from "../filters";

/*
 * List-page KPI strips: a tile applies the list filter it counts, and a second press clears
 * it. `toggle(value)` spreads straight onto a MetricKpi (`{...toggle("late")}`).
 */
export function filterToggle(current: string, set: (next: string) => void, all: string = ALL) {
  return (value: string) => ({
    onPress: () => set(current === value ? all : value),
    isActive: current === value,
  });
}
