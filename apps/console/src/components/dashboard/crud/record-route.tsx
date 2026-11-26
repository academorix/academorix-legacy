import type { ReactNode } from "react";

import { ResourceDrawer } from "../drawer";
import { ErrorNote } from "../ui";
import { recordGate } from "./record-gate-model";

/*
 * RecordRoute: the shared head of a record drawer that loads by id. Call it after the hooks
 * and before reading the record: it returns the drawer for a failed load (with retry), a
 * loading skeleton, or "not found", and null when the record is ready to draw.
 *
 *   const gate = recordRouteGate({ q, found: Boolean(d), title, cancelLabel, skeleton, notFound });
 *   if (gate) return gate;
 */
export function recordRouteGate({
  q,
  found = true,
  title,
  cancelLabel,
  skeleton,
  notFound,
}: {
  q: { isError: boolean; error: unknown; data?: unknown; refetch: () => unknown };
  /** Whether the id was in the loaded data (skip for a record fetched by id). */
  found?: boolean;
  title: string;
  cancelLabel?: string;
  skeleton: ReactNode;
  notFound?: string;
}): ReactNode | null {
  const state = recordGate({ isError: q.isError, hasData: Boolean(q.data) }, found);
  if (state === "ready") return null;
  return (
    <ResourceDrawer cancelLabel={cancelLabel} title={title}>
      {state === "error" ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : state === "loading" ? (
        skeleton
      ) : (
        <p className="text-muted">{notFound}</p>
      )}
    </ResourceDrawer>
  );
}
