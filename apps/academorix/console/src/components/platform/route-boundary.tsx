import { ArrowRotateLeft, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Component, useEffect, type ReactNode } from "react";
import { useLocation } from "react-router";

import { reportError } from "@/functions/error-reporting.function";
import { InlineDisclosure } from "./disclosure-section";
import { useT } from "@/components/i18n/i18n";

/*
 * Route-level error boundary (feedback #58): a render fault in one page (React #185 update-depth
 * loops included) shows here, inside the shell, instead of replacing the whole console. Retry
 * re-mounts the page; the details are collapsed; the page recovers by itself on navigation and
 * after the window is resized (a resize-driven loop ends once the layout settles).
 */

function Fallback({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useT();
  useEffect(() => {
    reportError(error, { area: "route" });
    if (import.meta.env.DEV) console.error(error);
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(onRetry, 300);
    };
    window.addEventListener("resize", again);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", again);
    };
  }, [error, onRetry]);
  return (
    <div className="grid place-items-center px-4 py-16" role="alert">
      <div className="w-full max-w-md space-y-3 text-center">
        <TriangleExclamation aria-hidden className="mx-auto size-8 text-danger" />
        <h1 className="type-h2">{t("console.routeError.somethingWrong")}</h1>
        <p className="type-small text-muted">{t("console.routeError.errorBody")}</p>
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.state.retry")}
        </Button>
        <InlineDisclosure
          className="type-small text-start"
          headingLevel={2}
          label={t("console.routeError.details")}
        >
          <pre
            className="mt-2 max-h-48 overflow-auto rounded-surface bg-surface-secondary p-3 type-caption"
            dir="ltr"
          >
            {error.message}
            {error.stack ? `\n\n${error.stack}` : ""}
          </pre>
        </InlineDisclosure>
      </div>
    </div>
  );
}

interface State {
  error: Error | null;
  path: string;
}

class Boundary extends Component<{ children: ReactNode; path: string }, State> {
  state: State = { error: null, path: this.props.path };
  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  // A new path clears the error before render (no setState in componentDidUpdate).
  static getDerivedStateFromProps(props: { path: string }, state: State): Partial<State> | null {
    return props.path === state.path ? null : { error: null, path: props.path };
  }
  private retry = () => this.setState({ error: null });
  render() {
    return this.state.error ? (
      <Fallback error={this.state.error} onRetry={this.retry} />
    ) : (
      this.props.children
    );
  }
}

/** Wrap the page area of the shell. Navigating to another path clears the error. */
export function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary path={pathname}>{children}</Boundary>;
}
