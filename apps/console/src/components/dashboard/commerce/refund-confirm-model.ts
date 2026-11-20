/*
 * The refund confirmation's sentence follows the refund's route. The route is only known for a
 * destination the person chose: "original" ("the way it was paid") is decided by the server, so it
 * gets a neutral sentence that says nothing about timing. Pure: `refund-confirm-model.test.ts`.
 */

export type RefundConfirmRoute = "provider" | "manual" | "wallet" | "unknown";

export function refundConfirmRoute(destination: string | null | undefined): RefundConfirmRoute {
  switch (destination) {
    case "card":
      return "provider";
    case "cash":
    case "bank_transfer":
    case "card_terminal":
      return "manual";
    case "wallet":
      return "wallet";
    default:
      return "unknown";
  }
}

const BODY_KEY = {
  provider: "console.money.r118.confirm.bodyProvider",
  manual: "console.money.r118.confirm.bodyManual",
  wallet: "console.money.r118.confirm.bodyWallet",
  unknown: "console.money.r118.confirm.bodyUnknown",
} as const satisfies Record<RefundConfirmRoute, string>;

/**
 * The key of the confirm sentence: approval wins (no money moves), else the route's words. When
 * the approval step is unknown (no threshold read, or a value that is not a number), the sentence
 * is the neutral one whatever the destination: it may still need a second approval, so it must
 * not say the money moves now (N3, lead wave 9).
 */
export function refundConfirmBodyKey(
  approval: "unknown" | "direct" | "second",
  destination: string | null | undefined,
): "console.money.r118.confirm.bodySecond" | (typeof BODY_KEY)[RefundConfirmRoute] {
  if (approval === "second") return "console.money.r118.confirm.bodySecond";
  if (approval === "unknown") return BODY_KEY.unknown;
  return BODY_KEY[refundConfirmRoute(destination)];
}
