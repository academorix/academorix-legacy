import type { ReactElement } from "react";

import { BarChart } from "./card-bar-chart";
import { CardFigures } from "./card-figures";
import { Text } from "./card-parts";
import { CardHeader, type CardBodyProps } from "./card-shell";
import { labelText } from "./card-words";

/*
 * The chart card (ACA-2727): the summary figures, then one bar per row the tool returned (the
 * card's `BarChart`, which carries its own data table for assistive technology).
 */
const PERCENT: Intl.NumberFormatOptions = {
  style: "unit",
  unit: "percent",
  maximumFractionDigits: 0,
};

export function ChartBody({ i18n, card }: CardBodyProps<"chart">): ReactElement {
  const title = i18n.t(`ai.mcpCard.title.${card.title}`);
  return (
    <>
      <CardHeader i18n={i18n} title={title} />
      <CardFigures i18n={i18n} label={title} figures={card.summary} />
      {card.points.length ? (
        <BarChart
          label={title}
          data={card.points}
          seriesLabel={labelText(i18n, card.series)}
          height={200}
          isRtl={i18n.dir === "rtl"}
          formatValue={(v) =>
            i18n.format.number(v, card.format === "percent" ? PERCENT : undefined)
          }
        />
      ) : (
        <Text tone="muted">{i18n.t("ai.mcpCard.empty")}</Text>
      )}
    </>
  );
}
