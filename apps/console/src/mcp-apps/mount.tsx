import type { McpCardKind } from "@academorix/domain/ai-mcp-cards";
import { StrictMode, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import catalogues from "virtual:mcp-card-words";

import type { BridgePort } from "./bridge";
import { CardShell, type CardBodyProps } from "./card-shell";
import "./card.css";

/*
 * Mounts one card (ACA-2727). The port is the parent frame: the card posts its own protocol
 * messages to it (the frame is sandboxed with an opaque origin, so the target is "*"; nothing of
 * the result is ever sent) and listens only to messages whose source is that frame.
 */
function parentPort(): BridgePort {
  return {
    post: (message) => window.parent.postMessage(message, "*"),
    listen: (handler) => {
      const onMessage = (e: MessageEvent) =>
        handler(e.data, window.parent !== window && e.source === window.parent);
      window.addEventListener("message", onMessage);
      return () => window.removeEventListener("message", onMessage);
    },
  };
}

export function mountCard<K extends McpCardKind>(
  kind: K,
  Body: (props: CardBodyProps<K>) => ReactElement,
): void {
  const el = document.getElementById("root");
  if (!el) return;
  createRoot(el).render(
    <StrictMode>
      <CardShell kind={kind} port={parentPort()} catalogues={catalogues} Body={Body} />
    </StrictMode>,
  );
}
