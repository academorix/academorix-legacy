import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../errors";
import {
  isUploadsUnavailable,
  putWithProgress,
  uploadFileVia,
  UploadsUnavailableError,
  UPLOADS_UNAVAILABLE_CODE,
  type FilesApi,
} from "../../platform/files";
import { HttpApiError } from "../../http/errors";

/*
 * ACA-2192: with no virus scanner the files service refuses an upload before issuing a link
 * (`files_scanning_unavailable`). Every surface recognises that refusal through
 * `isUploadsUnavailable`, from the request itself or from a link issued just before.
 */

const refusal = () =>
  new HttpApiError(
    "failed_precondition",
    "Uploads aren't available yet. You can carry on without one.",
    [],
    "failed_precondition",
    400,
    UPLOADS_UNAVAILABLE_CODE,
  );

const pdf = () => new File([new Uint8Array([1, 2, 3])], "scan.pdf", { type: "application/pdf" });

describe("isUploadsUnavailable", () => {
  it("recognises the service's refusal by its stable code, and nothing else", () => {
    expect(isUploadsUnavailable(refusal())).toBe(true);
    expect(isUploadsUnavailable(new UploadsUnavailableError())).toBe(true);
    expect(isUploadsUnavailable(new ApiError("failed_precondition", "Uploads aren't…"))).toBe(
      false,
    );
    expect(
      isUploadsUnavailable(
        new HttpApiError("unavailable", "down", [], "unavailable", 503, "rate_limited"),
      ),
    ).toBe(false);
    expect(isUploadsUnavailable(new Error("files_scanning_unavailable"))).toBe(false);
  });
});

describe("uploadFileVia without a scanner", () => {
  it("rethrows the refusal from requestUpload; nothing is PUT or completed", async () => {
    const api = {
      requestUpload: vi.fn<FilesApi["requestUpload"]>(async () => {
        throw refusal();
      }),
      completeUpload: vi.fn<FilesApi["completeUpload"]>(),
    };
    const put = vi.fn();
    const e = await uploadFileVia(api, pdf(), { purpose: "brand_logo", put }).catch((x) => x);
    expect(isUploadsUnavailable(e)).toBe(true);
    expect(put).not.toHaveBeenCalled();
    expect(api.completeUpload).not.toHaveBeenCalled();
  });
});

describe("putWithProgress", () => {
  const real = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
  afterEach(() => {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = real;
  });

  /** A fake XHR answering `status` with `body` on send. */
  function answer(status: number, body: string) {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = class {
      status = 0;
      responseText = "";
      upload = { addEventListener() {} };
      private load: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      addEventListener(t: string, f: () => void) {
        if (t === "load") this.load = f;
      }
      abort() {}
      send() {
        this.status = status;
        this.responseText = body;
        this.load?.();
      }
    };
  }

  it("turns a link refused for want of a scanner into UploadsUnavailableError", async () => {
    answer(
      503,
      JSON.stringify({
        message: "Uploads aren't available yet. You can carry on without one.",
        code: UPLOADS_UNAVAILABLE_CODE,
      }),
    );
    const e = await putWithProgress(
      "https://api.test/file-uploads/t",
      pdf(),
      "application/pdf",
      {},
    ).catch((x) => x);
    expect(e).toBeInstanceOf(UploadsUnavailableError);
    expect(isUploadsUnavailable(e)).toBe(true);
  });

  it("keeps any other 503 a plain retryable failure", async () => {
    answer(503, JSON.stringify({ message: "The upload didn't go through — try again" }));
    const e = await putWithProgress(
      "https://api.test/file-uploads/t",
      pdf(),
      "application/pdf",
      {},
    ).catch((x) => x);
    expect(isUploadsUnavailable(e)).toBe(false);
    expect((e as ApiError).code).toBe("unavailable");
  });
});
