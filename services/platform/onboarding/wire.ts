// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { JourneyId, RunStatus, StepType } from "@academorix/domain";
import type { Header, Query } from "encore.dev/api";

/*
 * The wire types of the journey-run endpoints: what the typed client and the apps see. Types
 * only, no logic. The generated `api.ts` names the request and response types from here. The
 * five write requests carry `idempotencyKey` as their LAST member (they used to extend a local
 * `Idem` alias; the typed client lists the key last, so a flattened interface keeps it last).
 */

export type AnswerValue = string | number | boolean | string[] | null;
export type AnswersWire = Record<string, AnswerValue>;

export interface DraftWire {
  stepId: string;
  answers: AnswersWire;
  updatedAt: string;
  device: "console" | "mobile";
}

export interface JourneyRunWire {
  id: string;
  journey: JourneyId;
  status: RunStatus;
  currentStep: string | null;
  /** The step the member last had on screen (resume); null until one is recorded. */
  lastStep: string | null;
  /** The journey's steps, in order. */
  steps: string[];
  completed: string[];
  skipped: string[];
  /** Finished steps' answers, by step id. */
  answers: Record<string, AnswersWire>;
  draft: DraftWire | null;
  deferredAt: string | null;
  autoOpen: boolean;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface DraftRequest {
  runId: string;
  stepId: string;
  answers: AnswersWire;
  /** ISO time the device wrote it (newest wins across devices). */
  updatedAt: string;
  device: "console" | "mobile";
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface CompleteRequest {
  runId: string;
  stepId: string;
  answers: AnswersWire;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface StepRequest {
  runId: string;
  stepId: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface RunRequest {
  runId: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface PositionRequest {
  runId: string;
  /** A step of the run's journey. */
  step: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface AnalyticsRequest {
  journey: Query<string>;
}

/** `JourneyFunnel` with plain step ids (Encore's parser can't read `StepId`). */
export interface JourneyFunnelWire {
  journey: JourneyId;
  runs: number;
  notStarted: number;
  inProgress: number;
  complete: number;
  deferred: number;
  completionRate: number;
  steps: {
    stepId: string;
    type: StepType;
    reached: number;
    completed: number;
    skipped: number;
    waiting: number;
  }[];
}
