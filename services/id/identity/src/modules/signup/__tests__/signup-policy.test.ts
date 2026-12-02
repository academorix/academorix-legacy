import { SIGNUP_INVITE_ONLY_SETTING_KEY } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, settings, website } from "~encore/clients";

import type * as EnvConfigModule from "#lib/env-config";
import { authAs, idem, testSlug } from "#lib/testing";
import {
  asOperator,
  OPERATOR_REASON,
  rosterOperator,
} from "../../../../../../platform/settings/src/__tests__/test-fixtures";
import { SIGNUP_CLOSED_MESSAGE } from "../services/signup-gate.service";
import { forgetSignupPolicy } from "../actions/signup-policy.action";

/*
 * ACA-2135 (owner scope, 23 Nov 2026): "Sign-up by invitation only" is the Ops-global setting
 * `signup.inviteOnly`, OFF by default. It and the environment combine: a local / test sandbox
 * (`envConfig().signupOpen`) is always open; elsewhere the setting alone decides. This file runs
 * as staging and production do (the sandbox flag off) and flips the REAL setting as an operator,
 * so the whole path is proved: settings → identity's reader → the sign-up endpoints. Every other
 * file runs in the sandbox, so the setting written here never closes their sign-ups.
 * Needs the Encore runtime (`encore test`).
 */

const env = vi.hoisted(() => ({ sandbox: false }));
vi.mock("#lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return { ...real, envConfig: () => ({ ...real.envConfig(), signupOpen: env.sandbox }) };
});

const K = SIGNUP_INVITE_ONLY_SETTING_KEY;
const CALLBACK = "http://localhost:3200/sign-up?verified=1";
let op: ReturnType<typeof authAs>;

const put = async (value: boolean) => {
  await settings.putValue(
    { idempotencyKey: idem(), scope: "platform", key: K, value, reason: OPERATOR_REASON },
    { authData: op },
  );
  forgetSignupPolicy();
};

const register = (label: string) =>
  identity.registerAccount({
    email: `${testSlug(label)}@example.test`,
    firstName: "Nadia",
    lastName: "Karim",
    password: null,
    locale: "en",
    callbackURL: CALLBACK,
  });

beforeAll(async () => {
  op = asOperator(authAs({ tenantID: null, name: "Iman Invites" }));
  await rosterOperator(op);
});

afterAll(async () => {
  env.sandbox = false;
  await settings
    .resetValueWithReason(
      { idempotencyKey: idem(), scope: "platform", key: K, reason: OPERATOR_REASON },
      { authData: op },
    )
    .catch(() => undefined);
  forgetSignupPolicy();
});

describe("signup.inviteOnly (the Ops setting)", () => {
  it("is declared platform-wide, operators only, and OFF by default: sign-up is open", async () => {
    const { values } = await settings.platformValues({ keys: [K] });
    expect(values).toEqual({ [K]: false });
    forgetSignupPolicy();
    expect(await identity.signupPolicy()).toEqual({ inviteOnly: false });
    // ACA-2170 added `captcha` (Turnstile) to the availability answer; this file pins `open` only.
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    await expect(register("open")).resolves.toMatchObject({ status: "verification_sent" });
  });

  it("ON closes sign-up with the existing closed message; OFF opens it again", async () => {
    await put(true);
    expect(await identity.signupPolicy()).toEqual({ inviteOnly: true });
    expect(await identity.signupAvailability()).toEqual({
      open: false,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    await expect(register("shut")).rejects.toMatchObject({
      code: "failed_precondition",
      message: SIGNUP_CLOSED_MESSAGE,
    });
    // The website's public catalogue follows it (the landing then reads "Book a demo").
    expect((await websiteCatalogue()).signup).toEqual({ inviteOnly: true });

    // The sandbox (local / `encore test`) stays open whatever the setting says.
    env.sandbox = true;
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    env.sandbox = false;

    await put(false);
    expect(await identity.signupAvailability()).toEqual({
      open: true,
      captcha: expect.any(Boolean),
      passwordCaptcha: expect.any(Boolean),
    });
    expect((await websiteCatalogue()).signup).toEqual({ inviteOnly: false });
    await expect(register("again")).resolves.toMatchObject({ status: "verification_sent" });
  });

  it("refuses a value that is not yes / no", async () => {
    await expect(
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "platform",
          key: K,
          value: "sometimes",
          reason: OPERATOR_REASON,
        },
        { authData: op },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

/** The public catalogue as the landing reads it (`GET /website/public/catalogue`). */
const websiteCatalogue = () => website.publicWebsiteCatalogue();
