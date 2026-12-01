import {
  ASSISTANT_ATTACHMENT_MESSAGE,
  attachmentConsentRefusal,
  attachmentIdsOf,
  type AssistantAttachmentRefusal,
} from "@academorix/domain";
import { ai, config, files, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import type { AgentProfile } from "../../chat/functions/profile.function";

/*
 * Attachments on a chat question (ACA-1513, `ai.attachments`). A question may name up to five
 * files the person uploaded for the assistant (purpose `assistant_attachment`, images and PDFs).
 * Only the ids travel: the question's every model step names them and the engine
 * (`services/platform/ai/src/modules/ai/actions/step.action.ts`) signs a two-minute link per file for that step and checks each
 * file again. Before the question starts this service refuses, with a stable code each:
 *
 * - the switch: `ai.attachments` off for the academy, or a provider that can't read images and
 *   PDFs (Bedrock) → `assistant_attachments_unavailable`;
 * - a web question → `assistant_attachment_web` (a web page and a person's file never meet);
 * - the files service's verdict per file (as the caller): someone else's or no file, a care-service
 *   or special-category file or its copy, not scanned clean, another type, over 10 MB;
 * - the family gate (C9): the athlete on screen, and for a guardian each of their children, must
 *   have an AI "yes" → `assistant_attachment_consent` (an unreadable family fails closed).
 *
 * A paused question checks again before it continues. The conversation keeps the ids only
 * (`assistant_messages.attachment_ids`); the bytes, names and links are never stored, logged,
 * audited or put in the model's text.
 */

export const ATTACHMENTS_FLAG = "ai.attachments";

/** A refused attachment: the stable code goes on the chat's error frame with its sentence. */
export class AttachmentRefusedError extends Error {
  constructor(readonly code: AssistantAttachmentRefusal) {
    super(ASSISTANT_ATTACHMENT_MESSAGE[code]);
    this.name = "AttachmentRefusedError";
  }
}

/** The file ids on a chat frame (validated: file ids, each once, at most five). */
export function frameAttachments(v: unknown): string[] {
  const r = attachmentIdsOf(v);
  if (!r.ok) throw new AttachmentRefusedError(r.code);
  return r.ids;
}

/**
 * Whether the caller may attach files: `ai.attachments` on for the academy and the provider in
 * effect for the chat reads images and PDFs (the Claude API does; Bedrock does not). Fails closed.
 */
export async function attachmentsOn(a: AuthData, capability: string): Promise<boolean> {
  try {
    if (!(await config.capabilityFlag({ key: "ai.attachments" }, { authData: a })).on) return false;
    return (await ai.providerFeatures({ capability }, { authData: a })).vision;
  } catch {
    return false;
  }
}

/**
 * The children a question with attachments is about: the athlete on screen, and every child of a
 * guardian (a family's file is about their own children). Null when the family can't be read.
 */
export async function attachmentChildren(
  a: AuthData,
  profile: Pick<AgentProfile, "family">,
  kind: string | null,
  recordId: string | null,
): Promise<string[] | null> {
  const ids = kind === "athlete" && recordId ? [recordId] : [];
  if (!profile.family) return ids;
  try {
    const fam = await people.family({ authData: a });
    return [...ids, ...fam.children.map((c) => c.athlete.id)];
  } catch {
    return null;
  }
}

/**
 * Every rule a question's attachments must pass before it starts (and again before a paused one
 * continues). Throws `AttachmentRefusedError` with the first refusal; does nothing for none.
 */
export async function checkAttachments(
  a: AuthData,
  o: {
    ids: readonly string[];
    capability: string;
    profile: Pick<AgentProfile, "family">;
    kind: string | null;
    recordId: string | null;
  },
): Promise<void> {
  if (!o.ids.length) return;
  if (!(await attachmentsOn(a, o.capability)))
    throw new AttachmentRefusedError("assistant_attachments_unavailable");
  const checked = await files.assistantAttachmentCheck({ fileIds: [...o.ids] }, { authData: a });
  const refused = checked.files.find((f) => f.refusal !== null)?.refusal;
  if (refused) throw new AttachmentRefusedError(refused);
  const about = await attachmentChildren(a, o.profile, o.kind, o.recordId);
  if (about === null) throw new AttachmentRefusedError("assistant_attachment_consent");
  const consent = attachmentConsentRefusal(
    about,
    about.length ? await aiAllowedAthletes(about, a) : new Set<string>(),
  );
  if (consent) throw new AttachmentRefusedError(consent);
}
