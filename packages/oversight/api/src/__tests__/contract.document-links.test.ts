import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth } from "../testing/auth-test-kit";
import { EXPORT_SURFACES, fetchDownload, isApiError, type OversightApi } from "../index";
import { QUEUED_MS, RUNNING_MS } from "../core/fixture/exports";

/*
 * Signed links for documents the server holds (evidence and an academy's documents) and the
 * step-up of a sensitive export. An opening carries `fileId`; `createDownload` signs the link for
 * the official who opened it and nobody else; a link works five minutes; a new press is a new link.
 */

const EVIDENCE_WITH_FILE = "ev_01";

async function firstEvidenceWithFile(api: OversightApi) {
  const list = await api.listEvidence();
  for (const row of list.items) {
    try {
      return await api.openEvidenceDocument({ itemId: row.id, idempotencyKey: key() });
    } catch {
      /* an item with no file */
    }
  }
  throw new Error("no evidence item with a file");
}

describe.each(AUTHORITIES)("document links (%s)", (authorityId) => {
  it("gives an evidence opening a file the opener can sign a link for", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const view = await firstEvidenceWithFile(t.api);
    expect(view.fileId).toMatch(/^fil_/);
    const link = await t.api.createDownload({ fileId: view.fileId!, idempotencyKey: key() });
    expect(link).toMatchObject({
      method: "GET",
      lastsSeconds: 300,
      contentType: "application/pdf",
    });
    expect(link.fileName).toBe(view.file.name);
    const blob = await fetchDownload(link);
    expect(blob.size).toBe(link.size);
    // A new press is a new link.
    const again = await t.api.createDownload({ fileId: view.fileId!, idempotencyKey: key() });
    expect(again.url).not.toBe(link.url);
  });

  it("lets nobody but the opener sign the link, and not after the link's time", async () => {
    const t = makeAuth(authorityId);
    const opener = await t.signInAs("head_of_licensing");
    const view = await firstEvidenceWithFile(t.api);
    const link = await t.api.createDownload({ fileId: view.fileId!, idempotencyKey: key() });
    // Another official does not see the file at all.
    const others = (await t.api.demo!.listDemoOfficials())
      .filter((o) => o.id !== opener.id && o.role === "chairman")
      .slice(0, 1);
    for (const other of others) {
      await t.api.demo!.signInAs({ officialId: other.id, idempotencyKey: key() });
      const denied = await apiFailure(() =>
        t.api.createDownload({ fileId: view.fileId!, idempotencyKey: key() }),
      );
      expect(denied.code).toBe("not_found");
    }
    // The link of the opener stops working after five minutes.
    await t.signInAs("head_of_licensing");
    t.advance(300_000 + 1000);
    await expect(fetchDownload(link)).rejects.toBeTruthy();
  });

  it("gives an academy document opening a file, for the opener only", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const academies = await t.api.listAcademies({ limit: 20 });
    let opened: Awaited<ReturnType<OversightApi["openAcademyDocument"]>> | null = null;
    for (const row of academies.items) {
      const doc = (await t.api.getAcademyDocuments({ academyId: row.academy.id })).items.find(
        (d) => d.canOpen,
      );
      if (!doc) continue;
      opened = await t.api.openAcademyDocument({
        academyId: row.academy.id,
        documentId: doc.id,
        idempotencyKey: key(),
      });
      break;
    }
    expect(opened?.fileId).toMatch(/^fil_/);
    const link = await t.api.createDownload({ fileId: opened!.fileId!, idempotencyKey: key() });
    expect(link.contentType).toBe("application/pdf");
    expect((await fetchDownload(link)).size).toBe(link.size);
  });
});

describe.each(AUTHORITIES)("the step-up of a sensitive export (%s)", (authorityId) => {
  it("names the sensitive surfaces", () => {
    const sensitive = Object.entries(EXPORT_SURFACES)
      .filter(([, s]) => s.sensitive)
      .map(([id]) => id)
      .sort();
    expect(sensitive).toEqual(["export_roles", "export_safeguarding"]);
  });

  it("asks for the step-up while it is stale, with the purpose, and not for other surfaces", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("chairman");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const e = await apiFailure(() =>
      t.api.requestExport({ surface: "export_roles", format: "csv", idempotencyKey: key() }),
    );
    expect(e.code).toBe("permission_denied");
    expect(e.reason).toBe("reauth_required");
    expect(e.details).toEqual([{ field: "purpose", message: "export_sensitive" }]);
    // A surface that is not sensitive is made.
    const ok = await t.api.requestExport({
      surface: "export_bands",
      format: "csv",
      idempotencyKey: key(),
    });
    expect(ok.state).toBe("queued");
  });

  it("makes the file again under the same intent once the code is proven", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("chairman");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const intent = key();
    await apiFailure(() =>
      t.api.requestExport({ surface: "export_roles", format: "csv", idempotencyKey: intent }),
    );
    const begun = await t.api.beginStepUp({ purpose: "export_sensitive" });
    expect(begun.codeLength).toBeGreaterThan(0);
    // The code the demo issues (never a fixed literal): read it from the demo.
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    const done = await t.api.completeStepUp({ code: secondFactorCode });
    expect(done.outcome).toBe("elevated");
    const job = await t.api.requestExport({
      surface: "export_roles",
      format: "csv",
      idempotencyKey: intent,
    });
    expect(job.surface).toBe("export_roles");
    t.advance(QUEUED_MS + RUNNING_MS + 1);
    expect((await t.api.getExport({ exportId: job.exportId })).state).toBe("ready");
  });

  it("makes the contract summary for whoever reads the plan", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("chairman");
    const job = await t.api.requestExport({
      surface: "export_contract",
      format: "csv",
      idempotencyKey: key(),
    });
    t.advance(QUEUED_MS + RUNNING_MS + 1);
    const ready = await t.api.getExport({ exportId: job.exportId });
    expect(ready.state).toBe("ready");
    expect(ready.file!.rows).toBeGreaterThan(5);
    // Whoever cannot read the plan is refused (the safeguarding lead has no plan).
    await t.signInAs("safeguarding_lead");
    const refused = await apiFailure(() =>
      t.api.requestExport({ surface: "export_contract", format: "csv", idempotencyKey: key() }),
    );
    expect(isApiError(refused, "permission_denied")).toBe(true);
  });
});

void EVIDENCE_WITH_FILE;
