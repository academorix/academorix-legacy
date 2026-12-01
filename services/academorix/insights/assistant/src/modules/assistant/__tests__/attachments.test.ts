import { createHash } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ai, config, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { bufferedStepSocket } from "#lib/ai/remote-model";
import { opsWorld, type OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { FAKE_ATTACHMENT_TOKENS } from "../../../../../../../platform/ai/src/modules/ai/functions/engine.function";
import { fakeAi } from "../../../../../../../platform/ai/src/__tests__/fake-ai";
import { careFiles } from "../../../../../../../platform/files/src/modules/files/services/bucket.service";
import { getOrm } from "../../../../../../../platform/files/src/database/orm";
import {
  enqueueScan,
  onFileUploaded,
} from "../../../../../../../platform/files/src/modules/files/actions/scan.action";
import { agentSession, setStepOpenerForTests } from "../../chat/services/chat-agent.service";
import type { ChatInFrame, ChatOutFrame } from "../../chat/functions/chat-dispatch.function";

/*
 * Attachments on a chat question (ACA-1513), end to end through the files service, the chat agent
 * and the engine's step (`ai.stepOnce`, the same `runStep` as the stream). Pinned:
 * - a care-service file, a special-category file (and the same bytes uploaded again), an unscanned
 *   file, a child without an AI yes, a web question and the switch off are refused before any model
 *   step, each with its own code;
 * - an accepted file reaches the provider as a signed link on the question, nothing else;
 * - its tokens are charged in the token-priced credits;
 * - no log line and no audit record carries the file's name, its link or its bytes.
 */

const logged = vi.hoisted((): unknown[][] => []);
vi.mock("encore.dev/log", () => {
  const capture =
    (level: string) =>
    (...args: unknown[]) => {
      logged.push([level, ...args]);
    };
  return {
    default: { info: capture("info"), warn: capture("warn"), error: capture("error") },
    info: capture("info"),
    warn: capture("warn"),
    error: capture("error"),
    debug: capture("debug"),
    trace: capture("trace"),
  };
});

let w: OpsWorld;
const llm = fakeAi();
const audits = vi.spyOn(auditRecorded, "publish");

type Caller = AuthData & { tenantID: string; userID: string };

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );
const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** A file name and bytes no log line or audit record may ever carry. */
const NAME = "sentinel-tactics-board-7c41.pdf";
const PDF = Buffer.from("%PDF-1.7\n% sentinel-bytes-9d2e attachment body\n%%EOF\n");
const PNG = Buffer.from("sentinel-png-bytes-5b17");

/** Upload `bytes` as `purpose` for `by` and run the scanner on it. */
async function upload(
  by: AuthData,
  purpose: string,
  o: { bytes?: Buffer; mime?: string; name?: string; sha?: boolean } = {},
): Promise<string> {
  const bytes = o.bytes ?? PDF;
  const mime = o.mime ?? "application/pdf";
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: o.name ?? NAME,
      mime,
      sizeBytes: bytes.length,
      ...(o.sha ? { sha256: createHash("sha256").update(bytes).digest("hex") } : {}),
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, bytes, { contentType: mime });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime,
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

/**
 * An assistant attachment still `scanning`: the row, queue entry and object `completeUpload`
 * leaves, without its `file-uploaded` publish. `encore test` delivers that event to the real
 * `files-virus-scan` subscription, which scans the file clean on its own, so a file left to
 * `completeUpload` is `scanning` only if the test reads it before that delivery (ACA-2180).
 */
async function scanningAttachment(by: AuthData): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "assistant_attachment",
      name: NAME,
      mime: "application/pdf",
      sizeBytes: PDF.length,
    },
    { authData: by },
  );
  const [held] = await withTenant(await getOrm(), by, (em) =>
    em.execute<{ object_key: string; status: string }[]>(
      `UPDATE files SET status = 'scanning', sha256 = ?, uploaded_at = now()
        WHERE id = ?::uuid RETURNING object_key, status`,
      [createHash("sha256").update(PDF).digest("hex"), fromPublicId("file", up.file.id)],
    ),
  );
  if (!held) throw new Error("the attachment row is missing");
  expect(held.status).toBe("scanning");
  await careFiles.upload(held.object_key, PDF, { contentType: "application/pdf" });
  await enqueueScan(w.tenantId, up.file.id, held.object_key);
  return up.file.id;
}

/** The test caller as the chat agent takes it (an academy member with a user id). */
function caller(a: AuthData): Caller {
  if (!a.tenantID || !a.userID) throw new Error("the test caller needs an academy and a user");
  return { ...a, tenantID: a.tenantID, userID: a.userID };
}

