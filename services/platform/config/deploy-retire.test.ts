import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  approverTable,
  parseRetire,
  RETIRE_EVENT,
  RETIRE_HEADER,
  retireText,
  serveRecordRetire,
  type NewRetire,
  type RetireAppend,
  type RetireAuditLine,
  type RetireDeps,
  type RetireText,
} from "./deploy-retire";
import { RETIRE_APPROVERS, type RetireApprover } from "./deploy-retire-approvers";
import {
  fingerprintOf,
  parseArmoredSignature,
  parsePublicKeyLine,
  RETIRE_NAMESPACE,
  signedData,
  sshString,
  verifySshSignature,
} from "./deploy-retire-signature";

/*
 * The roll ledger's retire list (ACA-2851 r4), the pure rules, with fakes and throw-away keys only (no Encore, no
 * database, no real token, no real person's key). Threat model under test: one person cannot create a retire
 * (self-approval refused; each signature checked under the named person's own listed key, over this exact retire); any
 * bad token answers the identical 404 before the body is read or anything is written; there is no route that changes or
 * removes a retire, and the table refuses it (migration 5); no token is in an answer or an audit line. That a retire can
 * never make an unapplied file pass is proved on the guard side (ci/scripts/migration-retire.test.mjs).
 */

const TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const OTHER = "fake-deploy-guard-token-for-tests-9876543210";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const H = (c: string) => c.repeat(64);
const NOW = Date.parse("2026-11-30T12:00:00Z");
const ISSUED = "2026-11-30T11:00:00Z";

const here = fileURLToPath(new URL(".", import.meta.url));
const services = fileURLToPath(new URL("../..", import.meta.url));

// ---- throw-away keys and signatures, built exactly as `ssh-keygen -Y sign` builds them ----------------------------------

interface TestKey {
  name: string;
  line: string;
  wire: Buffer;
  priv: KeyObject;
  sk: boolean;
}

function rawPublic(pub: KeyObject): Buffer {
  const jwk = pub.export({ format: "jwk" });
  return Buffer.from(jwk.x ?? "", "base64url");
}

function makeKey(name: string, sk = false): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const type = sk ? "sk-ssh-ed25519@openssh.com" : "ssh-ed25519";
  const parts = [sshString(type), sshString(rawPublic(publicKey))];
  if (sk) parts.push(sshString("ssh:"));
  const wire = Buffer.concat(parts);
  return {
    name,
    line: `${type} ${wire.toString("base64")} ${name}@test`,
    wire,
    priv: privateKey,
    sk,
  };
}

function armor(blob: Buffer): string {
  const b64 = blob.toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 70) lines.push(b64.slice(i, i + 70));
  return ["-----BEGIN SSH SIGNATURE-----", ...lines, "-----END SSH SIGNATURE-----", ""].join("\n");
}

function sshsig(
  message: string,
  key: TestKey,
  opts: { namespace?: string; hash?: "sha256" | "sha512"; flags?: number; embed?: Buffer } = {},
): string {
  const namespace = opts.namespace ?? RETIRE_NAMESPACE;
  const hash = opts.hash ?? "sha512";
  const data = signedData(Buffer.from(message, "utf8"), namespace, hash);
  let field: Buffer;
  if (!key.sk)
    field = Buffer.concat([sshString("ssh-ed25519"), sshString(sign(null, data, key.priv))]);
  else {
    const flags = opts.flags ?? 0x01;
    const counter = Buffer.from([0, 0, 0, 7]);
    const skData = Buffer.concat([
      createHash("sha256").update("ssh:").digest(),
      Buffer.from([flags]),
      counter,
      createHash("sha256").update(data).digest(),
    ]);
    field = Buffer.concat([
      sshString("sk-ssh-ed25519@openssh.com"),
      sshString(sign(null, skData, key.priv)),
      Buffer.from([flags]),
      counter,
    ]);
  }
  const version = Buffer.alloc(4);
  version.writeUInt32BE(1, 0);
  return armor(
    Buffer.concat([
      Buffer.from("SSHSIG", "ascii"),
      version,
      sshString(opts.embed ?? key.wire),
      sshString(namespace),
      sshString(Buffer.alloc(0)),
      sshString(hash),
      sshString(field),
    ]),
  );
}

