// Academorix file contract:
// Purpose: recognises a file inside a versioned legal record folder (`…/legal/v<major>.<minor>[.<patch>]/…`: an approved, published legal text whose bytes its SHA256SUMS pins and every acceptance hashes) so the structure rewriters never rewrite inside it: no path in it is re-pointed, and a carry takes development's bytes whole (ACA-2958 wb3, the v1.0.2 CHANGES.md defect of b7bd9e3c13, like the .gitleaksignore fingerprints of gitleaks-fingerprint.function.mjs).
// Boundary: pure; reads nothing and writes nothing.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)

/**
 * A path inside a versioned legal record folder, at any depth: `docs/legal/v1.0.2/CHANGES.md` (development's layout) and
 * `apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md` (Window B's) both match; `docs/legal/drafts/x.md`
 * and `docs/legal/pilot-agreement.md` (not a version folder) do not.
 */
export const LEGAL_RECORD_PATH = /(?:^|\/)legal\/v\d+(?:\.\d+)*\/[^/]/;

/**
 * Whether a repo-relative path is a file inside a versioned legal record folder (its bytes are the record: never
 * rewritten).
 * @param {string | null | undefined} path
 * @returns {boolean}
 */
export const isLegalRecordPath = (path) =>
  typeof path === "string" && LEGAL_RECORD_PATH.test(path.replace(/^\.\//, ""));
