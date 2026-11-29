import { describe, expect, it } from "vitest";

import {
  AVATAR_BUILDER_STEPS,
  applyAvatarOption,
  avatarBuilderControls,
  avatarBuilderValue,
} from "../avatar-builder";
import { parseAvatarConfig, type AvatarAudience } from "../avatar-config";
import { avatarCharacter } from "../default-avatars";

const role = (audience: AvatarAudience) => (audience === "athlete" ? "athlete" : "coach");

describe("avatar builder", () => {
  it("offers only what the audience may store, and every option round-trips", () => {
    for (const audience of ["member", "athlete"] as const)
      for (const sportKey of ["football", "karate", null]) {
        const before = avatarCharacter({ role: role(audience), seed: "usr_9f3c2a", sportKey });
        for (const control of avatarBuilderControls(audience, before, { club: true })) {
          expect(AVATAR_BUILDER_STEPS).toContain(control.step);
          const options =
            control.kind === "switch" ? ["on", "off"] : control.options.map((o) => o.id);
          for (const option of options) {
            const config = applyAvatarOption(null, control, option);
            expect(parseAvatarConfig(config, audience).ok, `${control.id} ${option}`).toBe(true);
            const after = avatarCharacter({
              role: role(audience),
              seed: "usr_9f3c2a",
              sportKey,
              avatar: config,
            });
            expect(avatarBuilderValue(control, config, after), `${control.id}`).toBe(option);
          }
        }
      }
  });

  it("keeps adult parts and the outfit controls with the right audience", () => {
    const c = avatarCharacter({ role: "coach" });
    const ids = (a: AvatarAudience, ch = c) => avatarBuilderControls(a, ch).map((x) => x.id);
    expect(ids("member")).toEqual(expect.arrayContaining(["beard", "glasses", "season"]));
    expect(ids("member")).not.toEqual(expect.arrayContaining(["wear"]));
    expect(ids("member")).not.toContain("background");
    const kid = avatarCharacter({ role: "athlete", sportKey: "karate" });
    expect(ids("athlete", kid)).toEqual(expect.arrayContaining(["wear", "kit", "belt", "badge"]));
    expect(ids("athlete", kid)).not.toContain("beard");
    expect(ids("athlete", avatarCharacter({ role: "athlete", sportKey: "tennis" }))).not.toContain(
      "belt",
    );
  });

  it("offers the club colours only while the academy has kits in its colours on", () => {
    const kid = avatarCharacter({ role: "athlete", sportKey: "football" });
    const kit = (club?: boolean) =>
      avatarBuilderControls("athlete", kid, club === undefined ? undefined : { club })
        .find((x) => x.id === "kit")!
        .options.map((o) => o.id);
    expect(kit()).toEqual(["home", "away", "third"]);
    expect(kit(false)).toEqual(["home", "away", "third"]);
    expect(kit(true)).toEqual(["home", "away", "third", "club"]);
    const control = avatarBuilderControls("athlete", kid, { club: true }).find(
      (x) => x.id === "kit",
    )!;
    expect(control.options.at(-1)!.label).toBe("avatar.option.kit.club");
    expect(applyAvatarOption(null, control, "club")).toEqual({ extras: ["kit-club"] });
  });
});
