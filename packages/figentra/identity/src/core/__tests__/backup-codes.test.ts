import { describe, expect, it } from "vitest";

import { BACKUP_CODE_COUNT, BACKUP_CODES_LOW, backupCodesView } from "../backup-codes";

describe("backupCodesView (ACA-2764)", () => {
  it("matches the server's numbers: ten per set, a nudge at two", () => {
    expect(BACKUP_CODE_COUNT).toBe(10);
    expect(BACKUP_CODES_LOW).toBe(2);
  });

  it("a passkey-only account shows its codes like an app account", () => {
    expect(backupCodesView({ passkeys: 1, totp: false, backupCodesRemaining: 10 })).toEqual({
      hasFactor: true,
      left: 10,
      low: false,
      none: false,
    });
    expect(backupCodesView({ passkeys: 0, totp: true, backupCodesRemaining: 6 }).left).toBe(6);
  });

  it("nudges at two or fewer and says when none are left", () => {
    expect(backupCodesView({ passkeys: 1, totp: false, backupCodesRemaining: 3 }).low).toBe(false);
    expect(backupCodesView({ passkeys: 1, totp: false, backupCodesRemaining: 2 }).low).toBe(true);
    const none = backupCodesView({ passkeys: 1, totp: false, backupCodesRemaining: 0 });
    expect(none).toMatchObject({ low: true, none: true, left: 0 });
  });

  it("no factor, or a count the server could not give: nothing to show, no nudge", () => {
    expect(backupCodesView({ passkeys: 0, totp: false, backupCodesRemaining: 4 })).toEqual({
      hasFactor: false,
      left: null,
      low: false,
      none: false,
    });
    expect(backupCodesView({ passkeys: 2, totp: false, backupCodesRemaining: null })).toMatchObject(
      {
        hasFactor: true,
        left: null,
        low: false,
      },
    );
    expect(backupCodesView({ passkeys: 1, totp: false, backupCodesRemaining: -1 }).left).toBeNull();
  });
});
