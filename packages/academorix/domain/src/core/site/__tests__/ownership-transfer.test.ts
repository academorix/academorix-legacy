import { describe, expect, it } from "vitest";

import { memberChangeProblem } from "../../platform/organizations";
import {
  isOwnershipAfterwards,
  OWNERSHIP_OFFER_DAYS,
  ownershipDecisionProblem,
  ownershipOfferExpiresAt,
  ownershipOfferProblem,
  ownershipStatusAt,
  ownershipViewer,
  type OwnershipDecision,
  type OwnershipDecisionFacts,
  type OwnershipOfferFacts,
  type OwnershipTransferStatus,
} from "../ownership-transfer";

/*
 * ACA-2774: the ownership transfer rule. Offer, accept, decline, cancel and expiry on a fixed
 * clock; who may receive ownership (an admin with a verified address: a guest never is one); who
 * may decide and who may see an open offer; and an organization's owner role given only by one.
 */

const T0 = new Date("2026-12-01T10:00:00Z");
const DAY = 86_400_000;

const okOffer: OwnershipOfferFacts = {
  callerOwns: true,
  callerOwnsThroughOrganization: false,
  self: false,
  recipient: { member: true, verified: true, admin: true, owner: false },
  pendingOffer: false,
};

const pending = (over: Partial<OwnershipDecisionFacts> = {}): OwnershipDecisionFacts => ({
  action: "accept",
  status: "pending",
  expiresAt: ownershipOfferExpiresAt(T0),
  now: new Date(T0.getTime() + DAY),
  callerIsOfferer: false,
  callerIsRecipient: true,
  offererStillOwns: true,
  recipientStillEligible: true,
  ...over,
});

describe("an offer's life", () => {
  it("lasts seven days", () => {
    expect(OWNERSHIP_OFFER_DAYS).toBe(7);
    expect(ownershipOfferExpiresAt(T0).toISOString()).toBe("2026-12-08T10:00:00.000Z");
  });

  it("reads expired at and after its expiry, pending before", () => {
    const expiresAt = ownershipOfferExpiresAt(T0);
    const at = (ms: number) => new Date(expiresAt.getTime() + ms);
    expect(ownershipStatusAt({ status: "pending", expiresAt }, at(-1))).toBe("pending");
    expect(ownershipStatusAt({ status: "pending", expiresAt }, at(0))).toBe("expired");
    expect(ownershipStatusAt({ status: "pending", expiresAt }, at(DAY))).toBe("expired");
  });

  it("keeps a final status whatever the clock says", () => {
    const expiresAt = ownershipOfferExpiresAt(T0);
    const late = new Date(expiresAt.getTime() + 30 * DAY);
    const closed: OwnershipTransferStatus[] = ["accepted", "declined", "cancelled", "expired"];
    for (const s of closed) expect(ownershipStatusAt({ status: s, expiresAt }, late)).toBe(s);
  });

  it("reads an unknown stored word as closed, never open", () => {
    expect(
      ownershipStatusAt({ status: "PENDING", expiresAt: ownershipOfferExpiresAt(T0) }, T0),
    ).toBe("expired");
  });
});

describe("making an offer", () => {
  it("is allowed to an admin with a verified address", () => {
    expect(ownershipOfferProblem(okOffer)).toBeNull();
  });

  it("needs the caller to own it, and not only through the organization", () => {
    expect(ownershipOfferProblem({ ...okOffer, callerOwns: false })).toBe("not_owner");
    expect(ownershipOfferProblem({ ...okOffer, callerOwnsThroughOrganization: true })).toBe(
      "owned_through_organization",
    );
  });

  it("refuses yourself, a non-member, an owner, a non-admin and an unverified address", () => {
    expect(ownershipOfferProblem({ ...okOffer, self: true })).toBe("self");
    const r = okOffer.recipient;
    expect(ownershipOfferProblem({ ...okOffer, recipient: { ...r, member: false } })).toBe(
      "not_member",
    );
    expect(ownershipOfferProblem({ ...okOffer, recipient: { ...r, owner: true } })).toBe(
      "already_owner",
    );
    expect(ownershipOfferProblem({ ...okOffer, recipient: { ...r, admin: false } })).toBe(
      "not_admin",
    );
    expect(ownershipOfferProblem({ ...okOffer, recipient: { ...r, verified: false } })).toBe(
      "not_verified",
    );
  });

  it("refuses a guest: a guest of a strict organization is never an admin (ACA-2676)", () => {
    // A guest may hold a coach or branch manager role, never admin or owner.
    const guest = { member: true, verified: true, admin: false, owner: false };
    expect(ownershipOfferProblem({ ...okOffer, recipient: guest })).toBe("not_admin");
  });

  it("refuses a second open offer", () => {
    expect(ownershipOfferProblem({ ...okOffer, pendingOffer: true })).toBe("pending");
  });

  it("says nothing about the person before the caller is found to own it", () => {
    expect(
      ownershipOfferProblem({
        ...okOffer,
        callerOwns: false,
        recipient: { member: false, verified: false, admin: false, owner: false },
      }),
    ).toBe("not_owner");
  });
});