const ANA = makeKey("ana");
const BEN = makeKey("ben");
const CAM = makeKey("cam", true);
const LIST: RetireApprover[] = [ANA, BEN, CAM].map((k) => ({ name: k.name, key: k.line }));

const TEXT: RetireText = {
  env: "staging-gcp",
  record: 17,
  recordDigest: H("e"),
  reason: "forged file list on staging, see ACA-2851",
  proposer: "ana",
  approver: "ben",
  issued: ISSUED,
};

function body(
  over: Partial<RetireText> = {},
  sig: { p?: string; a?: string } = {},
  signer?: [TestKey, TestKey],
) {
  const t = { ...TEXT, ...over };
  const [pk, ak] = signer ?? [ANA, BEN];
  const text = retireText(t);
  return {
    env: t.env,
    record: t.record,
    recordDigest: t.recordDigest,
    reason: t.reason,
    issued: t.issued,
    proposer: { name: t.proposer, signature: sig.p ?? sshsig(text, pk) },
    approver: { name: t.approver, signature: sig.a ?? sshsig(text, ak) },
  };
}

/** A fake store with the table's rules: one retire per record, bound to an existing record of the environment. */
function fakeStore(records: { id: number; env: string; digest: string }[]) {
  const rows: (NewRetire & { id: number })[] = [];
  const append = async (r: NewRetire): Promise<RetireAppend> => {
    if (!records.some((x) => x.id === r.record && x.env === r.env && x.digest === r.recordDigest)) {
      const dup = rows.find((x) => x.record === r.record && x.env === r.env);
      return dup ? { kind: "duplicate", id: dup.id } : { kind: "no_record" };
    }
    const dup = rows.find((x) => x.record === r.record);
    if (dup) return { kind: "duplicate", id: dup.id };
    rows.push({ ...r, id: rows.length + 1 });
    return { kind: "inserted", id: rows.length };
  };
  return { rows, append };
}

function deps(over: Partial<RetireDeps> = {}, text: () => string = () => JSON.stringify(body())) {
  const audits: RetireAuditLine[] = [];
  const calls = { admit: 0, body: 0, append: 0 };
  const store = fakeStore([{ id: 17, env: "staging-gcp", digest: H("e") }]);
  const d: RetireDeps = {
    header: TOKEN,
    configured: TOKEN,
    admit: async () => {
      calls.admit++;
      return true;
    },
    readBody: async () => {
      calls.body++;
      return { ok: true, text: text() };
    },
    running: { env: "staging-gcp", revision: SHA, deployId: "deploy-9" },
    now: () => NOW,
    approvers: LIST,
    append: async (r) => {
      calls.append++;
      return store.append(r);
    },
    audit: (l) => audits.push(l),
    ...over,
  };
  return { d, audits, calls, store };
}

// ---- the signed text --------------------------------------------------------------------------------------------------

describe("the signed text (ci/scripts/migration-retire.test.mjs pins the same vector)", () => {
  it("is one `key: value` per line in a fixed order with a final newline", () => {
    const vector = retireText({
      env: "staging-gcp",
      record: 17,
      recordDigest: H("e"),
      reason: "forged file list for staging test vector",
      proposer: "vector-proposer",
      approver: "vector-approver",
      issued: "2026-11-29T16:20:00Z",
    });
    expect(vector.split("\n")[0]).toBe(RETIRE_HEADER);
    expect(vector.endsWith("\n")).toBe(true);
    expect(createHash("sha256").update(vector).digest("hex")).toBe(
      "e7815ab2780a79e7b3d0071d3ae72150d06eb5b974d2739aead9f8cc985f692b",
    );
  });
});

// ---- SSH signatures ---------------------------------------------------------------------------------------------------

