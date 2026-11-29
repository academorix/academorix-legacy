import { useT } from "@/components/i18n/i18n";
import type { PlayerCardView } from "@academorix/domain";
import { RadarChart } from "@heroui-pro/react/radar-chart";

/**
 * The card's rated attributes as a HeroUI Pro radar chart (1–99 scale), with the previous
 * assessment as a second series when there is one. Only rating layouts have a shape to draw;
 * times, belts and levels return null (their card already reads as a list). The table below
 * the chart repeats every value, so the chart is never the only carrier of the numbers.
 */
export function AttributeRadar({ card, height = 260 }: { card: PlayerCardView; height?: number }) {
  const t = useT();
  const stats =
    card.layout === "rating" || card.layout === "ladder"
      ? card.stats
      : card.layout === "statLine"
        ? card.skills
        : card.layout === "belt"
          ? card.techniques
          : null;
  if (!stats || stats.length < 3) return null;

  const hasPrevious = stats.some((s) => s.delta !== null);
  const data = stats.map((s) => ({
    attribute: s.abbr,
    label: s.label,
    now: s.value ?? 0,
    ...(hasPrevious
      ? { before: s.value !== null && s.delta !== null ? s.value - s.delta : 0 }
      : {}),
  }));

  return (
    <div className="flex flex-col gap-2">
      <RadarChart
        aria-label={t("console.playerCard.attributesOf", { sport: card.sportName })}
        data={data}
        height={height}
      >
        <RadarChart.Grid />
        <RadarChart.AngleAxis dataKey="attribute" />
        <RadarChart.RadiusAxis angle={90} axisLine={false} domain={[0, 99]} tick={false} />
        {hasPrevious ? (
          <RadarChart.Radar
            dataKey="before"
            fill="var(--muted)"
            fillOpacity={0.12}
            name={t("console.playerCard.seriesPrevious")}
            stroke="var(--muted)"
            strokeDasharray="4 4"
          />
        ) : null}
        <RadarChart.Radar
          dataKey="now"
          fill="var(--foreground)"
          fillOpacity={0.18}
          name={t("console.playerCard.seriesNow")}
          stroke="var(--foreground)"
          strokeWidth={2}
        />
        <RadarChart.Tooltip content={<RadarChart.TooltipContent />} />
      </RadarChart>
      <table className="w-full type-small">
        <caption className="sr-only">
          {t("console.playerCard.attributesOf", { sport: card.sportName })}
        </caption>
        <tbody>
          {stats.map((s) => (
            <tr key={s.key} className="border-t border-separator first:border-t-0">
              <th className="py-1 text-start font-normal text-muted" scope="row">
                {s.label}
              </th>
              <td className="py-1 text-end font-semibold tabular-nums">
                {s.display}
                {s.delta ? (
                  <span className="ms-2 type-caption text-muted">
                    {s.delta > 0 ? `+${s.delta}` : s.delta}
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
