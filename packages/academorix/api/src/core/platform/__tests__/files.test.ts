import { MATCH_NOTE_PURPOSE } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../../errors";
import {
  checkUploadFile,
  fileStatusVia,
  isUploadAborted,
  mimeAccepted,
  mimeOf,
  pollFileStatusVia,
  sha256Hex,
  uploadFileVia,
  UPLOAD_MAX_BYTES,
  UPLOAD_PURPOSES,
  type FilesApi,
  type StoredFileView,
} from "../files";

const stored = (over: Partial<StoredFileView> = {}): StoredFileView => ({
  id: "file_1",
  name: "scan.pdf",
  mime: "application/pdf",
  sizeBytes: 3,
  sha256: null,
  storage: "object",
  url: null,
  uploadedBy: "usr_1",
  uploadedAt: "2026-10-04T00:00:00.000Z",
  status: "pending",
  purpose: "document",
  ...over,
});

const pdf = () => new File([new Uint8Array([1, 2, 3])], "scan.pdf", { type: "application/pdf" });

function fakeApi() {
  return {
    requestUpload: vi.fn<FilesApi["requestUpload"]>(async () => ({
      file: stored(),
      uploadUrl: "https://bucket.test/signed",
      expiresAt: "2026-10-04T00:15:00.000Z",
    })),
    completeUpload: vi.fn<FilesApi["completeUpload"]>(async () => stored({ status: "scanning" })),
  };
}

describe("checkUploadFile", () => {
  it("accepts a PDF under the limit", () => {
    expect(checkUploadFile({ name: "a.pdf", type: "application/pdf", size: 10 })).toBeNull();
  });
  it("refuses type, size, empty and bad names", () => {
    expect(checkUploadFile({ name: "a.exe", type: "application/x-msdownload", size: 1 })).toBe(
      "type",
    );
    expect(
      checkUploadFile({ name: "a.pdf", type: "application/pdf", size: UPLOAD_MAX_BYTES + 1 }),
    ).toBe("size");
    expect(checkUploadFile({ name: "a.pdf", type: "application/pdf", size: 0 })).toBe("empty");
    expect(checkUploadFile({ name: "a/b.pdf", type: "application/pdf", size: 1 })).toBe("name");
  });
  it("applies a narrower accept list and size, never a wider one", () => {
    const img = { accept: ["image/*"] };
    expect(checkUploadFile({ name: "a.pdf", type: "application/pdf", size: 1 }, img)).toBe("type");
    expect(checkUploadFile({ name: "a.png", type: "image/png", size: 1 }, img)).toBeNull();
    expect(
      checkUploadFile({ name: "a.png", type: "image/png", size: 2048 }, { maxSizeBytes: 1024 }),
    ).toBe("size");
    expect(
      checkUploadFile(
        { name: "a.png", type: "image/png", size: UPLOAD_MAX_BYTES + 1 },
        { maxSizeBytes: UPLOAD_MAX_BYTES * 2 },
      ),
    ).toBe("size");
  });
});

