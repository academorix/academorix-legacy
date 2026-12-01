import { Alert, Chip, Heading, Text } from "@stackra/ui/react";
import type { ReactElement } from "react";

import type { CardBodyProps } from "./card-shell";

/*
 * The approval preview (ACA-2727): what the write will do, in the server's own words, the "Waiting
 * for approval" chip and the notice that the person approves it in Academorix. No Approve, Deny or
 * any other control: nothing in an outside assistant approves a write (ACA-2723). Once it ran, one
 * success line.
 */
export function ApprovalBody({ i18n, card }: CardBodyProps<"approval">): ReactElement {
  if (card.state === "done")
    return <Alert tone="success" title={i18n.t("ai.mcpCard.approval.done")} />;
  const title = card.title ?? i18n.t("ai.mcpCard.approval.heading");
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Heading level={1} type="h3" className="min-w-0 flex-1">
          <span dir="auto">{title}</span>
        </Heading>
        <Chip size="sm" tone="warning">
          {i18n.t("ai.mcpCard.approval.waiting")}
        </Chip>
      </div>
      {card.lines.length ? (
        <ul className="m-0 grid list-none gap-1 p-0">
          {card.lines.map((line, i) => (
            <li key={`${i}-${line}`}>
              <Text elementType="span">
                <span dir="auto">{line}</span>
              </Text>
            </li>
          ))}
        </ul>
      ) : null}
      <Alert tone="accent" title={i18n.t("ai.mcpCard.approval.notice")} />
      <Text type="caption" tone="muted">
        {i18n.t("ai.mcpCard.source")}
      </Text>
    </>
  );
}
