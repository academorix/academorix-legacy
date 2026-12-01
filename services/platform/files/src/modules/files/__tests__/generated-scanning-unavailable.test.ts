import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { overrideScanProvider, scanAvailable, simulateNoScanner } from "../actions/scan.action";

/*
 * ACA-2223: a file a service generates (an export, a link preview, an avatar, a clip, a brand
 * logo) takes the same scan queue as an upload, so `storeGenerated` is behind the same gate as
 * `requestUpload` (ACA-2192): where no virus scanner is configured it is refused before any
 * object or row exists (`files_scanning_unavailable`); with a scanner the flow is unchanged.
 */

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return { code: "ok", errorCode: null as string | null };
  } catch (e) {
    const x = e as { code?: string; details?: unknown };
    return {
      code: x.code ?? String(e),
      errorCode: (errorCodeOf(x.details) ?? null) as string | null,
    };
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fgs");
});
afterEach(() => {
  simulateNoScanner(false);
  overrideScanProvider(null);
});

const csv = Buffer.from("name,total\nAda,10\n");
const png = Buffer.from("89504e470d0a1a0a", "hex");

/** One request per kind of generated file the service stores. */
const KINDS = [
  { purpose: "export", mime: "text/csv", name: "report.csv", bytes: csv },
  { purpose: "export", mime: "text/plain", name: "bank.sif", bytes: csv },
  { purpose: "link_preview", mime: "image/png", name: "preview.png", bytes: png },
  { purpose: "brand_logo", mime: "image/png", name: "logo.png", bytes: png },
  { purpose: "avatar_render", mime: "image/png", name: "avatar.png", bytes: png },
  { purpose: "avatar_model", mime: "model/gltf-binary", name: "avatar.glb", bytes: png },
  { purpose: "studio_prop_model", mime: "model/gltf-binary", name: "prop.glb", bytes: png },
  { purpose: "highlight_clip", mime: "video/mp4", name: "clip.mp4", bytes: png },
  { purpose: "highlight_reel", mime: "video/mp4", name: "reel.mp4", bytes: png },
  { purpose: "trial_clip", mime: "video/mp4", name: "trial.mp4", bytes: png },
] as const;

const store = (k: (typeof KINDS)[number], ownerId: string) =>
  files.storeGenerated(
    {
      purpose: k.purpose,
      ownerId,
      name: k.name,
      mime: k.mime,
      base64: k.bytes.toString("base64"),
    },
    { authData: w.guardian },
  );

async function rowsOwnedBy(ownerId: string) {
  return withTenant(await getOrm(), w.guardian, (em) => em.count(FileRow, { ownerId }));
}

async function objectsUnderTenant(): Promise<number> {
  let n = 0;
  for await (const _ of careFiles.list({
    prefix: `${fromPublicId("tenant", w.guardian.tenantID!)}/`,
  }))
    n++;
  return n;
}

const expiryRows = async () =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM export_expiry WHERE tenant_id = ?",
        [fromPublicId("tenant", w.guardian.tenantID!)],
      ),
    )
  )[0]!.n;

describe("generated files without a scanner (ACA-2223)", () => {
  it.each(KINDS)(
    "$purpose ($mime) is refused up front: files_scanning_unavailable, no row, no object",
    async (k) => {
      const ownerId = `own_${k.purpose}_${k.mime.replace(/\W/g, "")}`;
      const objects = await objectsUnderTenant();
      const expiry = await expiryRows();
      simulateNoScanner(true);
      expect(scanAvailable()).toBe(false);
      const out = await failure(store(k, ownerId));
      expect(out).toEqual({ code: "failed_precondition", errorCode: "files_scanning_unavailable" });
      expect(await rowsOwnedBy(ownerId)).toBe(0);
      expect(await objectsUnderTenant()).toBe(objects);
      expect(await expiryRows()).toBe(expiry);
    },
  );

  it("the gate comes before the kind check: an unknown kind is still the same refusal", async () => {
    simulateNoScanner(true);
    const out = await failure(
      files.storeGenerated(
        { purpose: "nonsense", ownerId: "own_x", name: "x", mime: "text/csv", base64: "eA==" },
        { authData: w.guardian },
      ),
    );
    expect(out.errorCode).toBe("files_scanning_unavailable");
  });

  it("with a scanner configured the flow is unchanged: a scanning row, the object, an export expiry", async () => {
    expect(scanAvailable()).toBe(true);
    const expiry = await expiryRows();
    const exp = await store(KINDS[0], "own_job_export_ok");
    expect(exp.file.status).toBe("scanning");
    expect(await rowsOwnedBy("own_job_export_ok")).toBe(1);
    expect(await expiryRows()).toBe(expiry + 1);
    const img = await store(KINDS[2], "own_message_ok");
    expect(img.file.status).toBe("scanning");
    expect(await rowsOwnedBy("own_message_ok")).toBe(1);
  });

  it("a refused kind can be stored again once a scanner is there", async () => {
    simulateNoScanner(true);
    expect((await failure(store(KINDS[3], "own_retry"))).errorCode).toBe(
      "files_scanning_unavailable",
    );
    simulateNoScanner(false);
    const again = await store(KINDS[3], "own_retry");
    expect(again.file.status).toBe("scanning");
  });
});
