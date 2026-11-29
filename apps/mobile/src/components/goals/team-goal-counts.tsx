import { Card } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";

export interface TeamGoalCount {
  key: string;
  label: string;
  value: number;
}

/**
 * The four counts on the team Goals screen (proposed, active, behind, due soon) as figures that
 * count up once. Each is one element for assistive tech, "label: value", so the figure is never
 * read as a stray number.
 */
export function TeamGoalCounts({ counts }: { counts: readonly TeamGoalCount[] }) {
  return (
    <Card className="flex-row justify-between gap-2">
      {counts.map((c) => (
        <StatTile
          key={c.key}
          value={c.value}
          count
          framed={false}
          a11yJoin="colon"
          className="items-center gap-0.5"
          valueClassName="text-3xl"
          labelLines={1}
          label={c.label}
        />
      ))}
    </Card>
  );
}
