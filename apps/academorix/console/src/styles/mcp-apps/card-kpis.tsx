import { Text } from "@stackra/ui/react";
import type { ReactElement } from "react";

import { CardFigures } from "./card-figures";
import { CardHeader, type CardBodyProps } from "./card-shell";
import { formatCell } from "./card-words";

/* The KPIs card (ACA-2727): the tool's figures and the day they are as of. */
export function KpisBody({ i18n, card }: CardBodyProps<"kpis">): ReactElement {
  const title = i18n.t(`ai.mcpCard.title.${card.title}`);
  return (
    <>
      <CardHeader i18n={i18n} title={title} />
      <CardFigures i18n={i18n} label={title} figures={card.figures} />
      {card.asOf ? (
        <Text type="caption" tone="muted">
          {i18n.t("ai.mcpCard.asOf", { date: formatCell(i18n, card.asOf, "date") })}
        </Text>
      ) : null}
    </>
  );
}
