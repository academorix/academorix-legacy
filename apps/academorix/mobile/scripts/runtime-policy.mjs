/**
 * The `runtimeVersion` policy in app.json and the EAS workflows must agree on how a build is matched
 * to an OTA update (runbooks/mobile-release.md section 6.3). Under `appVersion` the runtime is the
 * app version, so a workflow that picks "build or update" by fingerprint can publish an update to
 * builds whose native layer differs. Pure: takes the policy and `{ name: yamlText }`, returns errors.
 */
const FINGERPRINT = /^\s*(type:\s*fingerprint\b|fingerprint_hash:)/;
const has = (lines, re) => lines.some((l) => re.test(l));

export function workflowRuntimeErrors(policy, workflows) {
  const errors = [];
  for (const [name, text] of Object.entries(workflows)) {
    const lines = text.split("\n").filter((l) => !l.trimStart().startsWith("#"));
    if (policy !== "fingerprint" && has(lines, FINGERPRINT))
      errors.push(
        `${name}: matches builds by fingerprint, but runtimeVersion.policy is "${policy}"; match by runtime_version instead`,
      );
    const decidesUpdate =
      has(lines, /^\s*type:\s*update\b/) && has(lines, /^\s*type:\s*get-build\b/);
    if (policy === "appVersion" && decidesUpdate && !has(lines, /^\s*runtime_version:/))
      errors.push(
        `${name}: chooses build vs update with get-build but does not filter on runtime_version`,
      );
  }
  return errors;
}