describe("SVG (academy logo slots only)", () => {
  const svg = { name: "crest.svg", type: "image/svg+xml", size: 2048 };

  it("is a wrong type unless the slot allows it", () => {
    expect(checkUploadFile(svg)).toBe("type");
    expect(checkUploadFile(svg, { accept: ["image/*"] })).toBe("type");
    expect(checkUploadFile(svg, { allowSvg: true })).toBeNull();
    // Named by extension when the browser gives no type.
    expect(checkUploadFile({ ...svg, type: "" }, { allowSvg: true })).toBeNull();
  });

  it("is capped at 512 KB and still honours the slot's accept list", () => {
    expect(checkUploadFile({ ...svg, size: 512 * 1024 + 1 }, { allowSvg: true })).toBe("size");
    expect(checkUploadFile(svg, { allowSvg: true, accept: ["image/png"] })).toBe("type");
  });

  it("uploadFileVia refuses it for any purpose but the academy logo", async () => {
    const file = Object.assign(new Blob(["<svg/>"], { type: "image/svg+xml" }), {
      name: "crest.svg",
    });
    const api = {
      requestUpload: () => Promise.reject(new Error("must not be called")),
      completeUpload: () => Promise.reject(new Error("must not be called")),
    };
    for (const opts of [
      { purpose: "brand_logo" as const },
      { purpose: "document" as const, allowSvg: true },
    ])
      await expect(
        uploadFileVia(api, file, { ...opts, hash: () => Promise.resolve(null) }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("a match's spoken note (ACA-1430)", () => {
  const recording = () =>
    Object.assign(new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mp4" }), {
      name: "match note.m4a",
    });

  it("is an upload purpose of the service, as the domain names it", () => {
    expect(UPLOAD_PURPOSES).toContain(MATCH_NOTE_PURPOSE);
  });

  it("goes up as a voice recording with its length, like a message's voice note", async () => {
    const api = fakeApi();
    await uploadFileVia(api, recording(), {
      purpose: "match_note",
      durationSeconds: 42,
      put: vi.fn(async () => undefined),
      hash: () => Promise.resolve(null),
    });
    expect(api.requestUpload).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "match_note", mime: "audio/mp4", durationSeconds: 42 }),
    );
  });

  it("is refused without its length or past five minutes, before any request", async () => {
    const api = {
      requestUpload: () => Promise.reject(new Error("must not be called")),
      completeUpload: () => Promise.reject(new Error("must not be called")),
    };
    for (const durationSeconds of [undefined, 0, 301])
      await expect(
        uploadFileVia(api, recording(), {
          purpose: "match_note",
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
          hash: () => Promise.resolve(null),
        }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("is not for a document: a recording of another purpose still needs the message rules", async () => {
    const api = {
      requestUpload: () => Promise.reject(new Error("must not be called")),
      completeUpload: () => Promise.reject(new Error("must not be called")),
    };
    await expect(
      uploadFileVia(api, recording(), {
        purpose: "document",
        durationSeconds: 42,
        hash: () => Promise.resolve(null),
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("mime helpers", () => {
  it("falls back to the extension when the browser leaves the type blank (HEIC)", () => {
    expect(mimeOf({ name: "IMG_1.HEIC", type: "" })).toBe("image/heic");
    expect(mimeOf({ name: "x.bin", type: "" })).toBe("application/octet-stream");
  });
  it("matches wildcards", () => {
    expect(mimeAccepted("image/png", ["image/*"])).toBe(true);
    expect(mimeAccepted("application/pdf", ["image/*"])).toBe(false);
    expect(mimeAccepted("application/pdf", [])).toBe(true);
  });
});

describe("sha256Hex", () => {
  it("hashes with Web Crypto", async () => {
    expect(await sha256Hex(new Blob(["abc"]))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("uploadFileVia", () => {
  it("a reused identical upload is not sent or confirmed again (M11)", async () => {
    const api = fakeApi();
    api.requestUpload.mockResolvedValueOnce({
      file: stored({ status: "clean" }),
      uploadUrl: null,
      expiresAt: "2026-10-04T00:00:00.000Z",
      reused: true,
    });
    const put = vi.fn();
    const progress: number[] = [];
    const ref = await uploadFileVia(api, pdf(), {
      purpose: "document",
      put,
      onProgress: (f) => progress.push(f),
    });
    expect(put).not.toHaveBeenCalled();
    expect(api.completeUpload).not.toHaveBeenCalled();
    expect(ref.status).toBe("clean");
    expect(progress).toEqual([1]);
  });
  it("requests, puts with progress, completes — keys suffixed per step", async () => {
    const api = fakeApi();
    const put = vi.fn(
      async (_u: string, _b: Blob, _m: string, o: { onProgress?: (f: number) => void }) => {
        o.onProgress?.(0.5);
        o.onProgress?.(1);
      },
    );
    const progress: number[] = [];
    const ref = await uploadFileVia(api, pdf(), {
      purpose: "document",
      idempotencyKey: "k1",
      put,
      onProgress: (f) => progress.push(f),
    });
    expect(api.requestUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: "k1.upload",
        purpose: "document",
        name: "scan.pdf",
        mime: "application/pdf",
        sizeBytes: 3,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
    expect(put).toHaveBeenCalledWith(
      "https://bucket.test/signed",
      expect.any(Blob),
      "application/pdf",
      expect.anything(),
    );
    expect(api.completeUpload).toHaveBeenCalledWith({
      idempotencyKey: "k1.complete",
      fileId: "file_1",
    });
    expect(progress).toEqual([0.5, 1]);
    expect(ref).toEqual({
      id: "file_1",
      name: "scan.pdf",
      mime: "application/pdf",
      sizeBytes: 3,
      status: "scanning",
    });
  });

  it("refuses an unsupported file before any request", async () => {
    const api = fakeApi();
    const exe = new File([new Uint8Array([1])], "a.exe", { type: "application/x-msdownload" });
    await expect(
      uploadFileVia(api, exe, { purpose: "document", put: vi.fn() }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(api.requestUpload).not.toHaveBeenCalled();
  });

  it("stops without completing when aborted during the transfer", async () => {
    const api = fakeApi();
    const ctl = new AbortController();
    const put = vi.fn(async () => {
      ctl.abort();
    });
    const err = await uploadFileVia(api, pdf(), {
      purpose: "message",
      put,
      signal: ctl.signal,
    }).catch((e: unknown) => e);
    expect(isUploadAborted(err)).toBe(true);
    expect(api.completeUpload).not.toHaveBeenCalled();
  });

  it("propagates a failed PUT and never completes", async () => {
    const api = fakeApi();
    const put = vi.fn(async () => {
      throw new ApiError("unavailable", "The upload didn't go through — try again");
    });
    await expect(uploadFileVia(api, pdf(), { purpose: "document", put })).rejects.toThrow(
      /didn't go through/,
    );
    expect(api.completeUpload).not.toHaveBeenCalled();
  });
});

describe("fileStatusVia", () => {
  it("reads the status endpoint: scanning is an answer, not an error (M10)", async () => {
    for (const status of ["scanning", "clean", "infected", "unscannable"] as const)
      expect(await fileStatusVia({ fileStatus: async () => stored({ status }) }, "file_1")).toBe(
        status,
      );
    const missing = {
      fileStatus: async () => {
        throw new ApiError("not_found", "file not found");
      },
    };
    await expect(fileStatusVia(missing, "file_1")).rejects.toThrow("file not found");
  });
});

describe("pollFileStatusVia (the engine of useFileUpload.pollStatus)", () => {
  const scanning = async () => stored({ status: "scanning" });
  it("polls until the scan settles", async () => {
    let calls = 0;
    const api = {
      fileStatus: async () => stored({ status: ++calls < 3 ? "scanning" : "clean" }),
    };
    expect(await pollFileStatusVia(api, "file_1", { delaysMs: [0, 0, 0, 0] })).toBe("clean");
    expect(calls).toBe(3);
  });
  it("keeps checking through a network blip", async () => {
    let calls = 0;
    const api = {
      fileStatus: async () => {
        if (++calls === 1) throw new TypeError("Failed to fetch");
        if (calls === 2) throw new ApiError("unavailable", "try again");
        return stored({ status: "clean" });
      },
    };
    expect(await pollFileStatusVia(api, "file_1", { delaysMs: [0, 0, 0] })).toBe("clean");
  });
  it("still fails on a real answer such as not_found", async () => {
    const api = {
      fileStatus: async () => {
        throw new ApiError("not_found", "file not found");
      },
    };
    await expect(pollFileStatusVia(api, "file_1", { delaysMs: [0] })).rejects.toThrow("not found");
  });
  it("gives up as scanning after the last delay", async () => {
    expect(await pollFileStatusVia({ fileStatus: scanning }, "file_1", { delaysMs: [0, 0] })).toBe(
      "scanning",
    );
  });
  it("rejects with an abort when cancelled", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(
      pollFileStatusVia({ fileStatus: scanning }, "file_1", { signal: ctl.signal, delaysMs: [5] }),
    ).rejects.toSatisfy(isUploadAborted);
  });
});
