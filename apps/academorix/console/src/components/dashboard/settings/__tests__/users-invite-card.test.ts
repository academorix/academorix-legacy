import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * 3.18c (ACA-799): Settings → Users & access offers the real invite flow, never a "coming soon"
 * card. The wiring audit (cbc6fc6270:docs/history/audits/console-wiring.md) found the Users invite card was a
 * `ComingSoonCard` ("email invites arrive in a later release") although `POST /iam/invites`
 * existed and /staff/invite used it. The card is now `InvitesCard`: pending invites, revoke, and
 * "Invite staff" opening the same drawer as /staff/invite at /settings/users/invite. The sources
 * are read as text (importing them pulls HeroUI and the router); the catalogues as JSON.
 */

const dir = import.meta.dirname;
const read = (path: string): string => readFileSync(`${dir}/${path}`, "utf-8");
const page = read("users-access-page.tsx");
const card = read("invites-card.tsx");
const router = read("../../../../app/router.tsx");
const locales = `${dir}/../../../../../../../../packages/figentra/i18n/assets/lang`;
const catalogue = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(`${locales}/${l}.json`, "utf-8"));

test("the Users page has no coming-soon card and mounts the invite card on the members tab", () => {
  for (const [name, src] of Object.entries({
    "users-access-page.tsx": page,
    "invites-card.tsx": card,
  })) {
    assert.doesNotMatch(src, /ComingSoon/, `${name} still renders a coming-soon card`);
    assert.doesNotMatch(src, /later release/i, `${name} still promises a later release`);
  }
  assert.match(page, /import \{ InvitesCard \} from "\.\/invites-card";/);
  const members = /<Tabs\.Panel[^>]*id="members">([\s\S]*?)<\/Tabs\.Panel>/.exec(page)?.[1] ?? "";
  assert.match(members, /<InvitesCard \/>/, "the members tab shows the invite card");
});

test("the invite card links to the invite flow, offered only when the server says canInvite", () => {
  assert.match(card, /useStaffInvites\(\)/, "reads GET /iam/invites through the api hook");
  assert.match(card, /const canInvite = invites\.data\?\.canInvite \?\? false;/);
  assert.match(
    card,
    /canInvite \? \(\s*<Button[^>]*onPress=\{\(\) => void navigate\("invite"\)\}/,
    "the card's action opens the invite drawer (relative: /settings/users/invite)",
  );
  assert.match(card, /useRevokeStaffInvite\(\)/, "revokes through the mutation hook");
  assert.match(card, /aria-label=\{t\("console\.users\.invite\.revokeLabel"/);
  assert.doesNotMatch(card, /\bfetch\(/, "no direct fetch from a screen");
});

test("/settings/users/invite is the same staff invite drawer as /staff/invite", () => {
  const users = /path: "users",[\s\S]*?children: \[([^\]]*)\]/.exec(router)?.[1] ?? "";
  assert.match(
    users,
    /\{ path: "invite", element: <StaffInvite returnTo="\/settings\/users" \/> \}/,
  );
  assert.match(router, /\{ path: "invite", element: <StaffInvite \/> \}/, "/staff/invite");
});

test("every invite card string is translated in en, ar and ru", () => {
  const keys = [
    ...new Set([...card.matchAll(/t\("(console\.users\.[A-Za-z.]+)"/g)].map((m) => m[1] ?? "")),
  ].filter((key) => key !== "");
  assert.ok(keys.length >= 8, `expected the card's keys, found ${keys.length}`);
  const en = catalogue("en");
  for (const l of ["ar", "ru"]) {
    const cat = catalogue(l);
    for (const key of keys) {
      assert.ok(en[key], `en is missing ${key}`);
      assert.ok(cat[key], `${l} is missing ${key}`);
      assert.notEqual(cat[key], en[key], `${l} ${key} is the English text`);
    }
  }
});
