#!/usr/bin/env node
// Fill the LOCAL backend's demo academy with community content (posts, comments, replies,
// reactions, stories, a live session), so the feed, story tray and live screens have something
// to show. Local only: it signs in through POST /dev/sign-in, which answers not_found anywhere
// but `encore run` on a developer's machine. The photos are generated score-card graphics, not
// photographs of anyone.
//
//   pnpm --filter @academorix/backend seed:dev          # the demo world first
//   node services/scripts/seed-community-demo.mjs
import { randomUUID } from "node:crypto";

import sharp from "sharp";

const base = process.env.ACADEMORIX_API_URL ?? "http://localhost:4000";
const key = () => `demo-${randomUUID()}`;

async function call(token, method, path, body, idem = true) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...(idem && method !== "GET" ? { "Idempotency-Key": key() } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${json.message ?? ""}`);
  return json;
}

async function signIn(email) {
  const { token } = await call(null, "POST", "/dev/sign-in", { email }, false);
  const me = await call(token, "GET", "/identity/me");
  const tenant = me.memberships.find((m) => m.tenant.name.startsWith("Elite"))?.tenant;
  if (!tenant) throw new Error(`${email} is not in the demo academy — run seed:dev first`);
  const ctx = await call(token, "POST", "/identity/switch-tenant", { tenantId: tenant.id });
  const home = await call(token, "GET", "/community/home");
  if (!home.rulesAccepted)
    await call(token, "POST", "/community/rules/accept", { version: home.rulesVersion });
  return { token, scopes: ctx.scopes, home, email };
}

/** A 1080×1350 score card: a flat colour, a title and a line. No person appears in it. */
async function card(title, line, colour) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${colour}"/><stop offset="1" stop-color="#0b1220"/></linearGradient></defs>
    <rect width="1080" height="1350" fill="url(#g)"/>
    <circle cx="900" cy="230" r="320" fill="#ffffff" fill-opacity="0.06"/>
    <circle cx="160" cy="1180" r="260" fill="#ffffff" fill-opacity="0.05"/>
    <text x="80" y="640" font-family="Helvetica, Arial, sans-serif" font-weight="800" font-size="118" fill="#ffffff">${title}</text>
    <text x="80" y="760" font-family="Helvetica, Arial, sans-serif" font-size="56" fill="#d7e3f4">${line}</text>
    <text x="80" y="1250" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#9fb3cc">Elite Sports Academy · demo</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
}

async function upload(token, name, bytes) {
  const slot = await call(token, "POST", "/files/uploads", {
    purpose: "community_media",
    name,
    mime: "image/jpeg",
    sizeBytes: bytes.length,
    sha256: null,
  });
  const put = await fetch(slot.uploadUrl, {
    method: "PUT",
    headers: { "content-type": "image/jpeg" },
    body: bytes,
  });
  if (!put.ok) throw new Error(`upload ${name} → ${put.status}`);
  await call(token, "PUT", `/files/${slot.file.id}/complete`);
  return slot.file.id;
}

const owner = await signIn("reem@elite.academy");
const headCoach = await signIn("omar@elite.academy");
const coach = await signIn("daniel@elite.academy");
const sara = await signIn("sara@elite.academy");
const khalid = await signIn("khalid@elite.academy");
const path = (name) => owner.scopes.find((s) => s.name === name)?.path;
const academy = path("Elite Sports Academy");
const u10 = path("U10 Boys");
const u12 = path("U12 Girls");

const post = (who, body) => call(who.token, "POST", "/community/posts", body);
const comment = (who, targetType, targetId, body, parentCommentId) =>
  call(who.token, "POST", "/community/comments", {
    targetType,
    targetId,
    body,
    ...(parentCommentId ? { parentCommentId } : {}),
  });
const react = (who, targetType, targetId, emoji) =>
  call(who.token, "PUT", "/community/reactions", { targetType, targetId, emoji });

const welcome = await post(owner, {
  scopePath: academy,
  body: "Welcome to the Elite community. Match results, training moments and academy news, for our families only.",
});
const result = await post(headCoach, {
  scopePath: u10,
  body: "U10 Boys won 3–1 this morning. Brilliant passing in the second half. Proud of every one of you.",
  fileIds: [
    await upload(
      headCoach.token,
      "u10-result.jpg",
      await card("U10 3 – 1", "Saturday league · full time", "#0E7C66"),
    ),
    await upload(
      headCoach.token,
      "u10-next.jpg",
      await card("Next match", "Saturday 09:00 · Downtown Sports Park", "#1d4ed8"),
    ),
  ],
  noAthletesConfirmed: true,
});
const training = await post(headCoach, {
  scopePath: u10,
  body: "Training moves to pitch 2 on Tuesday. Same time, bring water.",
});
const share = await post(headCoach, {
  scopePath: u10,
  sharedPostId: welcome.id,
  body: "Worth a read.",
});

const c1 = await comment(
  sara,
  "post",
  result.id,
  "What a match! Adam hasn't stopped talking about it.",
);
await comment(headCoach, "post", result.id, "He earned it. See you Tuesday.", c1.id);
await comment(khalid, "post", result.id, "Well done boys 👏");
await comment(sara, "post", training.id, "Thanks coach, noted.");
for (const [who, emoji] of [
  [sara, "❤️"],
  [khalid, "👏"],
  [owner, "🔥"],
  [coach, "💪"],
])
  await react(who, "post", result.id, emoji).catch(() => undefined);
await react(sara, "post", welcome.id, "❤️");
await react(headCoach, "post", welcome.id, "👏");
await react(sara, "comment", c1.id, "😂").catch(() => undefined);
await call(sara.token, "PUT", "/community/follows", { scopePath: u10, on: true });

// Stories: one photo, one clip (the local stand-in plays a public test stream).
const story = await post(headCoach, {
  kind: "story",
  scopePath: u10,
  fileIds: [
    await upload(
      headCoach.token,
      "story.jpg",
      await card("Full time", "U10 Boys 3 – 1", "#b45309"),
    ),
  ],
  noAthletesConfirmed: true,
});
let clipStory = null;
let live = null;
if (headCoach.home.video) {
  const up = await call(headCoach.token, "POST", "/community/clips");
  clipStory = await post(headCoach, {
    kind: "story",
    scopePath: u10,
    clipAssetRef: up.assetRef,
    noAthletesConfirmed: true,
  });
  const clip = await call(owner.token, "POST", "/community/clips");
  await post(owner, {
    scopePath: academy,
    body: "Highlights from the weekend.",
    clipAssetRef: clip.assetRef,
    noAthletesConfirmed: true,
  });
  const pre = await call(
    owner.token,
    "POST",
    "/community/live/preflight",
    { scopePath: academy },
    false,
  );
  live = await call(owner.token, "POST", "/community/live", {
    scopePath: academy,
    title: "U12 Girls v City Stars — live",
    cameraExcludesConfirmed: pre.athletesWithoutConsent > 0,
  });
  await comment(sara, "live", live.id, "Come on girls!");
  await comment(khalid, "live", live.id, "Great save!");
  await react(sara, "live", live.id, "🔥");
}

const feed = await call(sara.token, "GET", "/community/feed");
const rail = await call(sara.token, "GET", "/community/stories");
console.log(
  JSON.stringify(
    {
      posts: [welcome.id, result.id, training.id, share.id],
      stories: [story.id, clipStory?.id ?? null],
      live: live?.id ?? null,
      parentSees: { feed: feed.items.length, storyGroups: rail.groups.length },
      u12Path: u12,
    },
    null,
    2,
  ),
);
