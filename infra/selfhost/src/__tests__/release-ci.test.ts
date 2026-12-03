// Academorix file contract:
// Purpose: the one-click release's host document (ACA-3137, RUNBOOK-PROD.md §4b): two closed parameters (Step migrate|restart, Tag 40-hex), valid bash, no `{{` but those two, the migration secrets only as `-e NAME`, restart only on the tag image-tag already names, the health wait on exactly <repo>:<sha>; the document is synthesised in the App stack under its fixed name, updated in place, and names only the stack's region.
// Boundary: synth and bash only, dummy account 000000000000; the script runs only up to its argument checks (no aws, no docker).
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §4b
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { RELEASE, SELFHOST_REGIONS, stackIds, type SelfhostRegion } from "../config.ts";
import { HEALTH_WAIT, RELEASE_STEPS, releaseDocument, releaseScript } from "../release-ci.ts";

const REPO = "000000000000.dkr.ecr.me-south-1.amazonaws.com/academorix/backend-selfhost";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const ROOT = new URL("../../", import.meta.url);

describe("release document: closed parameters, one script", () => {
  const doc = releaseDocument(REPO, "me-south-1");
  const run = doc.mainSteps[0]!.inputs.runCommand;
  const text = JSON.stringify(doc);

  it("takes Step (migrate | restart) and Tag (a full 40-hex sha) only", () => {
    assert.deepEqual([...RELEASE_STEPS], ["migrate", "restart"]);
    assert.deepEqual(Object.keys(doc.parameters), ["Step", "Tag"]);
    assert.deepEqual(doc.parameters.Step.allowedValues, ["migrate", "restart"]);
    assert.equal(doc.parameters.Tag.allowedPattern, "^[0-9a-f]{40}$");
    assert.equal(doc.schemaVersion, "2.2");
    assert.equal(doc.mainSteps.length, 1);
    assert.equal(doc.mainSteps[0]!.action, "aws:runShellScript");
  });

  it("names no document parameter but the two, each once, quoted, as the script's arguments", () => {
    const refs = text.match(/\{\{[^}]*\}\}/g) ?? [];
    assert.deepEqual(refs, ["{{ Step }}", "{{ Tag }}"]);
    assert.ok(run.includes("bash \"$D/release.sh\" '{{ Step }}' '{{ Tag }}' || rc=$?"));
    assert.ok(run.includes('rm -rf -- "${D:?}"'), "a guarded delete of its own folder");
  });

  it("is valid bash, and the wrapper too", () => {
    const script = releaseScript(REPO, "me-south-1").join("\n");
    assert.equal(spawnSync("bash", ["-n"], { input: script, encoding: "utf8" }).status, 0);
    const wrapper = run.join("\n").replace("{{ Step }}", "migrate").replace("{{ Tag }}", SHA);
    const r = spawnSync("bash", ["-n"], { input: wrapper, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });

  it("refuses an unknown step or a short tag before any aws or docker call", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-release-"));
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    for (const tool of ["aws", "docker", "systemctl"]) {
      writeFileSync(join(dir, tool), `#!/usr/bin/env bash\necho ${tool} >> "${calls}"\nexit 99\n`);
      chmodSync(join(dir, tool), 0o755);
    }
    const file = join(dir, "release.sh");
    writeFileSync(file, releaseScript(REPO, "me-south-1").join("\n"));
    const env = { PATH: `${dir}:/usr/bin:/bin` };
    for (const args of [
      ["deploy", SHA],
      ["restart", "main"],
      ["restart", SHA.slice(0, 12)],
      ["migrate", `${SHA}; reboot`],
      [],
    ]) {
      const r = spawnSync("bash", [file, ...args], { encoding: "utf8", env });
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
    }
    assert.equal(readFileSync(calls, "utf8"), "", "no aws, docker or systemctl call");
  });

  it("migrate: the release's migration image, secrets read by NAME and passed only as -e NAME", () => {
    const script = releaseScript(REPO, "me-south-1");
    const runLine = script.find((l) => l.includes("docker run --rm")) ?? "";
    assert.ok(runLine.endsWith('"$REPO:migrate-$TAG"'), runLine);
    for (const v of ["DB_ADMIN_USER", "DB_ADMIN_PASSWORD", "DB_APP_PASSWORD"]) {
      assert.ok(runLine.includes(` -e ${v} `), v);
      assert.ok(!runLine.includes(`$${v}`), `${v} never on the command line`);
    }
    assert.ok(
      script.some((l) => l.includes("--secret-id academorix/selfhost/production/rds-master")),
    );
    assert.ok(script.some((l) => l.includes("--secret-id academorix/selfhost/production/db-app")));
    assert.ok(script.includes("  unset MS"));
    // No value is echoed: no echo / printf of a secret variable, no xtrace.
    for (const l of script) {
      assert.doesNotMatch(l, /set -x|xtrace/);
      if (/^\s*(echo|printf)\b/.test(l.trim()))
        assert.doesNotMatch(l, /\$(MS|DB_ADMIN_PASSWORD|DB_APP_PASSWORD|DB_ADMIN_USER)\b/, l);
    }
  });

  it("restart: only the tag image-tag names, then waits for <repo>:<sha> to answer /health", () => {
    const script = releaseScript(REPO, "me-south-1").join("\n");
    const guard = script.indexOf('if [ "$CUR" != "$TAG" ]');
    const restart = script.indexOf("systemctl restart academorix");
    assert.ok(guard > 0 && restart > guard, "the image-tag check comes before the restart");
    assert.match(script, /--name \/academorix\/selfhost\/production\/image-tag /);
    assert.match(script, /jq -r '\.\[0\]\.Config\.Image'\)" = "\$REPO:\$TAG"/);
    assert.match(script, /fetch\('http:\/\/127\.0\.0\.1:8080\/health'\)/);
    assert.match(script, new RegExp(`seq 1 ${HEALTH_WAIT.attempts}\\)`));
    assert.match(script, /not healthy .* after 300 s/);
  });

  for (const region of SELFHOST_REGIONS)
    it(`names only its own region (${region})`, () => {
      const t = JSON.stringify(releaseDocument(REPO.replace("me-south-1", region), region));
      for (const other of SELFHOST_REGIONS.filter((r) => r !== region))
        assert.ok(!t.includes(other), `${other} in the ${region} document`);
      assert.ok(t.includes(`REGION=${region}`));
    });
});

