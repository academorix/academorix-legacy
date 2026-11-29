import {
  admitAttachments,
  applyError,
  attachmentChipView,
  attachmentRefusalView,
  attachmentWaitLine,
  attachmentsReducer,
  attachmentsToSend,
  newTurn,
  type AttachmentDraft,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  attachmentLineText,
  mobileAttachmentFormat,
  pickedPhotoMime,
  pickedPhotoName,
} from "../attachments-model";

const t = (key: string, values: Readonly<Record<string, string | number>> = {}) =>
  `${key}${Object.keys(values).length ? ` ${JSON.stringify(values)}` : ""}`;
const fmt = (n: number, o?: Intl.NumberFormatOptions) =>
  o?.style === "percent" ? `${Math.round(n * 100)}%` : String(n);
const f = mobileAttachmentFormat(t, fmt);

const photo = (name: string, size: number, type = "image/jpeg") => ({ name, size, type });

/** The one chip a step left (the test fails loudly when there is none). */
function only<T>(list: readonly T[]): T {
  const [one] = list;
  if (one === undefined) throw new Error("expected a chip");
  return one;
}

const problemText = (d: AttachmentDraft) => {
  const p = attachmentChipView(d, f).problem;
  return p ? attachmentLineText(p, t) : null;
};

describe("mobileAttachmentFormat", () => {
  it("writes sizes through the app's own size words", () => {
    expect(f.size(10 * 1024 * 1024)).toBe('mobile.domain.fileSize.mb {"n":"10"}');
    expect(f.size(512 * 1024)).toBe('mobile.domain.fileSize.kb {"n":"512"}');
    expect(f.size(3)).toBe('mobile.domain.fileSize.kb {"n":"1"}');
    expect(f.percent(40)).toBe("40%");
  });
});

describe("a photo chip", () => {
  it("goes uploading → checking → ready", () => {
    const { accepted } = admitAttachments([], [photo("kit.jpg", 2048)], () => "p1");
    let drafts: AttachmentDraft[] = accepted.map((a) => a.draft);
    drafts = attachmentsReducer(drafts, { t: "progress", key: "p1", fraction: 0.5 });
    expect(attachmentChipView(only(drafts), f).stateLine).toEqual({
      key: "ai.attach.state.uploading",
      vars: { percent: "50%" },
    });
    drafts = attachmentsReducer(drafts, {
      t: "uploaded",
      key: "p1",
      fileId: "fil_1",
      status: "scanning",
    });
    expect(attachmentChipView(only(drafts), f).stateLine.key).toBe("ai.attach.state.scanning");
    drafts = attachmentsReducer(drafts, { t: "scanned", key: "p1", status: "clean" });
    expect(attachmentChipView(only(drafts), f).stateLine.key).toBe("ai.attach.state.ready");
    expect(attachmentsToSend(drafts).ids).toEqual(["fil_1"]);
  });

  it("refuses a HEIC photo by type and a big one by size, saying why in words", () => {
    const { refused } = admitAttachments(
      [],
      [photo("IMG_1.heic", 1000, "image/heic"), photo("big.jpg", 11 * 1024 * 1024)],
      (_p, i) => `r${i}`,
    );
    expect(refused.map(problemText)).toEqual([
      "ai.attach.notice.type",
      'ai.attach.notice.size {"size":"mobile.domain.fileSize.mb {\\"n\\":\\"10\\"}"}',
    ]);
  });

  it("removing the refused chip before Send lets the clean photo go", () => {
    let drafts: AttachmentDraft[] = [
      only(admitAttachments([], [photo("ok.jpg", 10)], () => "a").accepted).draft,
      ...admitAttachments([], [photo("x.gif", 10, "image/gif")], () => "b").refused,
    ];
    drafts = attachmentsReducer(drafts, {
      t: "uploaded",
      key: "a",
      fileId: "fil_9",
      status: "clean",
    });
    expect(attachmentWaitLine(attachmentsToSend(drafts).blocked, f)).toEqual({
      key: "ai.attach.wait.failed",
      vars: {},
    });
    drafts = attachmentsReducer(drafts, { t: "remove", key: "b" });
    expect(attachmentsToSend(drafts)).toEqual({ ids: ["fil_9"], blocked: null });
  });
});

describe("the consent refusal", () => {
  it("shows the consent words under the question, never the generic failure", () => {
    const asked = newTurn(1, "What does this say?", {
      about: { kind: null, label: null },
      capability: null,
      subjectId: null,
    });
    const failed = applyError(
      asked,
      { code: "assistant_attachment_consent", message: "", open: false },
      0,
    );
    const view = attachmentRefusalView(failed, f);
    expect(view?.title).toBe("ai.attach.refusedTitle");
    expect(view ? attachmentLineText(view.body, t) : null).toBe("ai.attach.notice.consent");
  });
});

describe("a picked photo", () => {
  it("takes the library's type, else the extension, else JPEG", () => {
    expect(pickedPhotoMime({ uri: "file:///a.png", mimeType: "image/PNG" })).toBe("image/png");
    expect(pickedPhotoMime({ uri: "file:///a", fileName: "kit.webp" })).toBe("image/webp");
    expect(pickedPhotoMime({ uri: "file:///cache/IMG_2.HEIC" })).toBe("image/heic");
    expect(pickedPhotoMime({ uri: "file:///cache/abc" })).toBe("image/jpeg");
  });

  it("takes the library's name, else a neutral one, never the device path", () => {
    expect(
      pickedPhotoName({ uri: "file:///x/y.jpg", fileName: "kit.jpg" }, "image/jpeg", 5, 0),
    ).toBe("kit.jpg");
    const made = pickedPhotoName({ uri: "file:///private/var/abc.png" }, "image/png", 5, 1);
    expect(made).toBe("photo-5-2.png");
    expect(made.includes("private")).toBe(false);
  });
});
