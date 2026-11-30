import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { careFiles } from "../../../files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../files/src/modules/files/actions/scan.action";
import {
  askRefusal,
  OPEN_FILE_REQUESTS_MAX,
  sendRefusal,
} from "../modules/support/services/file-request-store.service";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * Staff-initiated file requests inside a support case (ACA-949): an operator asks, the member who
 * sees the ticket sends their own private `support_file` upload, the operator opens it through a
 * signed link from support only. Another academy, another purpose, someone else's upload, a second
 * send and anyone off the roster are refused; the trail never carries a file name.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

/** A real, clean upload by `by` (files checks uploader, purpose and scan before an attach). */
async function cleanUpload(w: SupportWorld, by: AuthData, purpose: string): Promise<string> {
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "receipt-ahmed.png", mime: "image/png", sizeBytes: 5 },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

describe("support file requests: the rules", () => {
  it("a closed ticket or a sent request takes no file; asks stop at the open limit", () => {
    expect(sendRefusal({ requestStatus: "open", ticketStatus: "waiting_on_member" })).toBeNull();
    expect(sendRefusal({ requestStatus: "sent", ticketStatus: "open" })).toBe("already_sent");
    expect(sendRefusal({ requestStatus: "open", ticketStatus: "closed" })).toBe("ticket_closed");
    expect(askRefusal({ ticketStatus: "open", openRequests: 0 })).toBeNull();
    expect(askRefusal({ ticketStatus: "open", openRequests: OPEN_FILE_REQUESTS_MAX })).toBe(
      "too_many_open",
    );
    expect(askRefusal({ ticketStatus: "closed", openRequests: 0 })).toBe("ticket_closed");
  });
});

describe("support file requests", () => {
  let A: SupportWorld;
  let B: SupportWorld;

  const file = (w: SupportWorld) =>
    support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "console",
        route: "/billing",
        category: "billing",
        message: "An invoice shows the wrong total",
        appVersion: "1.0.0",
        locale: "en",
      },
      { authData: w.coach },
    );

  const ask = (ticketId: string, by: AuthData = A.operator) =>
    support.operatorRequestFile(
      { id: ticketId, idempotencyKey: idem(), body: "Please send the bank receipt" },
      { authData: by },
    );

  beforeAll(async () => {
    A = await supportWorld("sfqa");
    B = await supportWorld("sfqb");
  });

  it("the operator asks, the member sends their own upload, the operator opens it", async () => {
    const t = await file(A);
    const asked = await ask(t.id);
    expect(asked.request).toMatchObject({ status: "open", fileId: null });
    expect(asked.message.authorKind).toBe("operator");

    const seen = await support.getTicket({ id: t.id }, { authData: A.coach });
    expect(seen.ticket.status).toBe("waiting_on_member");
    expect(seen.fileRequests).toEqual([
      expect.objectContaining({
        id: asked.request.id,
        messageId: asked.message.id,
        status: "open",
      }),
    ]);

    const fileId = await cleanUpload(A, A.coach, "support_file");
    const sent = await support.sendRequestedFile(
      { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId },
      { authData: A.coach },
    );
    expect(sent).toMatchObject({ status: "sent", fileId });
    expect((await support.getTicket({ id: t.id }, { authData: A.coach })).ticket.status).toBe(
      "open",
    );

    const op = await support.operatorTicket({ id: t.id }, { authData: A.operator });
    expect(op.fileRequests[0]).toMatchObject({ status: "sent", fileId });
    const link = await support.operatorRequestedFile(
      { id: t.id, requestId: asked.request.id },
      { authData: A.operator },
    );
    expect(link.url).toBeTruthy();

    // The trail names ids, never the file's name.
    const trail = await support.operatorTrail({}, { authData: A.operator });
    const mine = JSON.stringify(trail).toLowerCase();
    expect(mine).toContain(asked.request.id);
    expect(mine).not.toContain("receipt-ahmed");
  });

  it("a second send, another purpose and someone else's upload are refused", async () => {
    const t = await file(A);
    const asked = await ask(t.id);
    const doc = await cleanUpload(A, A.coach, "document");
    expect(
      await code(
        support.sendRequestedFile(
          { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: doc },
          { authData: A.coach },
        ),
      ),
    ).toBe("invalid_argument");
    const theirs = await cleanUpload(A, A.admin, "support_file");
    expect(
      await code(
        support.sendRequestedFile(
          { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: theirs },
          { authData: A.coach },
        ),
      ),
    ).toBe("not_found");
    const mine = await cleanUpload(A, A.coach, "support_file");
    await support.sendRequestedFile(
      { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: mine },
      { authData: A.coach },
    );
    const again = await cleanUpload(A, A.coach, "support_file");
    expect(
      await code(
        support.sendRequestedFile(
          { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: again },
          { authData: A.coach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("another member's request: a branch-only owner / admin cannot send; the root admin can (ACA-2451)", async () => {
    const t = await file(A);
    const asked = await ask(t.id);
    const branch = (role: string) =>
      authAs({ tenantID: A.tenantId, grants: [grant(role, `${A.rootPath}.branch_one`)] });
    // Refused before files is asked anything: any clean upload id is enough to reach the check.
    const theirs = await cleanUpload(A, A.coach, "support_file");
    for (const who of [branch("admin"), branch("owner")]) {
      expect(
        await code(
          support.sendRequestedFile(
            { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: theirs },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
    }
    // Nothing was sent: the request is still open.
    const seen = await support.getTicket({ id: t.id }, { authData: A.coach });
    expect(seen.fileRequests[0]).toMatchObject({ status: "open", fileId: null });
    // The academy's admin at the root sends their own upload for it.
    const adminFile = await cleanUpload(A, A.admin, "support_file");
    const sent = await support.sendRequestedFile(
      { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: adminFile },
      { authData: A.admin },
    );
    expect(sent).toMatchObject({ status: "sent", fileId: adminFile });
  });

  it("another academy never sees or answers the request; off the roster nobody asks", async () => {
    const t = await file(A);
    const asked = await ask(t.id);
    const bFile = await cleanUpload(B, B.owner, "support_file");
    expect(
      await code(
        support.sendRequestedFile(
          { id: t.id, requestId: asked.request.id, idempotencyKey: idem(), fileId: bFile },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(await code(support.getTicket({ id: t.id }, { authData: B.owner }))).toBe("not_found");
    expect(await code(ask(t.id, A.owner))).toBe("not_found");
    expect(
      await code(
        support.operatorRequestedFile(
          { id: t.id, requestId: asked.request.id },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    // Nothing sent yet: the operator has no link to open.
    expect(
      await code(
        support.operatorRequestedFile(
          { id: t.id, requestId: asked.request.id },
          { authData: A.operator },
        ),
      ),
    ).toBe("not_found");
  });

  it("a closed ticket takes no new ask", async () => {
    const t = await file(A);
    await support.closeTicket({ id: t.id, idempotencyKey: idem() }, { authData: A.coach });
    expect(await code(ask(t.id))).toBe("failed_precondition");
  });
});
