import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  flowPersonas,
  flowTags,
  journeyProblems,
  runsOnStaging,
  stagingProblems,
  workflowProblems,
} from "../maestro-staging.function.mjs";

const repo = fileURLToPath(new URL("../../../../../../", import.meta.url));
const read = (path: string) => readFileSync(join(repo, path), "utf8");

const fallback = (p: string) =>
  `'\${typeof EMAIL_${p} !== "undefined" ? EMAIL_${p} : typeof MAESTRO_EMAIL_${p} !== "undefined" ? MAESTRO_EMAIL_${p} : ""}'`;

const flow = (tags: string, body: string, appId = "app.academorix.mobile") =>
  `# header comment: EMAIL_MAYA is only named here\nappId: ${appId}\ntags: [${tags}]\n---\n${body}`;

const staffJourney = flow(
  "journey, staff",
  `- runFlow:\n    file: ../subflows/sign-in-persona.yaml\n    env:\n      EMAIL: ${fallback("REEM")}\n`,
);

const workflows = (personas: string[]) => ({
  github: [
    ...personas.map((p) => `          FALLBACK_EMAIL_${p}: \${{ secrets.EMAIL_${p} }}`),
    `            names="DEMO_PASSWORD ${personas.map((p) => `EMAIL_${p}`).join(" ")}"`,
    `              maestro test ${personas.map((p) => `-e EMAIL_${p}="$EMAIL_${p}"`).join(" ")}`,
  ].join("\n"),
  vault: `for name in DEMO_PASSWORD ${personas.map((p) => `EMAIL_${p}`).join(" ")} E2E_INBOX_DOMAIN; do`,
  eas: `# preview holds MAESTRO_DEMO_PASSWORD, ${personas.map((p) => `MAESTRO_EMAIL_${p}`).join(", ")}`,
});

describe("flow parsing", () => {
  it("reads the tags of the config header only", () => {
    expect(flowTags(flow("journey, push, dev-only", "- tapOn: 'tags: [x]'\n"))).toEqual([
      "journey",
      "push",
      "dev-only",
    ]);
    expect(flowTags("appId: app.academorix.mobile\n---\n- launchApp\n")).toEqual([]);
  });

  it("leaves dev-only and android flows out of the staging runs", () => {
    expect(runsOnStaging(flow("journey, dev-only", ""))).toBe(false);
    expect(runsOnStaging(flow("journey, offline, android", ""))).toBe(false);
    expect(runsOnStaging(flow("journey, smoke", ""))).toBe(true);
    expect(runsOnStaging("appId: app.academorix.mobile\n---\n")).toBe(true);
  });

  it("finds personas in code, not in comments or MAESTRO_ names alone", () => {
    expect(flowPersonas(staffJourney)).toEqual(["REEM"]);
    expect(flowPersonas(flow("journey", "- inputText: ${STAFF_EMAIL}\n"))).toEqual([]);
  });
});

describe("journeyProblems", () => {
  it("passes a journey that signs in by typed e-mail with the EAS fallback", () => {
    expect(journeyProblems("staff.yaml", staffJourney)).toEqual([]);
  });

  it("refuses the dev-client sign-in, a bare ${EMAIL} and a persona without its fallback", () => {
    const text = flow(
      "journey",
      [
        "- runFlow:",
        "    file: ../subflows/sign-in-live.yaml",
        "- runFlow: ../subflows/launch-live.yaml",
        "- inputText: ${EMAIL}",
        "- inputText: ${EMAIL_SARA}",
        "",
      ].join("\n"),
    );
    const problems = journeyProblems("bad.yaml", text);
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).toMatch(/sign-in-live\.yaml/);
    expect(problems.join("\n")).toMatch(/launch-live\.yaml/);
    expect(problems.join("\n")).toMatch(/types \$\{EMAIL\}/);
    expect(problems.join("\n")).toMatch(/EMAIL_SARA without the MAESTRO_EMAIL_SARA fallback/);
  });

  it("refuses the dev client's bundle id", () => {
    expect(
      journeyProblems(
        "push.yaml",
        flow("journey, push", "- tapOn: x\n", "app.academorix.mobile.dev"),
      ),
    ).toEqual([
      "push.yaml: appId app.academorix.mobile.dev is not the staging build's app.academorix.mobile",
    ]);
  });

  it("ignores a dev-only journey whatever it does", () => {
    expect(
      journeyProblems(
        "local.yaml",
        flow("journey, dev-only", "- runFlow: ../subflows/sign-in-live.yaml\n"),
      ),
    ).toEqual([]);
  });
});

describe("workflowProblems", () => {
  it("passes when every persona is passed, has a fallback, is required, exported and listed for EAS", () => {
    expect(workflowProblems(["REEM", "SARA"], workflows(["REEM", "SARA"]))).toEqual([]);
  });

  it("names each place a persona is missing", () => {
    const problems = workflowProblems(["REEM", "SARA"], workflows(["SARA"]));
    expect(problems).toEqual([
      "mobile-e2e.yml: the journeys step does not pass -e EMAIL_REEM",
      "mobile-e2e.yml: no repository-secret fallback for EMAIL_REEM",
      "mobile-e2e.yml: the full run does not require EMAIL_REEM before it starts",
      "vault-secrets: EMAIL_REEM is not exported from Infisical /ci",
      "e2e.yml: MAESTRO_EMAIL_REEM is not listed for the EAS preview environment",
      "mobile-e2e.yml: no suite requires all of DEMO_PASSWORD EMAIL_REEM EMAIL_SARA (the full run needs them all)",
    ]);
  });
});

describe("the repository's journeys and workflows (ACA-74)", () => {
  const dir = "apps/academorix/mobile/__tests__/maestro/journeys";
  const journeys = readdirSync(join(repo, dir))
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => ({ name, text: read(join(dir, name)) }));
  const files = {
    github: read(".github/workflows/mobile-e2e.yml"),
    vault: read(".github/actions/vault-secrets/action.yml"),
    eas: read("apps/academorix/mobile/.eas/workflows/e2e.yml"),
  };

  it("are ready for a staging run", () => {
    const { personas, problems } = stagingProblems(journeys, files);
    expect(problems).toEqual([]);
    expect(personas).toEqual(["HESSA", "LINA", "REEM", "SARA", "ZAIN"]);
  });
});
