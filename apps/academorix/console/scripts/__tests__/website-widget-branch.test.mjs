#!/usr/bin/env node
/*
 * A widget narrowed to one branch (w3b leftovers, wave 3f; canvas EmbedSetup step 3): the draft
 * keeps the branch's ref, the code and the frame carry its PUBLIC key from the live site
 * (`branchKeys`), never the ref. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_DRAFT,
  branchKeyOf,
  codeText,
  draftFrom,
  frameUrl,
  snippetParts,
} from "../../src/components/website/widgets/widgets-model.ts";

const KEYS = [{ ref: "scp_downtown01", key: "b7Kq2", label: { en: "Downtown" } }];

test("the draft keeps a branch ref; anything else is every branch", () => {
  assert.equal(draftFrom({ branch: "scp_downtown01" }).branch, "scp_downtown01");
  assert.equal(draftFrom({ branch: "<script>" }).branch, null);
  assert.equal(draftFrom({}).branch, null);
});

test("the public key comes from the live site's branch keys", () => {
  assert.equal(branchKeyOf(KEYS, "scp_downtown01"), "b7Kq2");
  assert.equal(branchKeyOf(KEYS, "scp_elsewhere1"), null);
  assert.equal(branchKeyOf(KEYS, null), null);
  assert.equal(branchKeyOf(undefined, "scp_downtown01"), null);
});

test("the code writes branch= with the public key, and the frame only=", () => {
  const draft = { ...DEFAULT_DRAFT, branch: "scp_downtown01" };
  const code = codeText(
    snippetParts({
      origin: "https://elitesports.sites.academorix.com",
      draft,
      fallbackHref: "https://elitesports.sites.academorix.com/trial",
      fallbackText: "Book a free trial",
      branchKey: branchKeyOf(KEYS, draft.branch),
    }),
  );
  assert.match(code, / branch="b7Kq2"/);
  assert.doesNotMatch(code, /scp_/);
  const url = frameUrl({
    origin: "https://elitesports.sites.academorix.com",
    widget: "trial",
    look: "card",
    theme: "auto",
    lang: "en",
    defaultLocale: "en",
    only: "b7Kq2",
  });
  assert.match(url, /[?&]only=b7Kq2/);
  const every = codeText(
    snippetParts({
      origin: "https://x.example",
      draft: DEFAULT_DRAFT,
      fallbackHref: "https://x.example/trial",
      fallbackText: "Book",
    }),
  );
  assert.doesNotMatch(every, /branch=/);
});
