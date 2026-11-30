import { Component, Fragment, type ErrorInfo, type ReactNode } from "react";

import { ErrorState } from "@/components/kit-console/error-state";
import { reportError } from "@/functions/error-reporting.function";

/*
 * One part of a page that fails alone (apps/academorix/docs/src/internal/standards/ui.md 5g.7, "Partial": what loaded shows, the part
 * that failed shows its own error with Try again, and one widget never blocks a page).
 *
 *   <Widget>            a boundary around a figure, a panel or a tile: a fault while it draws (a value it
 *                       did not expect, a chart that throws) replaces only that part with the shared
 *                       compact `ErrorState` and a "Try again" that draws it once more; the rest of the
 *                       page, the shell and the open sheets stay where they are
 *   `QueryState compact` is the same for a part that has its own read: its error, retry and offline state
 *                       are drawn at the size of the part
 *
 * A fault goes to `reportError` once with value-free tags (ADR 0008): never what the part showed.
 */

interface State {
  error: unknown;
  /** Bumped by "Try again": a part that failed draws from scratch. */
  attempt: number;
}

export class Widget extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // `null` and `undefined` are throwable too: keep a truthy marker so the fallback shows.
    return { error: error ?? new Error("A part of the page failed to draw.") };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    reportError(error, { area: "section" });
    if (import.meta.env.DEV) console.error(error);
  }

  render() {
    if (this.state.error)
      return (
        <ErrorState
          compact
          error={this.state.error}
          onRetry={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))}
        />
      );
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
