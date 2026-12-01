import { isLocalApi, API_URL } from "../api/support/env";
import { expect, openConsole, test } from "../support/console-test";
import { toast } from "../support/ui";

/*
 * Pilot video journey (match video analysis with the FAKE provider): a coach starts the analysis
 * for a match, uploads the recording, the run completes, the events timeline shows, the coach
 * corrects one event and removes another (and brings it back), a mark jumps the player to its
 * time, the Assistant is asked about the match, and a failed run is tried again.
 *
 * RUNS ON THE TESTBED ONLY, against LOCAL services: a seeded `encore run` (the demo world: Elite
 * Sports Academy) and the console build, like every spec under apps/academorix/journeys/src/__tests__/console. Nothing here
 * starts a server. Local services use the fake providers: the fake video runner (an instant,
 * scripted result), the fake storage (parts in the local private bucket) and no real email, text
 * or push. The file skips itself against a deployed API.
 *
 * PLAYWRIGHT PROJECT: apps/academorix/journeys/playwright.config.ts has no project whose testDir is ./pilot
 * today (the build lane adds one, see pilot/coach-day.spec.ts for the entry). Run:
 *   pnpm --filter @academorix/journeys exec playwright test --project=pilot src/__tests__/pilot/video.spec.ts
 *
 * PRECONDITION (the journey skips itself, with the reason, when it does not hold): the flag
 * `video.analysis` is ON for Elite Sports Academy. In a local run it is off by default (on in
 * staging only) and only a platform operator with a second factor can turn it on for an academy
 * (support operator flags), so the person who prepares the local database does that once. The
 * demo world has no operator account, so this file never tries to.
 *
 * Data discipline: one analysis exists per fixture and team, and a shared one cannot be changed.
 * The journey takes the first fixture of the coach's teams that has NO analysis yet; when every
 * fixture already has one it continues with a match still in review, and skips when none is left
 * (the reason says to reset the local database). It leaves the match in review (nothing is
 * approved or shared, so no family sees anything) and brings back the event it removed.
 *
 * Not covered here, by design: the REAL runner and the real bucket (never in e2e); the failed run
 * itself (the fake runner never fails: backend/retry.test.ts proves the server side on the
 * testbed), so the failed-run-and-retry path below drives the SCREEN with the match response
 * rewritten as failed in the browser (page.route) while the retry request is answered by the
 * browser too. That half is labelled in the test name.
 */

test.describe.configure({ mode: "serial" });

// E2E safety (the lead's guard): LOCAL services only, never staging or any deployed host.
test.beforeAll(() => {
  test.skip(!isLocalApi, "pilot e2e runs against local services only, never a deployed host");
});

/** What the first test learned, for the rest of the file. */
const run: {
  fixtureId: string | null;
  matchId: string | null;
  /** The match already had its video when the journey found it. */
  startedWithVideo: boolean;
  skipReason: string | null;
} = { fixtureId: null, matchId: null, startedWithVideo: false, skipReason: null };

interface MatchRow {
  id: string;
  status: string;
}

