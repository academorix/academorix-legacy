import { describe, expect, it } from "vitest";

import {
  avatarWithdrawal,
  checkAvatarRequest,
  checkAvatarResult,
  fakeAvatarProvider,
  fakePropProvider,
  type AvatarResult,
} from "../avatars";
import type { Id } from "../../core/ids";
import { cardPortrait } from "../../cards/player-card";

const athleteId = "ath_1" as Id<"athlete">;
const photo = { mime: "image/jpeg", bytes: new Uint8Array([1]) };

describe("avatar request gate", () => {
  it("needs photo consent before anything else", () => {
    expect(checkAvatarRequest({ photoConsent: false, hasPhoto: true })).toEqual({
      ok: false,
      reason: "no_consent",
    });
    expect(checkAvatarRequest({ photoConsent: true, hasPhoto: false })).toEqual({
      ok: false,
      reason: "no_photo",
    });
    expect(checkAvatarRequest({ photoConsent: true, hasPhoto: true })).toEqual({ ok: true });
  });
});

describe("avatar result check", () => {
  it("accepts the fake provider's stylised GLB + PNG", async () => {
    const r = await fakeAvatarProvider().create({ athleteId, photo });
    expect(checkAvatarResult(r)).toEqual({ ok: true });
  });

  it("refuses a photoreal result and wrong file types", async () => {
    const r = await fakeAvatarProvider().create({ athleteId, photo });
    const real: AvatarResult = { ...r, style: "photoreal" };
    expect(checkAvatarResult(real)).toEqual({ ok: false, reason: "not_stylised" });
    expect(checkAvatarResult({ ...r, model: { ...r.model, mime: "image/png" } })).toEqual({
      ok: false,
      reason: "wrong_model_type",
    });
    expect(checkAvatarResult({ ...r, render: { ...r.render, mime: "image/jpeg" } })).toEqual({
      ok: false,
      reason: "wrong_render_type",
    });
  });
});

describe("consent withdrawal", () => {
  it("deletes both file slots and the provider copy", async () => {
    const provider = fakeAvatarProvider();
    const plan = avatarWithdrawal({
      athleteId,
      provider: provider.key,
      providerRef: "fake-avatar-ath_1",
      modelFileId: "fil_m" as Id<"file">,
      renderFileId: "fil_r" as Id<"file">,
    });
    expect(plan.fileIds).toEqual(["fil_m", "fil_r"]);
    await provider.remove(plan.provider.ref);
    expect(provider.removed).toEqual(["fake-avatar-ath_1"]);
  });
});

describe("card portrait avatar style", () => {
  it("uses the avatar only with consent, ahead of cut-out and photo", () => {
    const base = { photoUri: "p.jpg", cutoutUri: "c.png", avatarUri: "a.png" };
    expect(cardPortrait({ ...base, photoConsent: true })).toEqual({ kind: "avatar", uri: "a.png" });
    expect(cardPortrait({ ...base, photoConsent: false })).toEqual({
      kind: "silhouette",
      reason: "no_consent",
    });
  });
});

describe("studio props", () => {
  it("returns a GLB per request", async () => {
    const p = fakePropProvider();
    const a = await p.create({ kind: "ball", image: photo });
    const b = await p.create({ kind: "trophy", image: photo });
    expect(a.model.mime).toBe("model/gltf-binary");
    expect(a.providerRef).not.toBe(b.providerRef);
  });
});
