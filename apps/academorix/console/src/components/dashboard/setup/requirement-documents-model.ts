import type { AcademyRequirement, AcademyRequirementStatus } from "@academorix/api";

/*
 * Settings, Requirements: the documents Academorix asked the academy for (ACA-2444), pure. Which
 * ones wait on the academy, the order the card lists them in, the reference rule (the server
 * checks it again: 1 to 64 letters, digits, spaces, dots, dashes or slashes, optional) and what a
 * send carries. No React, so a node test runs it as it is.
 */

/** The statuses the academy answers with an upload: asked for, a new upload asked for, rejected. */
const SENDABLE: ReadonlySet<AcademyRequirementStatus> = new Set([
  "asked",
  "reupload_requested",
  "rejected",
]);

/** Whether the academy can send (or send again) a document for this requirement. */
export const canSend = (status: AcademyRequirementStatus): boolean => SENDABLE.has(status);

/** Waiting on the academy first, then in review, then approved; newest first within each. */
const ORDER: Record<AcademyRequirementStatus, number> = {
  asked: 0,
  reupload_requested: 1,
  rejected: 2,
  in_review: 3,
  approved: 4,
};

export function orderRequirements(items: readonly AcademyRequirement[]): AcademyRequirement[] {
  return [...items].sort(
    (a, b) =>
      (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) ||
      b.createdAt.localeCompare(a.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

/** How many requirements wait on the academy. */
export const waitingOnAcademy = (items: readonly AcademyRequirement[]): number =>
  items.filter((i) => canSend(i.status)).length;

export const REFERENCE_MAX = 64;

/** The reference is optional; when given it must be what the server accepts. */
export function referenceProblem(raw: string): "format" | null {
  const r = raw.trim();
  if (!r) return null;
  if (r.length > REFERENCE_MAX) return "format";
  return /^[\p{L}\p{N}][\p{L}\p{N} ./-]*$/u.test(r) ? null : "format";
}

/** What "Send document" sends: the kind and requester it answers, the file, the reference if any. */
export function sendInput(
  r: Pick<AcademyRequirement, "kind" | "requester">,
  fileId: string,
  reference: string,
): {
  kind: AcademyRequirement["kind"];
  requester: AcademyRequirement["requester"];
  fileId: string;
  reference?: string;
} {
  const ref = reference.trim();
  return {
    kind: r.kind,
    requester: r.requester,
    fileId,
    ...(ref ? { reference: ref } : {}),
  };
}
