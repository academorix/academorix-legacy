/**
 * The device QA allowlist (`scripts/device-qa/allow.json`, ACA-75): accessibility findings a person has
 * reviewed and parked behind a Linear issue, so the audit does not fail on them. The iOS audit
 * (XCUITest `performAccessibilityAudit`) and the Android audit (ATF) read the same file; each
 * entry names its platform. An entry without an issue id or a reason is refused, so nothing is
 * waved through silently.
 *
 * Entry: { platform: "ios" | "android", check, element, issue: "ACA-<n>", reason }
 *   check    iOS: the audit type (contrast, elementDetection, hitRegion, sufficientElementDescription,
 *            dynamicType, textClipped, trait; the others are macOS only); Android: the ATF check class's
 *            simple name (e.g. TextContrastCheck, TouchTargetSizeCheck)
 *   element  a substring of the element's identifier / resource name / label; "*" matches any
 */
export const PLATFORMS = ["ios", "android"];
export const IOS_CHECKS = [
  "contrast",
  "elementDetection",
  "hitRegion",
  "sufficientElementDescription",
  "dynamicType",
  "textClipped",
  "trait",
];

/**
 * @param {unknown} entries the parsed allow.json
 * @returns {string[]} the problems, empty when the file is valid
 */
export function validateAllow(entries) {
  if (!Array.isArray(entries)) return ["allow.json must be an array"];
  const problems = [];
  entries.forEach((e, i) => {
    const at = `entry ${i}`;
    if (typeof e !== "object" || e === null) {
      problems.push(`${at}: not an object`);
      return;
    }
    const { platform, check, element, issue, reason } = /** @type {Record<string, unknown>} */ (e);
    if (!PLATFORMS.includes(/** @type {string} */ (platform)))
      problems.push(`${at}: platform must be one of ${PLATFORMS.join(", ")}`);
    if (typeof check !== "string" || check === "") problems.push(`${at}: check is required`);
    else if (platform === "ios" && !IOS_CHECKS.includes(check))
      problems.push(`${at}: unknown iOS audit type ${check}`);
    else if (platform === "android" && !/^[A-Z][A-Za-z]+Check$/.test(check))
      problems.push(`${at}: an Android check is an ATF check class name (…Check)`);
    if (typeof element !== "string" || element === "") problems.push(`${at}: element is required`);
    if (typeof issue !== "string" || !/^ACA-\d+$/.test(issue))
      problems.push(`${at}: issue must be a Linear id (ACA-<n>)`);
    if (typeof reason !== "string" || reason.trim().length < 10)
      problems.push(`${at}: reason must say why (10+ characters)`);
  });
  return problems;
}