describe("SSH signatures", () => {
  // Made with OpenSSH `ssh-keygen -Y sign -n deploy-retire@academorix.com` on box 1 over the vector above; the private
  // keys were deleted at once. Public keys and signatures only: neither is a secret.
  const vectorText = retireText({
    env: "staging-gcp",
    record: 17,
    recordDigest: H("e"),
    reason: "forged file list for staging test vector",
    proposer: "vector-proposer",
    approver: "vector-approver",
    issued: "2026-11-29T16:20:00Z",
  });
  const vectorProposer = parsePublicKeyLine(
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIp+RYOjB33x1wj60Q6C+OiqIjloSdhSuhZjF0Y5G5jl vector-proposer",
  );
  const vectorApprover = parsePublicKeyLine(
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIO/kTJ8yPtTHwM1sbmSlYgRdNXkNLG0mZAvJbDCkgQh5 vector-approver",
  );
  const proposerSig = [
    "-----BEGIN SSH SIGNATURE-----",
    "U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgin5Fg6MHffHXCPrRDoL46KoiOW",
    "hJ2FK6FmMXRjkbmOUAAAAcZGVwbG95LXJldGlyZUBhY2FkZW1vcml4LmNvbQAAAAAAAAAG",
    "c2hhNTEyAAAAUwAAAAtzc2gtZWQyNTUxOQAAAEA42ziuy6AmUXic6b14gz71jTmn5YiKfY",
    "ymXq/e2cbi6TCDzUX1seQ6exEqVm5KEvX8SG57TG0vn6NORG0sF6QB",
    "-----END SSH SIGNATURE-----",
  ].join("\n");
  const approverSig = [
    "-----BEGIN SSH SIGNATURE-----",
    "U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAg7+RMnzI+1MfAzWxuZKViBF01eQ",
    "0sbSZkC8lsMKSBCHkAAAAcZGVwbG95LXJldGlyZUBhY2FkZW1vcml4LmNvbQAAAAAAAAAG",
    "c2hhNTEyAAAAUwAAAAtzc2gtZWQyNTUxOQAAAEDcEh+B7MdPRzoyIw8jp/rYvXzuYBvr7z",
    "GScE4EZTr42G11GoB9LtCHUW2PtcjzKHjhh+sPxwBTh7saCqM53SoM",
    "-----END SSH SIGNATURE-----",
  ].join("\n");

  it("verifies OpenSSH's own signatures, each only under its own key", () => {
    if (vectorProposer === null || vectorApprover === null)
      throw new Error("vector keys must parse");
    expect(vectorProposer.fingerprint).toBe(fingerprintOf(vectorProposer.wire));
    expect(verifySshSignature(vectorText, proposerSig, vectorProposer)).toBe(true);
    expect(verifySshSignature(vectorText, approverSig, vectorApprover)).toBe(true);
    // Swapped: each signature embeds its signer's key, so it never verifies under the other person's.
    expect(verifySshSignature(vectorText, proposerSig, vectorApprover)).toBe(false);
    expect(verifySshSignature(vectorText, approverSig, vectorProposer)).toBe(false);
    // One changed character of the text, or another namespace: no.
    expect(
      verifySshSignature(
        vectorText.replace("record: 17", "record: 18"),
        proposerSig,
        vectorProposer,
      ),
    ).toBe(false);
    expect(verifySshSignature(vectorText, proposerSig, vectorProposer, "git")).toBe(false);
  });

  it("refuses a signature whose embedded key is not the listed one, another namespace, or a malformed blob", () => {
    const text = retireText(TEXT);
    // Signed by ana, but claiming to embed ben's key: refused (the key must be the listed one AND sign).
    expect(verifySshSignature(text, sshsig(text, ANA, { embed: BEN.wire }), keyOf(BEN))).toBe(
      false,
    );
    expect(verifySshSignature(text, sshsig(text, ANA, { namespace: "file" }), keyOf(ANA))).toBe(
      false,
    );
    expect(verifySshSignature(text, sshsig(text, ANA, { hash: "sha256" }), keyOf(ANA))).toBe(true);
    expect(
      parseArmoredSignature(
        "-----BEGIN SSH SIGNATURE-----\nnot base64!\n-----END SSH SIGNATURE-----",
      ),
    ).toBeNull();
    expect(parseArmoredSignature("")).toBeNull();
    expect(parseArmoredSignature("x".repeat(5_000))).toBeNull();
  });

  it("a hardware key (sk-ssh-ed25519) verifies only with the user-presence flag", () => {
    const text = retireText(TEXT);
    expect(verifySshSignature(text, sshsig(text, CAM), keyOf(CAM))).toBe(true);
    expect(verifySshSignature(text, sshsig(text, CAM, { flags: 0x00 }), keyOf(CAM))).toBe(false);
  });

  it("public key lines: only ssh-ed25519 and sk-ssh-ed25519, strict base64, type matching the blob", () => {
    expect(parsePublicKeyLine(ANA.line)?.type).toBe("ssh-ed25519");
    expect(parsePublicKeyLine(CAM.line)?.application).toBe("ssh:");
    expect(parsePublicKeyLine(`ssh-rsa ${ANA.wire.toString("base64")}`)).toBeNull();
    expect(
      parsePublicKeyLine(`sk-ssh-ed25519@openssh.com ${ANA.wire.toString("base64")}`),
    ).toBeNull();
    expect(parsePublicKeyLine("ssh-ed25519 AAAA")).toBeNull();
    expect(parsePublicKeyLine("")).toBeNull();
  });
});

