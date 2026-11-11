#!/usr/bin/env node
/* The desktop window offers only the sign-in methods that finish inside it. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { windowSignInMethods, windowSocialProviders } from "../src/lib/desktop-sign-in.ts";

test("only the password is offered in the desktop window", () => {
  assert.deepEqual(windowSignInMethods(["password", "passkey", "magic_link", "social"]), [
    "password",
  ]);
  assert.deepEqual(windowSignInMethods(["passkey", "magic_link"]), []);
  assert.deepEqual(windowSocialProviders(["google", "apple", "uaepass"]), []);
});