/** A synthetic recording: zero bytes in a 2 KiB file. The fake runner returns its scripted result whatever the bytes are, and the file holds no person. */
const CLIP = { name: "pilot-match.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) };

const videoPath = (fixtureId: string) => `/competition/video/${fixtureId}`;

test.describe("pilot video journey (coach Daniel Costa)", () => {
  test.use({ persona: "consoleCoach" });

  test.beforeEach(() => {
    test.skip(run.skipReason !== null, run.skipReason ?? "");
  });

  test("finds a match of his teams to analyse", async ({ page }) => {
    // The same two reads the console makes: his teams' fixtures, then each fixture's analysis.
    const fx = await page.request.get(`${API_URL}/competition/fixtures`, {
      params: { oursOnly: "true", when: "results" },
    });
    expect(fx.ok(), `GET /competition/fixtures: ${fx.status()}`).toBe(true);
    const body = (await fx.json()) as { fixtures?: { id: string }[] } | { id: string }[];
    const fixtures = (Array.isArray(body) ? body : (body.fixtures ?? [])).slice(0, 25);
    if (!fixtures.length) {
      run.skipReason = "the coach has no completed match in the seed to analyse";
      test.skip(true, run.skipReason);
    }

    let inReview: { fixtureId: string; match: MatchRow } | null = null;
    for (const f of fixtures) {
      const r = await page.request.get(`${API_URL}/video/matches`, {
        params: { fixtureId: f.id },
      });
      if (!r.ok()) {
        // not_found: the feature is off for this academy (the flag, or no access to the fixture).
        if (!run.fixtureId && !inReview) {
          run.skipReason =
            `video analysis is not available here (GET /video/matches answered ${r.status()}): ` +
            "turn the flag video.analysis on for Elite Sports Academy as an operator, then rerun";
          test.skip(true, run.skipReason);
        }
        continue;
      }
      const { matches } = (await r.json()) as { matches: MatchRow[] };
      if (!matches.length) {
        run.fixtureId = f.id;
        break;
      }
      if (!inReview && matches[0]!.status === "review")
        inReview = { fixtureId: f.id, match: matches[0]! };
    }
    if (!run.fixtureId && inReview) {
      run.fixtureId = inReview.fixtureId;
      run.matchId = inReview.match.id;
      run.startedWithVideo = true;
    }
    if (!run.fixtureId) {
      run.skipReason =
        "every match of the coach's teams already has an analysis that is not in review: " +
        "reset the local database (re-seed) and rerun";
      test.skip(true, run.skipReason);
    }
  });

  test("starts the analysis and uploads the recording; the run completes", async ({ page }) => {
    test.skip(run.startedWithVideo, "this match already has its video and its result");
    await openConsole(page, videoPath(run.fixtureId!));
    await expect(
      page.getByRole("heading", { name: "Match video analysis", level: 1 }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Start analysis" }).click();
    await expect(page.getByText("Upload the match")).toBeVisible();

    // The picker is a hidden file input behind the "Choose video" button.
    await page.locator('input[type="file"][aria-label="Choose video"]').setInputFiles(CLIP);
    await expect(toast(page, "Video uploaded. The analysis has started.")).toBeVisible({
      timeout: 30_000,
    });
    // The fake runner answers at once: the match is ready for review, nothing is shared.
    await expect(page.getByText("Ready for your review").first()).toBeVisible();
    await expect(page.getByText("Shared with families")).toHaveCount(0);
  });

  test("the events timeline shows what the run found, with marks along the video", async ({
    page,
  }) => {
    await openConsole(page, videoPath(run.fixtureId!));
    const events = page.getByRole("heading", { name: "Events" }).first();
    await expect(events).toBeVisible();
    await expect(page.getByText(/\d+ found/).first()).toBeVisible();

    const marks = page.getByRole("group", { name: "Events along the video" });
    await expect(marks).toBeVisible();
    const first = marks.getByRole("button").first();
    await expect(first).toBeVisible();
    // Every mark says what and when: "Shot at 05:12".
    const label = (await first.getAttribute("aria-label")) ?? "";
    expect(label).toMatch(/ at \d{2}:\d{2}/);
  });

  test("a mark jumps the player to its time", async ({ page }) => {
    await openConsole(page, videoPath(run.fixtureId!));
    const marks = page.getByRole("group", { name: "Events along the video" });
    const mark = marks.getByRole("button").last();
    const time = /at (\d{2}:\d{2}(?::\d{2})?)$/.exec(
      (await mark.getAttribute("aria-label")) ?? "",
    )?.[1];
    expect(time, "the mark's label ends with its time").toBeTruthy();
    await mark.click();
    // The match panel (its own copy of the video is optional) follows the jump.
    await expect(page.getByText(`Moment ${time}`)).toBeVisible();
  });

  test("the coach corrects an event, and the row says it was changed by him", async ({ page }) => {
    await openConsole(page, videoPath(run.fixtureId!));
    const correct = page.getByRole("button", { name: /^Correct the event at / }).first();
    await expect(correct).toBeVisible();
    await correct.click();

    // The row turns into the form; the time is the one thing changed.
    await page.getByLabel("Time in the video").fill("00:07");
    await page.getByRole("button", { name: "Save correction" }).click();
    await expect(toast(page, "Event corrected.")).toBeVisible();
    await expect(page.getByText("You corrected").first()).toBeVisible();
    await expect(page.getByText(/changed by you/).first()).toBeVisible();
  });

  test("the coach removes an event and brings it back with Undo", async ({ page }) => {
    await openConsole(page, videoPath(run.fixtureId!));
    const before = await page.getByRole("button", { name: /^Remove the event at / }).count();
    expect(before).toBeGreaterThan(0);

    await page
      .getByRole("button", { name: /^Remove the event at / })
      .last()
      .click();
    const confirm = page.getByRole("alertdialog", { name: /^Remove the .* at / });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Remove", exact: true }).click();
    // "Shot at 05:12 removed", with Undo.
    const removedToast = toast(page, / at \d{2}:\d{2}(?::\d{2})? removed/);
    await expect(removedToast).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove the event at / })).toHaveCount(
      before - 1,
    );
    await expect(page.getByText(/removed events?, kept 30 days/)).toBeVisible();

    // Undo: the toast's own action puts it back in the timeline.
    await removedToast.getByRole("button", { name: "Undo" }).click();
    await expect(toast(page, "Event brought back.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove the event at / })).toHaveCount(before);
  });

  test("ask about this match: the Assistant opens here, and an answer with times jumps the video", async ({
    page,
  }) => {
    await openConsole(page, videoPath(run.fixtureId!));
    await page.getByTestId("assistant-button").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await panel.getByTestId("assistant-input").fill("When were the shots in this match?");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    const reply = panel.getByTestId("assistant-reply").last();
    await expect(reply).toBeVisible();

    // A local run has no model provider (and the academy's AI is off by default), so the honest
    // answer is the reason there is none. When an answer with clock times does come, each time is a
    // button that jumps the player; the jump logic itself is proven by the pure tests
    // (assistant/video-times.test.ts) and the service tests, so this half only asserts the page.
    const jumps = reply.getByRole("button", { name: /^Jump the video to / });
    if ((await jumps.count()) === 0) {
      test.info().annotations.push({
        type: "assistant",
        description: "no model locally: no answer with times to jump from; reason shown instead",
      });
      await expect(reply).toContainText(
        /turned off for this academy|not available right now|provider isn't set up yet|AI-generated draft|No match times/,
      );
      return;
    }
    const name = (await jumps.first().getAttribute("aria-label")) ?? "";
    const time = /to (\S+)$/.exec(name)?.[1];
    await jumps.first().click();
    await page.keyboard.press("Escape");
    await expect(page.getByText(`Moment ${time}`)).toBeVisible();
  });

  test("a failed run offers Try again, and the retry starts it over (the screen, with the failure and the retry answered in the browser)", async ({
    page,
  }) => {
    // The route below needs the match id: learn it from the list when the earlier steps did not.
    if (!run.matchId) {
      const list = await page.request.get(`${API_URL}/video/matches`, {
        params: { fixtureId: run.fixtureId! },
      });
      run.matchId = ((await list.json()) as { matches: MatchRow[] }).matches[0]?.id ?? null;
    }
    test.skip(!run.matchId, "no analysis to show as failed");
    const id = run.matchId;
    let failed = true;
    // Rewrite this match's reads as a failed run until the retry is pressed; the retry itself is
    // answered here too, with the real match as the server last described it (ready for review).
    await page.route(`**/video/matches/${id ?? ""}*`, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() === "POST" && url.pathname.endsWith("/retry")) {
        failed = false;
        const real = await (
          await route.fetch({ method: "GET", url: req.url().replace(/\/retry.*$/, "") })
        ).json();
        return route.fulfill({ json: real });
      }
      if (req.method() !== "GET" || /\/(events|identities|calibration|moment)/.test(url.pathname))
        return route.fallback();
      const res = await route.fetch();
      const real = (await res.json()) as Record<string, unknown>;
      if (!failed) return route.fulfill({ response: res, json: real });
      return route.fulfill({
        response: res,
        json: {
          ...real,
          status: "failed",
          videoState: "stored",
          tries: 1,
          job: {
            ...(real.job as object | undefined),
            status: "failed",
            errorCode: "runner_failed",
          },
        },
      });
    });
    await openConsole(page, videoPath(run.fixtureId!));
    await expect(page.getByText("The analysis didn't finish").first()).toBeVisible();
    await expect(page.getByText(/tried at most three times/)).toBeVisible();

    await page.getByRole("button", { name: "Try again" }).first().click();
    await expect(toast(page, "The analysis has started again.")).toBeVisible();
    await expect(page.getByText("The analysis didn't finish")).toHaveCount(0);
  });
});
