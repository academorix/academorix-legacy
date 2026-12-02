import type { McpCardFigure } from "@academorix/domain/ai-mcp-cards";
import type { ReactElement } from "react";

import { Figure, FigureBand } from "./card-parts";
import { changeText, figureText, labelText, type CardI18n } from "./card-words";

/* The figures of a card (ACA-2727): the card's `FigureBand` + `Figure`, the change in points as the badge. */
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
    <FigureBand label={label}>
      {figures.map((f) => (
        <Figure
          key={f.label}
          label={labelText(i18n, f.label)}
          value={figureText(i18n, f)}
          badge={changeText(i18n, f) ?? undefined}
        />
      ))}
    </FigureBand>
  );
}
