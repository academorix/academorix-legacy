import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { fromPublicId } from "@academorix/db";
import { files, messaging, notifications, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careWorld, code, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";

/*
 * Owner rule (November 2026): safeguarding is never locked by a plan or by billing. While the
 * academy is read-only, reporting a message still raises a safeguarding concern for the DSL rota
 * (`safety-always`, platform/service-kit/read-only.ts SAFETY_ALWAYS) and the DSL hears; ordinary messaging stays
 * refused with today's error; the tag never lets tenant B report tenant A's message.
 */

let w: CareWorld;
let B: CareWorld;
let messageId = "";
beforeAll(async () => {
  w = await careWorld("romsg");
  B = await careWorld("romsgb");
  const t = await messaging.startThread(
    { idempotencyKey: idem(), subject: "Saturday", userIds: [w.guardian.userID], body: "Hello" },
    { authData: w.headCoach },
  );
  messageId = t.messages[0]!.id;
});

const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("read-only academy: reporting a message still reaches the DSL", () => {
  it("a guardian reports a message: a concern for the DSL, who is told", async () => {
    const rep = await messaging.reportMessage(
      { idempotencyKey: idem(), messageId, note: "This made my son uncomfortable." },
      ro(w.guardian),
    );
    expect(rep.concernRef).toMatch(/^SG-/);
    const cases = await safety.safeguardingCases({ authData: w.dsl });
    expect(cases.queue.some((c) => c.reference === rep.concernRef)).toBe(true);
    expect(
      (await notifications.notifications({}, { authData: w.dsl })).items.some(
        (n) => n.kind === "concern_raised",
      ),
    ).toBe(true);
  });

  it("ordinary messaging stays refused with today's read-only error", async () => {
    const e = await messaging
      .startThread(
        { idempotencyKey: idem(), subject: "Kit", userIds: [w.guardian.userID], body: "Hi" },
        ro(w.headCoach),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });

  it("a thread attaches message uploads only: a safety record is refused", async () => {
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "incident_attachment",
        name: "knee.png",
        mime: "image/png",
        sizeBytes: 5,
      },
      { authData: w.headCoach },
    );
    const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
    await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: up.file.id },
      { authData: w.headCoach },
    );
    await onFileUploaded({
      version: 1,
      dedupeKey: `x-${up.file.id}`,
      tenantId: w.tenantId,
      fileId: up.file.id,
      purpose: "incident_attachment",
      ownerId: null,
      mime: "image/png",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
    const e = await messaging
      .startThread(
        {
          idempotencyKey: idem(),
          subject: "Photo",
          userIds: [w.guardian.userID],
          body: "See attached",
          fileIds: [up.file.id],
        },
        { authData: w.headCoach },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "invalid_argument" });
    expect(fields(e)).toContainEqual({
      field: "code",
      message: "files_file_was_uploaded_for_something_else",
    });
  });

  it("tenant isolation: read-only tenant B can't report tenant A's message", async () => {
    const before = (await safety.safeguardingCases({ authData: w.dsl })).queue.length;
    expect(
      await code(
        messaging.reportMessage(
          { idempotencyKey: idem(), messageId, note: "Trying another academy's message." },
          ro(B.guardian),
        ),
      ),
    ).toBe("not_found");
    expect((await safety.safeguardingCases({ authData: w.dsl })).queue.length).toBe(before);
  });
});
