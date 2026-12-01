import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { emptyBoardContent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { activity, iam, accounts as identity, studio } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { activityWorld } from "./test-world";

/*
 * Board comments (X.76): a Coach Studio board is an Activity record. Its thread is open to the
 * academy's root readers and to whoever studio says can read the board (the team's coaches),
 * never to a family or to another academy; top-level board comments carry a pin (a point on the
 * board, optionally an element), nothing else does.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let other: OpsWorld;
let boardId: string;
let u12Board: string;

beforeAll(async () => {
  w = await opsWorld("actboard");
  other = await opsWorld("actboardb");
  const save = (teamId: string, title: string) =>
    studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title,
        sportKey: "football",
        teamId,
        content: emptyBoardContent("field", "football-11") as never,
        sharedWithAthletes: false,
      },
      { authData: w.owner },
    );
  boardId = (await save(w.u10.id, "U10 press")).id;
  u12Board = (await save(w.u12.id, "U12 shape")).id;
});

describe("board threads", () => {
  it("the team's coach reads and comments on their board without workspace access", async () => {
    const c = await activity.addComment(
      {
        entityType: "board",
        entityId: boardId,
        idempotencyKey: idem(),
        body: "Left back tucks in here",
        anchor: { elementId: "p3", x: 20.123, y: 14 },
      },
      { authData: w.headCoach },
    );
    expect(c.anchor).toEqual({ elementId: "p3", x: 20.12, y: 14 });
    const page = await activity.recordActivity(
      { entityType: "board", entityId: boardId },
      { authData: w.headCoach },
    );
    expect(page.displayId).toMatch(/^BRD-\d{6}$/);
    expect(page.comments.map((x) => x.id)).toContain(c.id);

    const reply = await activity.addComment(
      {
        entityType: "board",
        entityId: boardId,
        idempotencyKey: idem(),
        body: "Agreed",
        parentId: c.id,
      },
      { authData: w.coach },
    );
    expect(reply.anchor).toBeNull();
    const resolved = await activity.setCommentState(
      { id: c.id, idempotencyKey: idem(), action: "resolve" },
      { authData: w.coach },
    );
    expect(resolved.resolvedAt).not.toBeNull();
  });

  it("a coach of another team, a family and another academy are refused", async () => {
    expect(
      await code(
        activity.recordActivity(
          { entityType: "board", entityId: u12Board },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        activity.recordActivity(
          { entityType: "board", entityId: boardId },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        activity.recordActivity(
          { entityType: "board", entityId: boardId },
          { authData: other.owner },
        ),
      ),
    ).toBe("permission_denied");
    const c = await activity.addComment(
      { entityType: "board", entityId: boardId, idempotencyKey: idem(), body: "Owner note" },
      { authData: w.owner },
    );
    // Through the comment id too: the read check follows the comment's record.
    expect(
      await code(
        activity.setReaction(
          { id: c.id, idempotencyKey: idem(), emoji: "👍", on: true },
          { authData: other.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        activity.editComment(
          { id: c.id, idempotencyKey: idem(), body: "Changed" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("pins are for top-level board comments, on the board", async () => {
    const athleteId = w.u10.athletes[0]!;
    expect(
      await code(
        activity.addComment(
          {
            entityType: "athlete",
            entityId: athleteId,
            idempotencyKey: idem(),
            body: "Pinned?",
            anchor: { elementId: null, x: 1, y: 1 },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        activity.addComment(
          {
            entityType: "board",
            entityId: boardId,
            idempotencyKey: idem(),
            body: "Way off",
            anchor: { elementId: null, x: 9999, y: 1 },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        activity.addComment(
          {
            entityType: "board",
            entityId: boardId,
            idempotencyKey: idem(),
            body: "Bad element",
            anchor: { elementId: "<script>", x: 1, y: 1 },
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("board comments take no attachments (files are workspace-only)", async () => {
    expect(
      await code(
        activity.addComment(
          {
            entityType: "board",
            entityId: boardId,
            idempotencyKey: idem(),
            body: "With a file",
            attachments: [newPublicId("file")],
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("mentionable people on a board need read access to the board", async () => {
    expect(
      await code(
        activity.mentionable(
          { entityType: "board", entityId: u12Board },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    const r = await activity.mentionable(
      { entityType: "board", entityId: boardId },
      { authData: w.headCoach },
    );
    expect(Array.isArray(r.people)).toBe(true);
    // Only people studio says can read the board: never a family member.
    expect(r.people.map((p) => p.userId)).not.toContain(w.guardian.userID);
  });

  it("on a board, studio decides who is mentionable — workspace holders included", async () => {
    // opsWorld's people have no iam rows or identity users, so use the activity world (real
    // users + grants) to see the list itself.
    const aw = await activityWorld("actboardm");
    const board = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Root board",
        teamId: null,
        sportKey: "football",
        content: emptyBoardContent("field", "football-11") as never,
        sharedWithAthletes: false,
      },
      { authData: aw.owner },
    );
    const r = await activity.mentionable(
      { entityType: "board", entityId: board.id },
      { authData: aw.owner },
    );
    expect(r.people.map((p) => p.name)).toEqual(["Ali Admin", "Reem Owner"]);
  });

  it("on a team board, the team's head coach and coach are mentionable; another team's coach is not", async () => {
    // Real users with real grants on the team nodes (opsWorld's coaches have neither). The head
    // coach is not a console role, so a console-role holder list alone would leave them out.
    const coachOf = async (name: string, role: string, teamId: string) => {
      const u = await identity.createUser({
        email: `${testSlug("actbc")}@example.test`,
        name,
        password: null,
        givenName: name.split(" ")[0]!,
        familyName: name.split(" ")[1] ?? "Test",
      });
      await identity.addMembership({
        userId: u.userId,
        tenantId: w.tenantId,
        personas: ["staff"],
        requireVerified: false,
      });
      await iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: u.userId,
          role,
          scopeId: toPublicId("scope", fromPublicId("team", teamId)),
        },
        { authData: w.owner },
      );
      return u.userId;
    };
    const head = await coachOf("Hana Head", "head_coach", w.u10.id);
    const assistant = await coachOf("Cora Coach", "coach", w.u10.id);
    const u12Coach = await coachOf("Nadia Twelve", "coach", w.u12.id);

    const r = await activity.mentionable(
      { entityType: "board", entityId: boardId },
      { authData: w.headCoach },
    );
    const ids = r.people.map((p) => p.userId);
    expect(ids).toContain(head);
    expect(ids).toContain(assistant);
    expect(ids).not.toContain(u12Coach);
  });
});
