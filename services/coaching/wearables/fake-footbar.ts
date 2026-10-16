import { recordingFetch, type FetchMatch } from "../../lib/fakes";
import { setFootbarFetchForTests } from "./config";
import { fakeFootbar } from "./recorded-footbar";

/*
 * Laravel-style Footbar fake for `encore test` (`Http::fake()` at Footbar's fetch seam): every
 * request is recorded as `{ method, url, body }` and answered from the recorded fixtures
 * (`fakeFootbar()`: token, session list / detail, EPTS streams). `failNext` makes the next call
 * (or the next matching `match`) reject like a dropped connection; the fixtures' `tokenAnswers`
 * script token-endpoint replies (`invalid_grant`, rotated refresh tokens).
 *
 *   const footbar = fakeFootbarProvider();
 *   footbar.fixtures.tokenAnswers.push(() => tokenJson({ error: "invalid_grant" }, 400));
 *   footbar.assertSent({ url: "/v1/session/detail/" });
 *   afterEach(restoreAllFakes);
 */
export function fakeFootbarProvider() {
  const fixtures = fakeFootbar();
  const { fetch, calls } = recordingFetch("footbar", fixtures.fetch);
  setFootbarFetchForTests(fetch);
  return {
    fixtures,
    sent: () => calls.sent(),
    failNext: (reason?: string, match?: FetchMatch) => calls.failNext(reason, match ?? null),
    failWhen: (match: FetchMatch, reason?: string) => calls.failWhen(match, reason),
    assertSent: (m: FetchMatch) => calls.assertSent(m),
    assertNotSent: (m: FetchMatch) => calls.assertNotSent(m),
    assertSentCount: (n: number, m?: FetchMatch) => calls.assertSentCount(n, m),
    assertNothingSent: () => calls.assertNothingSent(),
    restore: () => setFootbarFetchForTests(null),
  };
}
