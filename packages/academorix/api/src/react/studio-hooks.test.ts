import { describe, expect, it } from "vitest";

import { endpointKey } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { studioKeys } from "./studio";

/*
 * F15 (C8): ten Studio reads come from the generator; every write and the board reads the save path seeds stay
 * hand-written (`studio-save.test.ts` covers that path). This pins that the generated reads still sit under the
 * "studio" root (a Studio write refreshes the whole root), and that the hand-written board keys keep their exact
 * shape (the save path seeds and reads them).
 */

const S = endpointSpecs.studio;

describe("studio", () => {
  it("every generated read sits under the studio root", () => {
    for (const spec of Object.values(S)) expect(endpointKey(spec)[0]).toBe("studio");
  });

  it("the generated reads keep the second key element the hand helper used", () => {
    expect(endpointKey(S.studioTeams).slice(0, 2)).toEqual([...studioKeys.teams]);
    expect(endpointKey(S.studioProps).slice(0, 2)).toEqual([...studioKeys.props]);
    expect(endpointKey(S.myRoles).slice(0, 2)).toEqual([...studioKeys.myRoles]);
    expect(endpointKey(S.studioDrills, {}).slice(0, 2)).toEqual(["studio", "drills"]);
    expect(endpointKey(S.studioPlan, { id: "pln_1" }).slice(0, 2)).toEqual(
      studioKeys.plan("pln_1").slice(0, 2),
    );
    expect(endpointKey(S.studioLineup, { id: "lin_1" }).slice(0, 2)).toEqual(
      studioKeys.lineup("lin_1").slice(0, 2),
    );
    expect(endpointKey(S.studioCurriculum, { id: "cur_1" }).slice(0, 2)).toEqual(
      studioKeys.curriculum("cur_1").slice(0, 2),
    );
    expect(endpointKey(S.sessionStudio, { eventId: "evt_1" }).slice(0, 2)).toEqual(
      studioKeys.session("evt_1").slice(0, 2),
    );
  });

  it("the board reads stay hand-written on the exact keys the save path seeds", () => {
    expect(S).not.toHaveProperty("studioBoard");
    expect(S).not.toHaveProperty("studioBoards");
    expect(studioKeys.board("brd_a")).toEqual(["studio", "board", "brd_a"]);
    expect(studioKeys.boards()).toEqual(["studio", "boards", "all"]);
  });

  it("the Studio writes are not generated (they refetch before the caller's onSuccess)", () => {
    for (const name of ["saveStudioBoard", "proposeStudioBoardChanges", "saveStudioLineup"])
      expect(S).not.toHaveProperty(name);
  });
});
