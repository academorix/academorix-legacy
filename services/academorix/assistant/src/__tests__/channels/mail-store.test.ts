import { describe, expect, it } from "vitest";

import {
  imdsCredentials,
  parseListObjects,
  s3MailStore,
} from "../../modules/ai_consent/functions/channels/mail-store";

/*
 * ACA-3137 — the inbound-mail bucket client: ListObjectsV2 read, every request signed for S3 in
 * the configured self-host region (whichever it is; no default) with the instance role's session token, a missing object is null, a delete of a
 * missing one is fine, and the instance role's keys come from IMDSv2 (token first) and are cached.
 * A fake fetch; nothing leaves the test.
 */

const NOW = Date.parse("2026-12-02T10:00:00Z");

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
}

function fakeFetch(answer: (req: Seen) => Response): { f: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const req: Seen = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: { ...(init?.headers as Record<string, string> | undefined) },
    };
    seen.push(req);
    return answer(req);
  }) as typeof fetch;
  return { f, seen };
}

const creds = async () => ({
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
  sessionToken: "session-token-1",
  expiresAt: NOW + 3_600_000,
});

const LIST = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult><Name>b</Name><Prefix>inbound/</Prefix>
<Contents><Key>inbound/abc&amp;1</Key><LastModified>2026-12-02T09:59:00.000Z</LastModified><Size>1234</Size></Contents>
<Contents><Key>inbound/def</Key><LastModified>2026-12-02T09:58:00.000Z</LastModified><Size>99</Size></Contents>
</ListBucketResult>`;

describe("parseListObjects", () => {
  it("reads keys (XML entities decoded), sizes and LastModified", () => {
    expect(parseListObjects(LIST)).toEqual([
      { key: "inbound/abc&1", size: 1234, lastModified: Date.parse("2026-12-02T09:59:00.000Z") },
      { key: "inbound/def", size: 99, lastModified: Date.parse("2026-12-02T09:58:00.000Z") },
    ]);
    expect(parseListObjects("<ListBucketResult></ListBucketResult>")).toEqual([]);
  });
});

describe("s3MailStore", () => {
  it("lists the prefix on the configured region's endpoint, signed for it with the session token", async () => {
    for (const region of ["me-central-1", "me-south-1", "eu-south-1", "eu-west-3"]) {
      const { f, seen } = fakeFetch(() => new Response(LIST, { status: 200 }));
      const store = s3MailStore({
        bucket: "mail-bucket",
        region,
        fetch: f,
        credentials: creds,
        now: () => NOW,
      });
      const refs = await store.list("inbound/", 20);
      expect(refs.map((r) => r.key)).toEqual(["inbound/abc&1", "inbound/def"]);
      const [req] = seen;
      expect(req?.url).toBe(
        `https://mail-bucket.s3.${region}.amazonaws.com/?list-type=2&max-keys=20&prefix=inbound%2F`,
      );
      expect(req?.headers["x-amz-security-token"]).toBe("session-token-1");
      expect(req?.headers.authorization).toMatch(
        new RegExp(
          `^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261202/${region}/s3/aws4_request,SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,Signature=[0-9a-f]{64}$`,
        ),
      );
    }
  });

  it("refuses a region that is not a region name (nothing is called)", () => {
    const { f, seen } = fakeFetch(() => new Response(LIST, { status: 200 }));
    for (const region of ["", "evil.example/x", "eu-south-1.attacker"])
      expect(() =>
        s3MailStore({ bucket: "mail-bucket", region, fetch: f, credentials: creds }),
      ).toThrow("mail store region");
    expect(seen).toEqual([]);
  });

  it("gets bytes, answers null for a missing object, deletes (a missing one too), refuses errors", async () => {
    const { f, seen } = fakeFetch((req) => {
      if (req.url.endsWith("/inbound/gone")) return new Response("", { status: 404 });
      if (req.url.endsWith("/inbound/boom"))
        return new Response("<Code>AccessDenied</Code>", { status: 403 });
      if (req.method === "DELETE") return new Response(null, { status: 204 });
      return new Response("From: a@b.example\r\n\r\nhi", { status: 200 });
    });
    const store = s3MailStore({
      bucket: "mail-bucket",
      region: "eu-south-1",
      fetch: f,
      credentials: creds,
      now: () => NOW,
    });
    expect(Buffer.from((await store.get("inbound/abc")) ?? []).toString()).toContain("hi");
    expect(await store.get("inbound/gone")).toBeNull();
    await store.remove("inbound/abc");
    await store.remove("inbound/gone");
    await expect(store.get("inbound/boom")).rejects.toThrow("s3 get 403");
    await expect(store.remove("inbound/boom")).rejects.toThrow("s3 delete 403");
    expect(seen.filter((r) => r.method === "DELETE").map((r) => r.url)).toEqual([
      "https://mail-bucket.s3.eu-south-1.amazonaws.com/inbound/abc",
      "https://mail-bucket.s3.eu-south-1.amazonaws.com/inbound/gone",
      "https://mail-bucket.s3.eu-south-1.amazonaws.com/inbound/boom",
    ]);
  });
});

describe("imdsCredentials", () => {
  it("asks for an IMDSv2 token first, then the role's keys, and caches them until near expiry", async () => {
    let now = NOW;
    const { f, seen } = fakeFetch((req) => {
      if (req.method === "PUT") return new Response("imds-token", { status: 200 });
      if (req.url.endsWith("/security-credentials/")) return new Response("HostRole-abc\n");
      return Response.json({
        AccessKeyId: "ASIA1",
        SecretAccessKey: "secret",
        Token: "tok",
        Expiration: new Date(NOW + 3_600_000).toISOString(),
      });
    });
    const get = imdsCredentials(f, () => now);
    const c = await get();
    expect(c).toMatchObject({ accessKeyId: "ASIA1", sessionToken: "tok" });
    expect(seen.map((r) => r.method)).toEqual(["PUT", "GET", "GET"]);
    expect(seen[1]?.headers["X-aws-ec2-metadata-token"]).toBe("imds-token");
    await get();
    expect(seen).toHaveLength(3);
    now = NOW + 3_600_000 - 60_000;
    await get();
    expect(seen).toHaveLength(6);
  });

  it("throws when the metadata service refuses (not on the self-host host)", async () => {
    const { f } = fakeFetch(() => new Response("", { status: 401 }));
    await expect(imdsCredentials(f, () => NOW)()).rejects.toThrow("imds token 401");
  });
});
