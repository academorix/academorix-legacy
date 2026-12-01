// Academorix file contract:
// Purpose: pins the SigV4 header signature and the query-string presign against the AWS published vectors.
// Boundary: pure functions only; no network, no secret.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0045-video-worker-deployment.md

import { describe, expect, it } from "vitest";

import { canonicalQuery, presignV4 } from "../sigv4";

/*
 * Query-string SigV4 signing (presigned URLs) against the example AWS publishes in "Authenticating
 * Requests: Using Query Parameters (AWS Signature Version 4)" — made-up example keys from the AWS
 * documentation, not secrets.
 */

const EXAMPLE = {
  method: "GET",
  host: "examplebucket.s3.amazonaws.com",
  path: "/test.txt",
  amz: "20130524T000000Z",
  expiresSeconds: 86400,
  region: "us-east-1",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};

describe("presignV4", () => {
  it("reproduces the AWS published presigned-URL example", () => {
    expect(presignV4(EXAMPLE)).toBe(
      "X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("signs the caller's query parameters (sorted) and never carries the secret key", () => {
    const q = presignV4({
      ...EXAMPLE,
      method: "PUT",
      query: { uploadId: "abc/def+ghi", partNumber: "7" },
    });
    expect(q).toContain("partNumber=7&uploadId=abc%2Fdef%2Bghi");
    expect(q).not.toContain(EXAMPLE.secretAccessKey);
    expect(q).not.toContain("wJalrXUtnFEMI");
    // A different part number changes the signature.
    const other = presignV4({
      ...EXAMPLE,
      method: "PUT",
      query: { uploadId: "abc/def+ghi", partNumber: "8" },
    });
    expect(other.split("X-Amz-Signature=")[1]).not.toBe(q.split("X-Amz-Signature=")[1]);
  });

  it("can sign the Content-Length too, so a link takes only a body of that size", () => {
    const base = { ...EXAMPLE, method: "PUT", query: { uploadId: "u", partNumber: "1" } };
    const withLength = presignV4({ ...base, contentLength: 100 });
    expect(withLength).toContain("X-Amz-SignedHeaders=content-length%3Bhost");
    // Another length or none gives another signature; the host-only form is unchanged.
    const sig = (q: string) => q.split("X-Amz-Signature=")[1];
    expect(sig(presignV4({ ...base, contentLength: 101 }))).not.toBe(sig(withLength));
    expect(sig(presignV4(base))).not.toBe(sig(withLength));
    expect(presignV4(base)).toContain("X-Amz-SignedHeaders=host&");
  });

  it("refuses a lifetime outside 1 second to 7 days", () => {
    for (const bad of [0, -1, 604801, 1.5, Number.NaN])
      expect(() => presignV4({ ...EXAMPLE, expiresSeconds: bad })).toThrow(/expiresSeconds/);
    expect(() => presignV4({ ...EXAMPLE, expiresSeconds: 604800 })).not.toThrow();
  });
});

describe("canonicalQuery", () => {
  it("encodes per RFC 3986 and sorts by encoded name", () => {
    expect(canonicalQuery({ uploads: "", prefix: "a b/c!", "max-uploads": "1000" })).toBe(
      "max-uploads=1000&prefix=a%20b%2Fc%21&uploads=",
    );
  });
});
