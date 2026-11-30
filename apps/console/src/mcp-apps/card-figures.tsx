import type { McpCardFigure } from "@academorix/domain/ai-mcp-cards";
import { Kpi, KpiGroup } from "@stackra/ui/react";
import type { ReactElement } from "react";

import { changeText, figureText, labelText, type CardI18n } from "./card-words";

/* The figures of a card (ACA-2727): Stackra `KpiGroup` + `Kpi`, the change in points as the badge. */
export function CardFigures({
  i18n,
  label,
  figures,
}: {
  i18n: CardI18n;
  label: string;
  figures: readonly McpCardFigure[];
}): ReactElement | null {
  if (!figures.length) return null;
  return (
    <KpiGroup label={label}>
      {figures.map((f) => (
        <Kpi
          key={f.label}
          label={labelText(i18n, f.label)}
          value={figureText(i18n, f)}
          badge={changeText(i18n, f) ?? undefined}
        />
      ))}
    </KpiGroup>
  );
}
