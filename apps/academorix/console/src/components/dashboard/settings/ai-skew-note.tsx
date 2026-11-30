import { TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Component, type ReactNode } from "react";

import { reportError } from "@/functions/error-reporting.function";
import { useT } from "@/components/i18n/i18n";

/*
 * Settings → AI when the server's answer is not in a shape this version of the console knows
 * (the console and the API roll out apart, ACA-2087): a clear note with "Reload" in place of the
 * part that can't be shown, never a crash. `AiSkewNote` is the note; `AiSkewGuard` wraps a card
 * that reads its own query, so one card reading an older answer can't take the page down.
 */

export function AiSkewNote() {
  const t = useT();
  return (
    <div
      className="flex flex-col items-start gap-2 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-skew-note"
      role="note"
    >
      <p className="inline-flex items-start gap-1.5 font-semibold">
        <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        {t("console.assistant.settings.skew.title")}
      </p>
      <p className="type-small text-muted">{t("console.assistant.settings.skew.body")}</p>
      <Button size="sm" variant="secondary" onPress={() => window.location.reload()}>
        {t("console.error.reload")}
      </Button>
    </div>
  );
}

export class AiSkewGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    reportError(error, { area: "ai-settings" });
  }
  render() {
    return this.state.failed ? <AiSkewNote /> : this.props.children;
  }
}
