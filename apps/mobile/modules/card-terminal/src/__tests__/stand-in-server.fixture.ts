/**
 * Purpose: `StandInServer`, a `DeskTerminalServer` for the driver tests: it answers a placeholder connection token, a
 *          test location and a started payment (amount and a placeholder client secret), or refuses any of them when
 *          told to, and records every call; and `StandInPermissions`, the phone's prompts with a scripted answer.
 * Boundary: test only; the token and the client secret are obviously fake strings, never a Stripe secret.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal
 *                     `src/native/__tests__/stand-in-server.fixture.ts`, plus `startPayment`, see NOTICE).
 */
import type { MinorMoney } from "@academorix/peripherals";

import type { DeskTerminalServer } from "../types/desk-terminal-server.type";
import type {
  DevicePermission,
  DevicePermissions,
  PermissionAnswer,
} from "../types/device-permissions.type";
import type { StartedTerminalPayment } from "../types/started-terminal-payment.type";

/** Our server, in memory. */
export class StandInServer implements DeskTerminalServer {
  /** Whether `connectionToken` refuses. */
  isRefusingTokens = false;

  /** Whether `startPayment` refuses (the switch off, Terminal not offered in the academy's country). */
  isRefusingPayments = false;

  /** The location the academy has; null when none is set. */
  location: string | null = "tml_fake_standin";

  /** The amount due the server reads. */
  amountDue: MinorMoney = { amountMinor: 50_000, currency: "AED" };

  /** How many tokens were asked for. */
  tokenCalls = 0;

  /** The orders a payment was started for. */
  readonly started: string[] = [];

  /** A placeholder token, or a rejection while `isRefusingTokens`. */
  async connectionToken(): Promise<string> {
    this.tokenCalls += 1;
    if (this.isRefusingTokens)
      throw new Error("the card terminal is switched off for this academy");
    return `fake-pst-${this.tokenCalls}`;
  }

  /** `location`, or a rejection when it is null. */
  async locationId(): Promise<string> {
    if (this.location === null) throw new Error("no location set");
    return this.location;
  }

  /** A started payment for `orderId`, or a rejection while `isRefusingPayments`. */
  async startPayment(orderId: string): Promise<StartedTerminalPayment> {
    if (this.isRefusingPayments)
      throw new Error("the card terminal is switched off for this academy");
    this.started.push(orderId);
    return {
      paymentId: `pi_standin_${this.started.length}`,
      clientSecret: `fake-client-secret-${this.started.length}`,
      amount: { amountMinor: this.amountDue.amountMinor, currency: this.amountDue.currency },
    };
  }
}

/** The phone's prompts, answering `answer` (per permission when given) and recording each ask. */
export class StandInPermissions implements DevicePermissions {
  /** What the phone answers, per permission. */
  answers: Record<DevicePermission, PermissionAnswer> = {
    bluetooth: "granted",
    location: "granted",
  };

  /** The permissions asked for, in order. */
  readonly asked: DevicePermission[] = [];

  /** `answers[permission]`. */
  async request(permission: DevicePermission): Promise<PermissionAnswer> {
    this.asked.push(permission);
    return this.answers[permission];
  }
}
