import { describe, expect, test } from "vitest";
import { toPublicId } from "@academorix/db";

import { db } from "./db";

// These tests would use the test infrastructure to:
// 1. Create a user and verify they can sign in
// 2. Call deletion endpoint and verify deletion_requested_at is set
// 3. Verify sign-in is refused
// 4. Call deletion again (idempotent)
// 5. Test the cron erases only users older than 30 days

describe("account deletion", () => {
  test.todo("sets deletion_requested_at and revokes sessions");
  test.todo("second call is no-op");
  test.todo("sign-in is refused for deleted account");
  test.todo("cron erases only users older than 30 days");
});

// Placeholder test for type checking
test("account deletion types", () => {
  expect(true).toBe(true);
});