describe("deciding an offer", () => {
  it("lets the person offered it accept or decline it while it is open", () => {
    expect(ownershipDecisionProblem(pending())).toBeNull();
    expect(ownershipDecisionProblem(pending({ action: "decline" }))).toBeNull();
  });

  it("lets only the offerer cancel it", () => {
    expect(
      ownershipDecisionProblem(
        pending({ action: "cancel", callerIsOfferer: true, callerIsRecipient: false }),
      ),
    ).toBeNull();
    expect(ownershipDecisionProblem(pending({ action: "cancel" }))).toBe("not_found");
  });

  it("answers anyone else not found, whatever the offer's state", () => {
    const stranger = { callerIsOfferer: false, callerIsRecipient: false };
    const actions: OwnershipDecision[] = ["accept", "decline", "cancel"];
    for (const action of actions) {
      expect(ownershipDecisionProblem(pending({ action, ...stranger }))).toBe("not_found");
      expect(ownershipDecisionProblem(pending({ action, ...stranger, status: "accepted" }))).toBe(
        "not_found",
      );
    }
    // The offerer can't accept their own offer (self-approval).
    expect(
      ownershipDecisionProblem(pending({ callerIsOfferer: true, callerIsRecipient: false })),
    ).toBe("not_found");
  });

  it("refuses a lapsed offer as expired and a decided one as not pending", () => {
    const expiresAt = ownershipOfferExpiresAt(T0);
    expect(ownershipDecisionProblem(pending({ now: expiresAt }))).toBe("expired");
    expect(ownershipDecisionProblem(pending({ action: "decline", now: expiresAt }))).toBe(
      "expired",
    );
    for (const status of ["accepted", "declined", "cancelled", "expired"])
      expect(ownershipDecisionProblem(pending({ status }))).toBe("not_pending");
  });

  it("re-checks both people at the moment of accepting", () => {
    expect(ownershipDecisionProblem(pending({ offererStillOwns: false }))).toBe(
      "offerer_no_longer_owner",
    );
    expect(ownershipDecisionProblem(pending({ recipientStillEligible: false }))).toBe(
      "recipient_no_longer_eligible",
    );
    // Declining needs neither: the person can always say no.
    expect(
      ownershipDecisionProblem(
        pending({ action: "decline", offererStillOwns: false, recipientStillEligible: false }),
      ),
    ).toBeNull();
  });

  it("can't accept twice (a replayed accept finds it accepted)", () => {
    expect(ownershipDecisionProblem(pending({ status: "accepted" }))).toBe("not_pending");
  });
});

describe("who sees an open offer", () => {
  it("the offerer, the person offered it and the other owners; nobody else", () => {
    const none = { callerIsOfferer: false, callerIsRecipient: false, callerOwns: false };
    expect(ownershipViewer({ ...none, callerIsOfferer: true, callerOwns: true })).toBe("offerer");
    expect(ownershipViewer({ ...none, callerIsRecipient: true })).toBe("recipient");
    expect(ownershipViewer({ ...none, callerOwns: true })).toBe("owner");
    expect(ownershipViewer(none)).toBeNull();
  });
});

describe("afterwards", () => {
  it("is admin or leave", () => {
    expect(isOwnershipAfterwards("admin")).toBe(true);
    expect(isOwnershipAfterwards("leave")).toBe(true);
    expect(isOwnershipAfterwards("owner")).toBe(false);
    expect(isOwnershipAfterwards(undefined)).toBe(false);
  });
});

describe("an organization's owner role", () => {
  const base = { self: false, owners: 1 };

  it("is given only through an ownership transfer, by add or by change", () => {
    expect(memberChangeProblem({ ...base, actor: "owner", current: null, next: "owner" })).toMatch(
      /ownership transfer/,
    );
    expect(
      memberChangeProblem({ ...base, actor: "owner", current: "admin", next: "owner" }),
    ).toMatch(/ownership transfer/);
    expect(
      memberChangeProblem({ ...base, actor: "owner", current: "viewer", next: "owner" }),
    ).toMatch(/ownership transfer/);
  });

  it("an owner who stays owner (a reach-only change) is not a new owner", () => {
    expect(
      memberChangeProblem({ ...base, actor: "owner", current: "owner", next: "owner", owners: 2 }),
    ).toBeNull();
  });
});