function keyOf(k: TestKey) {
  const key = parsePublicKeyLine(k.line);
  if (key === null) throw new Error(`test key ${k.name} must parse`);
  return key;
}

// ---- the approver list ------------------------------------------------------------------------------------------------

describe("the approver list", () => {
  it("this release's list is usable: handles, accepted public keys, every name and key once, no private key", () => {
    expect(approverTable(RETIRE_APPROVERS).ok).toBe(true);
    const src = readFileSync(join(here, "deploy-retire-approvers.ts"), "utf8");
    expect(src).not.toMatch(/PRIVATE KEY|BEGIN OPENSSH/);
  });

  it("one person, one entry: a name or a key listed twice makes the whole list unusable", () => {
    expect(approverTable(LIST).ok).toBe(true);
    expect(approverTable([...LIST, { name: "ana", key: makeKey("x").line }]).ok).toBe(false);
    expect(approverTable([...LIST, { name: "dan", key: ANA.line }]).ok).toBe(false);
    expect(approverTable([{ name: "Ana", key: ANA.line }]).ok).toBe(false);
    expect(approverTable([{ name: "ana", key: "ssh-rsa AAAA" }]).ok).toBe(false);
  });
});

// ---- the body ---------------------------------------------------------------------------------------------------------

describe("the body", () => {
  it("accepts exactly { env, record, recordDigest, reason, issued, proposer, approver }", () => {
    expect(parseRetire(body()).ok).toBe(true);
  });

  it("refuses anything else", () => {
    const b = body();
    for (const bad of [
      null,
      [],
      { ...b, extra: 1 },
      { ...b, env: "Staging" },
      { ...b, record: 0 },
      { ...b, record: "17" },
      { ...b, record: 1.5 },
      { ...b, recordDigest: H("E") },
      { ...b, reason: "short" },
      { ...b, reason: "two\nlines of reason text" },
      { ...b, reason: " leading space reason" },
      { ...b, reason: "non-ascii reason café text" },
      { ...b, reason: "x".repeat(501) },
      { ...b, issued: "2026-11-30 11:00:00" },
      { ...b, issued: "2026-02-30T11:00:00Z" },
      { ...b, proposer: { name: "ana" } },
      { ...b, proposer: { name: "ana", signature: "", extra: 1 } },
      { ...b, approver: { name: "B", signature: "x" } },
      { ...b, approver: { name: "ben", signature: "x".repeat(5_000) } },
    ])
      expect(parseRetire(bad).ok).toBe(false);
  });
});

// ---- the endpoint -----------------------------------------------------------------------------------------------------