describe("release document in the App stack", () => {
  const synthApp = (extra: Record<string, unknown>) => {
    const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
      context: Record<string, unknown>;
    };
    const app = new App({
      context: { ...cdkJson.context, account: "000000000000", ...extra },
      outdir: mkdtempSync(join(tmpdir(), "selfhost-release-synth-")),
    });
    buildSelfhostApp(
      app,
      (k) => app.node.tryGetContext(k) as unknown,
      () => {},
    );
    const stack = app.synth().getStackByName(stackIds.app);
    return stack.template as {
      Resources: Record<string, { Type: string; Properties: Record<string, unknown> }>;
      Outputs: Record<string, { Description?: string }>;
    };
  };

  for (const [extra, region] of [
    [{ region: "me-south-1" }, "me-south-1"],
    [{ region: "eu-south-1", interimEu: "true" }, "eu-south-1"],
  ] as [Record<string, unknown>, SelfhostRegion][])
    it(`has one Command document named ${RELEASE.document}, updated in place (${region})`, () => {
      const t = synthApp(extra);
      const docs = Object.values(t.Resources).filter((r) => r.Type === "AWS::SSM::Document");
      assert.equal(docs.length, 1);
      const p = docs[0]!.Properties;
      assert.equal(p.Name, "academorix-shp-release");
      assert.equal(p.DocumentType, "Command");
      assert.equal(p.UpdateMethod, "NewVersion");
      assert.ok(JSON.stringify(p.Content).includes(`REGION=${region}`));
      const outs = Object.values(t.Outputs).map((o) => o.Description ?? "");
      assert.ok(outs.some((d) => d.includes("SELFHOST_RELEASE_ROLE_ARN")));
      assert.ok(outs.some((d) => d.includes("SELFHOST_INSTANCE_ID")));
    });

  it("refuses an OIDC provider ARN of another account or another issuer", () => {
    assert.throws(
      () =>
        synthApp({
          githubOidcProviderArn:
            "arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com",
        }),
      /this account's GitHub OIDC provider/,
    );
    assert.throws(
      () =>
        synthApp({ githubOidcProviderArn: "arn:aws:iam::000000000000:oidc-provider/example.com" }),
      /this account's GitHub OIDC provider/,
    );
  });
});

// CTO ruling 3 Dec (checked live: use_immutable_subject true, include_claim_keys
// [repo, context, job_workflow_ref]): the role trusts this one subject and nothing else.
const FULL_SUBJECT =
  "repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/selfhost-release.yml@refs/heads/main";

describe("release role trust subject", () => {
  it("is the repository's immutable subject for selfhost-release.yml from main, in full", () => {
    assert.equal(RELEASE.subject, FULL_SUBJECT);
    assert.ok(!/[*?]/.test(RELEASE.subject), "no wildcard");
    assert.ok(
      RELEASE.subject.startsWith("repo:academorix@298895523/academorix-legacy@1394036842:"),
    );
    assert.ok(
      RELEASE.subject.endsWith(
        ":job_workflow_ref:academorix/academorix-legacy/.github/workflows/selfhost-release.yml@refs/heads/main",
      ),
    );
    assert.ok(RELEASE.subject.includes(":environment:production:"));
    assert.ok(!RELEASE.subject.includes("figentra"), "the repository owner is academorix");
  });

  for (const region of ["me-south-1", "eu-south-1"] as SelfhostRegion[])
    it(`is the role's only sub condition, StringEquals, in the synthesised App stack (${region})`, () => {
      const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
        context: Record<string, unknown>;
      };
      const app = new App({
        context: {
          ...cdkJson.context,
          account: "000000000000",
          region,
          ...(region.startsWith("eu-") ? { interimEu: "true" } : {}),
        },
        outdir: mkdtempSync(join(tmpdir(), "selfhost-release-trust-")),
      });
      buildSelfhostApp(
        app,
        (k) => app.node.tryGetContext(k) as unknown,
        () => {},
      );
      const t = app.synth().getStackByName(stackIds.app).template as {
        Resources: Record<string, { Type: string; Properties: Record<string, unknown> }>;
      };
      const roles = Object.values(t.Resources).filter(
        (r) => r.Type === "AWS::IAM::Role" && r.Properties.RoleName === RELEASE.roleName,
      );
      assert.equal(roles.length, 1);
      const doc = roles[0]!.Properties.AssumeRolePolicyDocument as {
        Statement: { Condition: Record<string, Record<string, unknown>> }[];
      };
      assert.equal(doc.Statement.length, 1);
      assert.deepEqual(Object.keys(doc.Statement[0]!.Condition), ["StringEquals"]);
      assert.equal(
        doc.Statement[0]!.Condition.StringEquals!["token.actions.githubusercontent.com:sub"],
        FULL_SUBJECT,
      );
    });
});