function socket(who: AuthData) {
  const frames: ChatOutFrame[] = [];
  const s = agentSession(caller(who), async (f) => {
    frames.push(f);
  });
  return { s, frames, signal: new AbortController().signal };
}

const ask = (question: string, attachments: string[], more: Partial<ChatInFrame> = {}) =>
  ({ t: "ask", v: 2, question, locale: "en", attachments, ...more }) satisfies ChatInFrame;

/** The chat's error frame for a question, and whether any model step ran. */
async function refusedWith(who: AuthData, frame: ChatInFrame) {
  llm.scriptSteps([{ text: "should not run" }]);
  const { s, frames, signal } = socket(who);
  await s.startTurn(frame, signal);
  return { error: frames.find((f) => f.t === "error"), steps: llm.stepCalls().length };
}

beforeAll(async () => {
  setStepOpenerForTests((a) =>
    Promise.resolve(bufferedStepSocket((req) => ai.stepOnce(req, { authData: a }))),
  );
  w = await opsWorld("aiattach");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
  await flag("ai.agent", true);
  await tenantFlag("ai.threads", false);
  await tenantFlag("ai.attachments", true);
});

beforeEach(() => {
  logged.length = 0;
  audits.mockClear();
});
afterEach(() => llm.restore());
afterAll(async () => {
  setStepOpenerForTests(null);
  await tenantFlag("ai.attachments", null);
  await tenantFlag("ai.threads", null);
});

describe("the upload slot (files service)", () => {
  it("takes images and PDFs only: HEIC and other types are refused before any slot", async () => {
    const e = await files
      .requestUpload(
        {
          idempotencyKey: idem(),
          purpose: "assistant_attachment",
          name: "photo.heic",
          mime: "image/heic",
          sizeBytes: 10,
        },
        { authData: w.coach },
      )
      .then(
        () => null,
        (x: unknown) => x,
      );
    expect(e).toMatchObject({ code: "invalid_argument" });
    expect(JSON.stringify(e)).toContain("files_assistant_attachment_type");
  });

  it("a file declared as a PDF must be one", async () => {
    const e = await upload(w.coach, "assistant_attachment", {
      bytes: Buffer.from("not a pdf at all"),
    }).then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toMatchObject({ code: "invalid_argument" });
  });
});

describe("refusals before any model step", () => {
  it("a care-service file (a document) is restricted", async () => {
    const doc = await upload(w.coach, "document");
    const r = await refusedWith(w.coach, ask("What does this say?", [doc]));
    expect(r.error).toMatchObject({ t: "error", code: "assistant_attachment_restricted" });
    expect(r.steps).toBe(0);
  });

  it("a special-category file (an incident attachment) is restricted", async () => {
    const incident = await upload(w.headCoach, "incident_attachment", {
      bytes: PNG,
      mime: "image/png",
    });
    const r = await refusedWith(w.headCoach, ask("Summarise this", [incident]));
    expect(r.error).toMatchObject({ code: "assistant_attachment_restricted" });
    expect(r.steps).toBe(0);
  });

  it("the same bytes as an academy's medical file, uploaded again as an attachment, are restricted", async () => {
    const bytes = Buffer.from("%PDF-1.7\n% sentinel medical scan 41aa\n%%EOF\n");
    await upload(w.owner, "medical_media", { bytes, sha: true });
    const copy = await upload(w.owner, "assistant_attachment", { bytes });
    const r = await refusedWith(w.owner, ask("Read this for me", [copy]));
    expect(r.error).toMatchObject({ code: "assistant_attachment_restricted" });
    expect(r.steps).toBe(0);
  });

  it("a file not scanned clean yet is refused (assistant_attachment_not_ready)", async () => {
    const pending = await scanningAttachment(w.coach);
    const r = await refusedWith(w.coach, ask("What does this say?", [pending]));
    expect(r.error).toMatchObject({ code: "assistant_attachment_not_ready" });
    expect(r.steps).toBe(0);
  });

  it("someone else's attachment is not found", async () => {
    const theirs = await upload(w.headCoach, "assistant_attachment");
    const r = await refusedWith(w.coach, ask("What does this say?", [theirs]));
    expect(r.error).toMatchObject({ code: "assistant_attachment_not_found" });
  });

  it("a question about a child without an AI yes is refused", async () => {
    const file = await upload(w.coach, "assistant_attachment");
    const r = await refusedWith(
      w.coach,
      ask("Is this drill right for him?", [file], {
        context: { route: "/athletes", kind: "athlete", recordId: w.u10.athletes[0]! },
      }),
    );
    expect(r.error).toMatchObject({ code: "assistant_attachment_consent" });
    expect(r.steps).toBe(0);
  });

  it("more than five files are refused", async () => {
    const six = ["fil_a1", "fil_a2", "fil_a3", "fil_a4", "fil_a5", "fil_a6"];
    const r = await refusedWith(w.coach, ask("Read these", six));
    expect(r.error).toMatchObject({ code: "assistant_attachment_too_many" });
    expect(r.steps).toBe(0);
  });

  it("with ai.attachments off the files are refused, nothing runs", async () => {
    const file = await upload(w.coach, "assistant_attachment");
    await tenantFlag("ai.attachments", false);
    try {
      const r = await refusedWith(w.coach, ask("What does this say?", [file]));
      expect(r.error).toMatchObject({ code: "assistant_attachments_unavailable" });
      expect(r.steps).toBe(0);
    } finally {
      await tenantFlag("ai.attachments", true);
    }
  });
});

