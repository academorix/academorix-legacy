import type { McpCard, McpCardKind } from "@academorix/domain/ai-mcp-cards";
import { Surface } from "@heroui/react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { EMPTY_CONTEXT, startBridge, type BridgePort, type CardState } from "./bridge";
import { Heading, Text } from "./card-parts";
import { cardI18n, type CardCatalogues, type CardI18n } from "./card-words";

/*
 * The frame of one card inside an outside assistant (ACA-2727; apps/academorix/docs/src/internal/standards/ui.md "Cards inside
 * outside assistants"): talks to the host (bridge.ts), follows its theme, language and direction,
 * reports its size, and draws the card's body only for a result whose card model is this card's
 * kind. Each bundle passes its own body, so a bundle carries only the parts it draws.
 */

export interface CardBodyProps<K extends McpCardKind> {
  i18n: CardI18n;
  card: Extract<McpCard, { kind: K }>;
}

interface Props<K extends McpCardKind> {
  kind: K;
  port: BridgePort;
  catalogues: CardCatalogues;
  Body: (props: CardBodyProps<K>) => ReactElement;
}

/** The card's title and the muted "From Academorix" under it. */
export function CardHeader({ i18n, title }: { i18n: CardI18n; title: string }): ReactElement {
  return (
    <header className="grid gap-0.5">
      <Heading level={1} type="h3">
        {title}
      </Heading>
      <Text type="caption" tone="muted">
        {i18n.t("ai.mcpCard.source")}
      </Text>
    </header>
  );
}

/** The system's light or dark, for a host that says neither. */
const systemTheme = (): "light" | "dark" =>
  typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";

function cardOfKind<K extends McpCardKind>(
  state: CardState,
  kind: K,
): Extract<McpCard, { kind: K }> | null {
  if (state.phase !== "card") return null;
  const card: McpCard = state.card;
  return isKind(card, kind) ? card : null;
}

function isKind<K extends McpCardKind>(
  card: McpCard,
  kind: K,
): card is Extract<McpCard, { kind: K }> {
  return card.kind === kind;
}

export function CardShell<K extends McpCardKind>({
  kind,
  port,
  catalogues,
  Body,
}: Props<K>): ReactElement {
  const [context, setContext] = useState(EMPTY_CONTEXT);
  const [state, setState] = useState<CardState>({ phase: "waiting" });
  const root = useRef<HTMLElement>(null);
  const bridge = useRef<ReturnType<typeof startBridge> | null>(null);
  const i18n = useMemo(
    () => cardI18n(context.locale, context.timeZone, catalogues),
    [context.locale, context.timeZone, catalogues],
  );

  useEffect(() => {
    const b = startBridge(port, { onContext: setContext, onState: setState });
    bridge.current = b;
    return () => {
      b.stop();
      bridge.current = null;
    };
  }, [port]);

  useEffect(() => {
    const html = document.documentElement;
    const theme = context.theme ?? systemTheme();
    html.classList.toggle("dark", theme === "dark");
    html.dataset.theme = theme;
    html.lang = i18n.locale;
    html.dir = i18n.dir;
  }, [context.theme, i18n]);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(() => {
      const box = el.getBoundingClientRect();
      bridge.current?.reportSize(box.width, box.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const card = cardOfKind(state, kind);
  return (
    <main ref={root} aria-label={i18n.t("ai.mcpCard.source")} className="p-1">
      <Surface className="grid gap-3 rounded-[var(--radius-surface)] border border-separator p-4">
        {card ? (
          <Body i18n={i18n} card={card} />
        ) : (
          <Text tone="muted" role="status">
            {i18n.t(state.phase === "waiting" ? "ai.mcpCard.loading" : "ai.mcpCard.noCard")}
          </Text>
        )}
      </Surface>
    </main>
  );
}
