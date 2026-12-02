import type { HandshakeSkipReason, VisitChecklist } from "@academorix/oversight-api";
import {
  useBeginHandshake,
  useIntentKey,
  useSkipHandshake,
  useVisitChecklist,
} from "@academorix/oversight-api/react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  codeFaceOf,
  heldSeedOf,
  POLL_MS,
  shouldPoll,
  stageOf,
  type BeginState,
  type CodeFace,
  type HandshakeStage,
  type HandshakeState,
  type HeldSeed,
  type InspectorPhase,
} from "@/functions/handshake.function";
import { useOnline } from "@/hooks/use-online";
import { useTick } from "@/hooks/use-tick";
import { writeFailureOf } from "@/functions/write-failure.function";

/*
 * The inspector's side of one handshake (a phase of one visit): makes the seed, keeps it in THIS hook's state only
 * (never the outbox, never storage, never the query cache: `beginHandshake` is a withheld call), works the six
 * digits out from it on every tick with the contract's own rule, and asks the visit again every few seconds while
 * the code is on show to learn the academy's answer. Closing the screen drops the seed.
 */

export interface InspectorHandshake {
  stage: HandshakeStage;
  /** The digits for this moment, while the code is on show. */
  face: CodeFace | null;
  held: HeldSeed | null;
  /** Makes a new seed (the one before it ends). */
  make: () => void;
  skip: (reason: HandshakeSkipReason, onDone: () => void) => void;
  skipping: boolean;
  /** The reason a seed could not be made, a catalogue key suffix (`not_started`, `visit_closed`) when the server named one. */
  failedReason: string | null;
  online: boolean;
  /** The error of a failed skip, for the form to say. */
  skipError: unknown;
}

export function useInspectorHandshake(
  checklist: Pick<VisitChecklist, "inspection" | "handshake">,
  phase: InspectorPhase,
): InspectorHandshake {
  const id = checklist.inspection.id;
  const begin = useBeginHandshake();
  const skipCall = useSkipHandshake();
  // One intent per seed (renewed when one is made) and one for the skip.
  const beginKey = useIntentKey();
  const skipKey = useIntentKey();
  const live = useVisitChecklist(id);
  const online = useOnline();
  const [held, setHeld] = useState<HeldSeed | null>(null);
  const [beginState, setBeginState] = useState<BeginState>("idle");
  const [failedReason, setFailedReason] = useState<string | null>(null);
  const [skippedHere, setSkippedHere] = useState(false);
  const [skipError, setSkipError] = useState<unknown>(null);
  // What the visit said when this screen opened: an earlier answer is not the answer of this code.
  const [baseline] = useState<HandshakeState>(() => checklist.handshake?.[phase] ?? "not_started");
  const current: HandshakeState =
    live.data?.handshake?.[phase] ?? checklist.handshake?.[phase] ?? "not_started";
  const now = useTick(true, 1000);

  const make = useCallback(() => {
    setBeginState("pending");
    setFailedReason(null);
    begin.mutate(
      { inspectionId: id, phase },
      {
        intentKey: beginKey,
        onSuccess: (seed) => {
          const next = seed ? heldSeedOf(seed) : null;
          setHeld(next);
          setBeginState(next ? "idle" : "failed");
        },
        onError: (error) => {
          setHeld(null);
          const failure = writeFailureOf(error);
          if (failure?.kind === "offline") setBeginState("offline");
          else if (failure?.kind === "refused") {
            setFailedReason(failure.reason);
            setBeginState("refused");
          } else setBeginState("failed");
        },
      },
    );
  }, [begin, beginKey, id, phase]);

  const stage = stageOf({
    held,
    nowMs: now,
    begin: beginState,
    baseline,
    current,
    skippedHere,
  });

  // The code is on show: ask the visit whether the academy has answered, until it has (or the screen closes).
  const poll = shouldPoll(stage) && online;
  // `refetch` of a query is stable between renders.
  const { refetch } = live;
  useEffect(() => {
    if (!poll) return;
    const every = setInterval(() => void refetch(), POLL_MS);
    return () => clearInterval(every);
  }, [poll, refetch]);

  const skip = useCallback(
    (reason: HandshakeSkipReason, onDone: () => void) => {
      setSkipError(null);
      skipCall.mutate(
        { inspectionId: id, phase, reason },
        {
          intentKey: skipKey,
          onSuccess: () => {
            setSkippedHere(true);
            setHeld(null);
            onDone();
          },
          onError: (error) => setSkipError(error),
        },
      );
    },
    [skipCall, skipKey, id, phase],
  );

  const face = useMemo(() => (held ? codeFaceOf(held, now) : null), [held, now]);
  return {
    stage,
    face,
    held,
    make,
    skip,
    skipping: skipCall.isPending,
    failedReason,
    online,
    skipError,
  };
}
