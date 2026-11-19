// The classic renderer must not change (plan sites-builder-2026-11-12 §11, review F10): the whole
// served document of a classic site, `<head>` included, is compared with a snapshot taken from the
// build before the redesigned renderer existed. Only what a rebuild changes on its own is
// normalised: hashed asset names, the build id and the contents of Next's own scripts (their
// flight payload names chunks by hash; inline ones are dropped). JSON-LD is kept verbatim. Pure, so it is unit-tested too.

/** The document with build-specific noise removed. */
export function normalizeDocument(html) {
  return (
    html
      // Next's own inline scripts (flight payload, streaming boot) are dropped whole: how many it
      // writes depends on streaming timing (one more on some runs), and none of them is ours.
      .replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (_m, attrs, body) =>
        /type="application\/ld\+json"/.test(attrs)
          ? `<script${attrs}>${body}</script>`
          : /\bsrc=/.test(attrs)
            ? `<script${attrs}></script>`
            : "",
      )
      .replace(/\/_next\/static\/[^"')\s]+/g, "/_next/static/~")
      .replace(/[?&]dpl=[^"'&\s]+/g, "")
      .replace(/"buildId":"[^"]+"/g, '"buildId":"~"')
  );
}

/**
 * How many `async` chunk tags Next writes into `<head>` follows how the bundle is split (it grew
 * and shrank with the revamp's code) and is no part of the classic markup: a run of them is one.
 * Applied to the served document AND to the stored snapshot, so the snapshot stays the base's bytes.
 */
export const oneChunkTag = (doc) =>
  doc.replace(
    /(<script src="\/_next\/static\/~" async=""><\/script>)(?:\s*<script src="\/_next\/static\/~" async=""><\/script>)+/g,
    "$1",
  );
