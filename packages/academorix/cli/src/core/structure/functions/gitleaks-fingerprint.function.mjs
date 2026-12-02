// Academorix file contract:
// Purpose: recognises a gitleaks fingerprint pinned to a commit (`<commit>:<path AT that commit>:<rule id>:<line>`, the form .gitleaksignore holds) so the structure rewriters leave its historical fields as written: the path is where the file was in that old commit, so a move must never re-point it (ACA-2958 wb2, the .gitleaksignore defect of 49994c3966).
// Boundary: pure; reads nothing and writes nothing.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)

/**
 * A gitleaks fingerprint pinned to a commit, on a line of its own: the full commit id, the path at that commit, the
 * rule id and the line number. A commit-less fingerprint (`<path>:<rule>:<line>`, gitleaks' directory mode) names a
 * path in the scanned tree, not history, and is not matched.
 */
export const PINNED_FINGERPRINT = /^([0-9a-f]{40}):(\S+):([A-Za-z0-9_.-]+):(\d+)[ \t\r]*$/;

/**
 * Whether a line is a gitleaks fingerprint pinned to a commit.
 * @param {string} line
 * @returns {boolean}
 */
export const isPinnedFingerprint = (line) => PINNED_FINGERPRINT.test(line);

/**
 * The historical fields of every pinned fingerprint in a text: from the line's start to the colon before the rule id
 * (commit and path), as offsets into `text`. A rewriter claims these spans first, so no path rewrite lands in them.
 * @param {string} text
 * @returns {{ start: number, end: number }[]}
 */
export function fingerprintSpans(text) {
  const spans = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const m = PINNED_FINGERPRINT.exec(line);
    if (m) spans.push({ start: at, end: at + m[1].length + 1 + m[2].length });
    at += line.length + 1;
  }
  return spans;
}
