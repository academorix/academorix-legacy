import type { McpCardColumn } from "@academorix/domain/ai-mcp-cards";
import { Table, Text } from "@stackra/ui/react";
import type { ReactElement } from "react";

import { CardFigures } from "./card-figures";
import { CardHeader, type CardBodyProps } from "./card-shell";
import { formatCell, labelText } from "./card-words";

/*
 * The table card (ACA-2727): the summary figures, then the rows the tool listed (Stackra `Table`,
 * compact, the first column names the row), then how many more the tool listed and how many it held
 * back for a child without AI consent (counted, never named).
 */
const alignOf = (c: McpCardColumn): "start" | "end" =>
  c.format === "number" || c.format === "percent" ? "end" : "start";

export function TableBody({ i18n, card }: CardBodyProps<"table">): ReactElement {
  const title = i18n.t(`ai.mcpCard.title.${card.title}`);
  const items = card.rows.map((r, i) => ({ id: String(i), cells: r.cells }));
  return (
    <>
      <CardHeader i18n={i18n} title={title} />
      <CardFigures i18n={i18n} label={title} figures={card.summary} />
      <Table
        label={title}
        density="compact"
        columns={card.columns.map((c, i) => ({
          id: c.key,
          label: labelText(i18n, c.label),
          align: alignOf(c),
          isRowHeader: i === 0,
        }))}
        items={items}
        renderCell={(item, column) => {
          const c = card.columns.find((x) => x.key === column.id);
          return c ? (
            <span dir="auto">{formatCell(i18n, item.cells[column.id] ?? null, c.format)}</span>
          ) : null;
        }}
        emptyState={<Text tone="muted">{i18n.t("ai.mcpCard.empty")}</Text>}
      />
      {card.more ? (
        <Text type="caption" tone="muted">
          {i18n.t("ai.mcpCard.more", { count: card.more })}
        </Text>
      ) : null}
      {card.withheld ? (
        <Text type="caption" tone="muted">
          {i18n.t("ai.mcpCard.withheld", { count: card.withheld })}
        </Text>
      ) : null}
    </>
  );
}
