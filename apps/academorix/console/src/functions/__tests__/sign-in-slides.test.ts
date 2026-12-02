import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILT_IN_SLIDES,
  builtInSignInSlides,
  isDue,
  isKnownScene,
  readSignInSlides,
} from "../sign-in-slides.function.ts";

const say = (key: string) => `«${key}»`;

test("every built-in slide names a scene the console can draw", () => {
  for (const list of Object.values(BUILT_IN_SLIDES))
    for (const s of list) assert.ok(isKnownScene(s.scene), s.id);
});

test("no served response: the built-in slides, worded by the translator", () => {
  const r = readSignInSlides("signin", say, "2026-11-17");
  assert.deepEqual(r, builtInSignInSlides("signin", say));
  assert.equal(r.slides[0]?.title, "«auth.slide.coach.title»");
});

test("an unknown scene is skipped, a known one is kept", () => {
  const r = readSignInSlides("signin", say, "2026-11-17", {
    slides: [
      { id: "a", scene: "confetti", title: "A", body: "a" },
      { id: "b", scene: "owner", title: "B", body: "b" },
    ],
  });
  assert.deepEqual(
    r.slides.map((s) => s.id),
    ["b"],
  );
});

test("dated slides show only inside their days (the end day included)", () => {
  assert.equal(isDue({ from: "2026-12-01" }, "2026-11-30"), false);
  assert.equal(isDue({ from: "2026-12-01" }, "2026-12-01"), true);
  assert.equal(isDue({ until: "2026-12-01" }, "2026-12-01T23:59:00Z"), true);
  assert.equal(isDue({ until: "2026-12-01" }, "2026-12-02"), false);
  // an unreadable date hides the slide rather than showing it early or never retiring it
  assert.equal(isDue({ from: "1 Dec 2026" }, "2026-12-05"), false);
  assert.equal(isDue({ until: "1 Dec 2026" }, "2026-11-01"), false);
});

test("nothing usable served falls back to the built-in slides", () => {
  const builtIn = builtInSignInSlides("signin", say);
  assert.deepEqual(readSignInSlides("signin", say, "2026-11-17", { slides: [] }), builtIn);
  assert.deepEqual(readSignInSlides("signin", say, "2026-11-17", { nope: 1 }), builtIn);
  assert.deepEqual(readSignInSlides("signin", say, "2026-11-17", "x"), builtIn);
  assert.deepEqual(
    readSignInSlides("signin", say, "2026-11-17", {
      slides: [{ id: "x", scene: "coach", title: "", body: "b" }, null, 3],
    }),
    builtIn,
  );
});

test("sign-up keeps its own offers whatever is served", () => {
  const r = readSignInSlides("signup", say, "2026-11-17", {
    slides: [{ id: "b", scene: "owner", title: "B", body: "b" }],
  });
  assert.deepEqual(
    r.slides.map((s) => s.id),
    ["trial", "founding"],
  );
});

test("a repeated id is shown once", () => {
  const r = readSignInSlides("signin", say, "2026-11-17", {
    slides: [
      { id: "b", scene: "owner", title: "B", body: "b" },
      { id: "b", scene: "coach", title: "C", body: "c" },
    ],
  });
  assert.equal(r.slides.length, 1);
});

test("the Studio's answer (GET /public/console-content, ACA-757): null dates mean always", () => {
  const r = readSignInSlides("signin", say, "2026-12-01", {
    context: "signin",
    slides: [
      { id: "studio", scene: "owner", title: "From the Studio", body: "", from: null, until: null },
      { id: "later", scene: "coach", title: "Later", body: "", from: "2027-01-01", until: null },
    ],
  });
  assert.deepEqual(
    r.slides.map((s) => s.id),
    ["studio"],
  );
});