describe("POST: the token, before anything is read or written", () => {
  it("unset or short secret, missing, empty, repeated or wrong token: the identical 404; body and store untouched", async () => {
    const answers: unknown[] = [];
    for (const over of [
      { configured: undefined },
      { configured: "short" },
      { header: undefined },
      { header: "" },
      { header: [TOKEN, TOKEN] },
      { header: OTHER },
    ]) {
      const r = deps(over);
      const answer = await serveRecordRetire(r.d);
      answers.push(answer);
      expect(answer).toEqual({ status: 404, body: { code: "not_found", message: "not found" } });
      expect(r.calls.body).toBe(0);
      expect(r.calls.append).toBe(0);
      expect(r.audits.map((a) => [a.outcome, a.record, a.proposer, a.approver])).toEqual([
        ["refused", null, null, null],
      ]);
      expect(JSON.stringify(r.audits)).not.toContain(TOKEN);
    }
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  it("over the per-address limit: 429 before the token is compared; nothing read", async () => {
    const r = deps({ admit: async () => false, header: OTHER });
    const answer = await serveRecordRetire(r.d);
    expect(answer.status).toBe(429);
    expect(r.calls.body).toBe(0);
    expect(r.calls.append).toBe(0);
  });
});

describe("POST: two different people, each really checked", () => {
  it("self-approval (one name as proposer and approver) is refused before any signature is read", async () => {
    const r = deps({}, () =>
      JSON.stringify(body({ approver: "ana" }, { p: "not a signature", a: "not a signature" })),
    );
    const answer = await serveRecordRetire(r.d);
    expect(answer.status).toBe(403);
    expect(r.audits.map((a) => a.reason)).toEqual(["self_approval"]);
    expect(r.calls.append).toBe(0);
  });

  it("one person signing for both names is refused: the approver's signature must be the approver's key", async () => {
    const r = deps({}, () => JSON.stringify(body({}, {}, [ANA, ANA])));
    const answer = await serveRecordRetire(r.d);
    expect(answer).toEqual({
      status: 403,
      body: {
        code: "permission_denied",
        message: "the approver's signature does not verify for this retire",
      },
    });
    expect(r.calls.append).toBe(0);
    expect(r.audits.map((a) => [a.reason, a.proposer, a.approver])).toEqual([
      ["bad_signature", null, null],
    ]);
  });

  it("one key listed under two names cannot approve itself: the list is refused whole", async () => {
    const twin: RetireApprover[] = [
      { name: "ana", key: ANA.line },
      { name: "ana-alt", key: ANA.line },
    ];
    const r = deps({ approvers: twin }, () =>
      JSON.stringify(body({ approver: "ana-alt" }, {}, [ANA, ANA])),
    );
    expect((await serveRecordRetire(r.d)).status).toBe(403);
    expect(r.audits.map((a) => a.reason)).toEqual(["approvers_invalid"]);
    expect(r.calls.append).toBe(0);
  });

  it("a name that is not on the list, or an empty list, signs nothing", async () => {
    const cases: [Partial<RetireText>, RetireApprover[]][] = [
      [{ approver: "eve" }, LIST],
      [{}, []],
      [{}, [{ name: "ana", key: ANA.line }]],
    ];
    for (const [over, approvers] of cases) {
      const r = deps({ approvers }, () => JSON.stringify(body(over)));
      expect((await serveRecordRetire(r.d)).status).toBe(403);
      expect(r.audits.map((a) => a.reason)).toEqual(["unknown_person"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("signatures bind the exact retire: signed for another record, environment, reason or digest, they fail", async () => {
    for (const changed of [
      { record: 18 },
      { env: "production-gcp" },
      { reason: "a different reason entirely" },
      { recordDigest: H("f") },
      { issued: "2026-11-30T11:00:01Z" },
    ]) {
      const signedFor = retireText({ ...TEXT, ...changed });
      const r = deps({}, () =>
        JSON.stringify(body({}, { p: sshsig(signedFor, ANA), a: sshsig(signedFor, BEN) })),
      );
      expect((await serveRecordRetire(r.d)).status).toBe(403);
      expect(r.audits.map((a) => a.reason)).toEqual(["bad_signature"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("another environment: 409; an issue time over 72 hours old or in the future: 400; nothing written", async () => {
    const env = deps({}, () => JSON.stringify(body({ env: "production-gcp" })));
    expect((await serveRecordRetire(env.d)).status).toBe(409);
    for (const issued of ["2026-11-27T11:59:59Z", "2026-11-30T12:05:01Z"]) {
      const r = deps({}, () => JSON.stringify(body({ issued })));
      expect((await serveRecordRetire(r.d)).status).toBe(400);
      expect(r.audits.map((a) => a.reason)).toEqual(["expired"]);
      expect(r.calls.append).toBe(0);
    }
  });

  it("a malformed or oversized body: 400 / 413, nothing written", async () => {
    const big = deps({ readBody: async () => ({ ok: false, reason: "too_large" }) });
    expect((await serveRecordRetire(big.d)).status).toBe(413);
    const junk = deps({}, () => "{");
    expect((await serveRecordRetire(junk.d)).status).toBe(400);
    expect(big.calls.append + junk.calls.append).toBe(0);
  });
});

describe("POST: retired, once, bound to a record of this environment", () => {
  it("retired: both fingerprints and signatures stored; the audit names both people and never the token", async () => {
    const r = deps();
    const answer = await serveRecordRetire(r.d);
    expect(answer).toEqual({ status: 200, body: { retired: true, id: 1, record: 17 } });
    const row = r.store.rows[0];
    expect(row?.proposerKey).toBe(keyOf(ANA).fingerprint);
    expect(row?.approverKey).toBe(keyOf(BEN).fingerprint);
    expect(row?.proposer).toBe("ana");
    expect(row?.approver).toBe("ben");
    expect(r.audits).toEqual([
      {
        audit: RETIRE_EVENT,
        outcome: "retired",
        reason: null,
        id: 1,
        record: 17,
        proposer: "ana",
        approver: "ben",
        revision: SHA,
      },
    ]);
    expect(JSON.stringify([r.audits, answer])).not.toContain(TOKEN);
    expect(JSON.stringify(r.audits)).not.toContain("SSH SIGNATURE");
  });

  it("a hardware-key approver works like any other", async () => {
    const r = deps({}, () => JSON.stringify(body({ approver: "cam" }, {}, [ANA, CAM])));
    expect((await serveRecordRetire(r.d)).status).toBe(200);
  });

  it("one retire per record: a replay (or a second retire) appends nothing and answers the first", async () => {
    const r = deps();
    await serveRecordRetire(r.d);
    const again = await serveRecordRetire(r.d);
    expect(again).toEqual({ status: 200, body: { retired: false, id: 1, record: 17 } });
    expect(r.store.rows).toHaveLength(1);
    expect(r.audits.map((a) => a.outcome)).toEqual(["retired", "duplicate"]);
  });

  it("a record this environment does not hold with that digest: 409, nothing written", async () => {
    for (const over of [{ record: 99 }, { recordDigest: H("a") }]) {
      const r = deps({}, () => JSON.stringify(body(over)));
      expect((await serveRecordRetire(r.d)).status).toBe(409);
      expect(r.store.rows).toHaveLength(0);
      expect(r.audits.map((a) => a.reason)).toEqual(["no_record"]);
    }
  });
});

// ---- wiring: one append-only route, the shared token, the SQL only in the store ----------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts")) out.push(p);
  }
  return out;
}
const rel = (f: string) => relative(services, f).split("\\").join("/");

describe("wiring", () => {
  const guardSrc = readFileSync(join(here, "deploy-guard.ts"), "utf8");
  const storeSrc = readFileSync(join(here, "deploy-ledger-store.ts"), "utf8");
  const rulesSrc = readFileSync(join(here, "deploy-retire.ts"), "utf8");
  const migration = readFileSync(join(here, "migrations", "5_deploy_roll_retires.up.sql"), "utf8");

  it("the retire list has one route, POST /internal/deploy/retires: token-only, sensitive, no change or removal", () => {
    const decls = [...guardSrc.matchAll(/api\.raw\(\s*\{([^}]*)\}/g)].map((m) => m[1] ?? "");
    const retires = decls.filter((d) => d.includes('path: "/internal/deploy/retires"'));
    expect(retires).toHaveLength(1);
    const d = retires[0] ?? "";
    expect(d).toMatch(/method: "POST"/);
    expect(d).toMatch(/expose: true/);
    expect(d).toMatch(/auth: false/);
    expect(d).toMatch(/sensitive: true/);
    expect(guardSrc).not.toMatch(/method: "(PUT|PATCH|DELETE)"/);
    const elsewhere = walk(services)
      .filter((f) => !f.endsWith(".test.ts") && !f.endsWith("deploy-guard.ts"))
      .filter((f) => /\/internal\/deploy\/retires/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(elsewhere).toEqual(["platform/config/deploy-retire.ts"]);
  });

  it("the route goes through the shared token check, this release's approver list and the server's own build", () => {
    expect(guardSrc).toMatch(
      /serveRecordRetire\(\{\s*header: req\.headers\[DEPLOY_GUARD_HEADER\],\s*configured: configuredToken\(\),/,
    );
    expect(guardSrc).toMatch(/approvers: RETIRE_APPROVERS,/);
    expect(guardSrc).toMatch(/running: runningBuild\(\),\s*now: \(\) => Date\.now\(\),/);
    const serve = rulesSrc.slice(rulesSrc.indexOf("export async function serveRecordRetire("));
    expect(serve.indexOf("await tokenRefusal(d)")).toBeLessThan(
      serve.indexOf("await d.readBody()"),
    );
    // Self-approval is refused before the list or a signature is looked at; both signatures before the store.
    expect(serve.indexOf("s.proposer === s.approver")).toBeLessThan(
      serve.indexOf("approverTable("),
    );
    expect(serve.indexOf("s.approverSignature, approverKey")).toBeLessThan(
      serve.indexOf("await d.append("),
    );
  });

  it("the store binds a retire to an existing record of the environment and never changes or removes a row", () => {
    expect(storeSrc).not.toMatch(/\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b|\bDROP\b|\bALTER\b/);
    const append = storeSrc.slice(storeSrc.indexOf("export async function appendRetire("));
    expect(append).toMatch(/inLedgerTx\("retire"/);
    expect(append).toMatch(
      /FROM deploy_rolls d\s+WHERE d\.id = \$\{r\.record\} AND d\.env = \$\{r\.env\} AND d\.digest = \$\{r\.recordDigest\}/,
    );
    expect(append).toMatch(/ON CONFLICT \(record_id\) DO NOTHING/);
  });

  it("migration 5: append-only for everyone, RLS enabled and forced, two people per retire, one retire per record", () => {
    expect(migration).toContain("ALTER TABLE deploy_roll_retires ENABLE ROW LEVEL SECURITY;");
    expect(migration).toContain("ALTER TABLE deploy_roll_retires FORCE ROW LEVEL SECURITY;");
    expect(migration).toMatch(/BEFORE UPDATE OR DELETE ON deploy_roll_retires\b/);
    expect(migration).toMatch(/BEFORE TRUNCATE ON deploy_roll_retires\b/);
    const policies = [...migration.matchAll(/CREATE POLICY \w+ ON (\w+) FOR (\w+)/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    );
    // No policy admits a change or a removal, and the retire mode may read records but insert none.
    expect(policies.sort()).toEqual([
      "deploy_roll_retires:INSERT",
      "deploy_roll_retires:SELECT",
      "deploy_rolls:SELECT",
    ]);
    expect(migration).toMatch(
      /deploy_roll_retires_append ON deploy_roll_retires FOR INSERT\s+WITH CHECK \(current_setting\('app\.deploy_ledger', true\) = 'retire'\)/,
    );
    expect(migration).toContain(
      "CONSTRAINT deploy_roll_retires_two_people CHECK (proposer <> approver AND proposer_key <> approver_key)",
    );
    expect(migration).toContain("CONSTRAINT deploy_roll_retires_one_per_record UNIQUE (record_id)");
    expect(migration).not.toMatch(/tenant_id|INSERT INTO/);
    // The number is explained: the next free one above both branches that want config 4.
    expect(migration).toMatch(/5 is the next free number above both/);
  });

  it("migration 4 is never edited for the retire list (old migrations never change)", () => {
    const four = readFileSync(join(here, "migrations", "4_deploy_roll_ledger.up.sql"), "utf8");
    expect(four).not.toMatch(/retire/);
    expect(createHash("sha256").update(four).digest("hex")).toBe(FOUR_SHA256);
  });
});

/** The SHA-256 of migration 4 as round 3 landed it (f5efb14b27). */
const FOUR_SHA256 = "26eca7953b3027a67412af938b344effc0cf528551e7a5507fe5e411b1f8fa2c";