describe("an accepted attachment", () => {
  it("reaches the provider as a signed link on the question, and nowhere else", async () => {
    const pdf = await upload(w.coach, "assistant_attachment");
    const png = await upload(w.coach, "assistant_attachment", {
      bytes: PNG,
      mime: "image/png",
      name: "sentinel-drill-photo-11f0.png",
    });
    llm.scriptSteps([{ text: "The drill uses four cones." }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What does the drill need?", [pdf, png]), signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    const seen = llm.stepCalls()[0]!.prompt;
    const question = seen.filter((m) => m.role === "user").at(-1);
    if (question?.role !== "user") throw new Error("the step carried no question");
    const fileParts = question.content.filter((c) => c.type === "file");
    expect(fileParts.map((p) => p.mediaType)).toEqual(["application/pdf", "image/png"]);
    expect(
      fileParts.map((p) => (p.data.type === "url" ? p.data.url.protocol : p.data.type)),
    ).toEqual([expect.stringMatching(/^https?:$/), expect.stringMatching(/^https?:$/)]);
    // No other message carries a file, and the model's text never names one.
    const elsewhere = seen
      .filter((x) => x !== question)
      .flatMap((m) => (m.role === "user" ? m.content : []))
      .filter((c) => c.type !== "text");
    expect(elsewhere).toEqual([]);
    expect(JSON.stringify(question.content.filter((c) => c.type === "text"))).not.toContain(
      "sentinel",
    );
  });

  it("is charged in the token-priced credits like any input", async () => {
    await tenantFlag("ai.credits.tokenPriced", true);
    try {
      llm.scriptSteps([{ text: "Plain answer." }]);
      const plain = socket(w.coach);
      await plain.s.startTurn(ask("What is on today?", []), plain.signal);
      const plainDone = plain.frames.at(-1);
      expect(plainDone).toMatchObject({ t: "done", credits: 1 });

      const ids = await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          upload(w.coach, "assistant_attachment", {
            bytes: Buffer.from(`%PDF-1.7\n% sentinel page ${i}\n%%EOF\n`),
          }),
        ),
      );
      llm.scriptSteps([{ text: "Five pages read." }]);
      const withFiles = socket(w.coach);
      await withFiles.s.startTurn(ask("Read these pages", ids), withFiles.signal);
      const done = withFiles.frames.at(-1);
      expect(done).toMatchObject({ t: "done" });
      // Five files at FAKE_ATTACHMENT_TOKENS input tokens each (8,000 on the default model, more
      // than a cent): the question costs more than the plain one, from the ledger.
      const credits = done && "credits" in done ? Number(done.credits) : 0;
      expect(credits).toBeGreaterThan(1);
      expect(
        llm.stepCalls()[0]!.prompt.flatMap((m) => (m.role === "user" ? m.content : [])),
      ).toEqual(expect.arrayContaining([expect.objectContaining({ type: "file" })]));
      expect(FAKE_ATTACHMENT_TOKENS * ids.length).toBe(8_000);
    } finally {
      await tenantFlag("ai.credits.tokenPriced", null);
    }
  });

  it("leaves no file name, link or bytes in any log line or audit record", async () => {
    const pdf = await upload(w.coach, "assistant_attachment");
    llm.scriptSteps([{ text: "Read." }, { fail: 503 }]);
    const { s, frames, signal } = socket(w.coach);
    await s.startTurn(ask("What does this say?", [pdf]), signal);
    expect(frames.at(-1)).toMatchObject({ t: "done" });
    const link = llm
      .stepCalls()[0]!
      .prompt.flatMap((m) =>
        m.role === "user"
          ? m.content.flatMap((c) =>
              c.type === "file" && c.data.type === "url" ? [c.data.url.toString()] : [],
            )
          : [],
      )[0];
    expect(link).toBeTruthy();
    const objectKey = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", pdf)}`;
    const captured = JSON.stringify([logged, audits.mock.calls]);
    for (const secret of [NAME, "sentinel-bytes-9d2e", link ?? "", objectKey])
      expect(captured).not.toContain(secret);
  });
});
