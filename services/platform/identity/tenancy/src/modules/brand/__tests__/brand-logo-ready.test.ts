import { withTenant } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { files, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  brandAssets,
  careFiles,
} from "../../../../../../files/src/modules/files/services/bucket.service";
import { FileRow } from "../../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../files/src/database/orm";
import {
  onFileUploaded,
  overrideScanProvider,
  type Verdict,
} from "../../../../../../files/src/modules/files/actions/scan.action";
import { onBrandLogoReady } from "../listeners/brand-logo-ready.listener";
import { THEME_KEY } from "../../theme/services/theme-store.service";

/*
 * ACA-1081 (CTO 26 Nov): an academy logo gets no address until its virus scan says clean. A theme
 * saved while the logo is still being checked stores no address for emails and the signed-out
 * screens; the files `brand-logo-ready` event fills it in once the scan passes, and a logo found
 * infected never gets one. The scan is held by a provider that answers what the test says, so a
 * Pub/Sub delivery of the upload event can't decide it early.
 */

const PNG = Buffer.from("\x89PNG academy logo");

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    ...t,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
  };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const theme = (logo: { light?: string | null; dark?: string | null }) => ({
  logo: { light: logo.light ?? null, dark: logo.dark ?? null },
  favicon: null,
  primary: "#1D4ED8",
  accent: null,
  radius: "lg",
  fontId: "geist",
  defaultMode: "system",
  allowUserMode: true,
});

/** The scan answers `held` (null = still checking) until the test changes it. */
let held: Verdict | null = null;
const holdScan = () => overrideScanProvider({ name: "fake", scan: async () => held });
afterEach(() => {
  held = null;
  overrideScanProvider(null);
});

/** An academy logo upload whose scan is held in `scanning`. */
async function uploadHeld(a: Academy) {
  holdScan();
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "brand_logo",
      name: "logo.png",
      mime: "image/png",
      sizeBytes: PNG.length,
    },
    a.owner,
  );
  const row = await withTenant(await filesOrm(), a.owner.authData, (em) =>
    em.findOneOrFail(FileRow, { id: r.file.id as never }),
  );
  await careFiles.upload(row.objectKey, PNG, { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, a.owner);
  return { fileId: r.file.id, objectKey: row.objectKey };
}

/** Upload a logo and save it in the theme slot given while its scan is held. */
async function savedWhileScanning(a: Academy, slot: "light" | "dark" = "light") {
  const f = await uploadHeld(a);
  await tenancy.saveTenantTheme(
    { idempotencyKey: idem(), theme: theme({ [slot]: f.fileId }) },
    a.owner,
  );
  return f;
}

/** Let the held scan decide, the way the files service does on a delivery. */
async function decide(a: Academy, fileId: string, verdict: Verdict) {
  held = verdict;
  await onFileUploaded({
    version: 1,
    dedupeKey: `blr-${fileId}-${verdict}`,
    tenantId: a.tenantId,
    fileId,
    purpose: "brand_logo",
    ownerId: a.tenantId,
    mime: "image/png",
    sizeBytes: PNG.length,
    occurredAt: new Date().toISOString(),
  });
}

const storedLogoUrl = async (a: Academy) =>
  (await tenancy.tenantSummaries({ ids: [a.tenantId] })).tenants[0]!.logoUrl;

describe("brand logo ready (ACA-1081)", () => {
  it("a logo saved while still being checked has no address until the scan says clean", async () => {
    const a = await academy("blra");
    const { fileId, objectKey } = await savedWhileScanning(a);
    const [info] = (await files.fileInfo({ fileIds: [fileId] }, a.owner)).files;
    expect(info!.status).toBe("scanning");
    expect(info!.url).toBeNull();
    expect(await storedLogoUrl(a)).toBeNull();

    await decide(a, fileId, "clean");
    // The scan's own brand-logo-ready event stores it (the real signal, not a manual call).
    await vi.waitFor(
      async () => expect(await storedLogoUrl(a)).toBe(brandAssets.publicUrl(objectKey)),
      { timeout: 15_000, interval: 100 },
    );
    expect(await onBrandLogoReady({ tenantId: a.tenantId, fileId })).toBe("unchanged");
  });

  it("a dark-only logo is the academy's logo too", async () => {
    const a = await academy("blrf");
    const { fileId, objectKey } = await savedWhileScanning(a, "dark");
    expect(await storedLogoUrl(a)).toBeNull();
    await decide(a, fileId, "clean");
    await vi.waitFor(
      async () => expect(await storedLogoUrl(a)).toBe(brandAssets.publicUrl(objectKey)),
      { timeout: 15_000, interval: 100 },
    );
  });

  it("a logo found infected never gets an address", async () => {
    const a = await academy("blrb");
    const { fileId } = await savedWhileScanning(a);
    await decide(a, fileId, "infected");
    expect(await onBrandLogoReady({ tenantId: a.tenantId, fileId })).toBe("not_this_academy");
    expect(await storedLogoUrl(a)).toBeNull();
  });

  it("a logo replaced since is never written over the academy's current one", async () => {
    const a = await academy("blrc");
    const first = await savedWhileScanning(a);
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ light: "https://cdn.example/now.png" }) },
      a.owner,
    );
    await decide(a, first.fileId, "clean");
    expect(await onBrandLogoReady({ tenantId: a.tenantId, fileId: first.fileId })).toBe(
      "not_this_academy",
    );
    expect(await storedLogoUrl(a)).toBe("https://cdn.example/now.png");
  });

  it("another academy's file never gives this academy an address, even if its theme names it", async () => {
    const a = await academy("blrd");
    const b = await academy("blre");
    const { fileId } = await savedWhileScanning(a);
    await decide(a, fileId, "clean");
    // B's stored theme names A's file (never possible through saveTenantTheme): the files check
    // is per academy, so B still gets nothing.
    await settings.importLegacyOverrides({
      rows: [
        {
          layer: "tenant",
          tenantId: b.tenantId,
          key: THEME_KEY,
          value: { version: 1, ...theme({ light: fileId }) },
        },
      ],
      actor: "system:test",
    });
    expect(await onBrandLogoReady({ tenantId: b.tenantId, fileId })).toBe("not_this_academy");
    expect(await storedLogoUrl(b)).toBeNull();
  });
});
