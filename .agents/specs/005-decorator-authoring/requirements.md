# Requirements Document

## Intake

**Problem:** Decorator authoring for dependency injection is configured in this repository
but has never been executed. The one preset that enables it silently breaks field
injection, covers a single runtime out of the seven this repository builds for, and has
zero consumers — so the first member to adopt it discovers the failure at run time, on a
device, after the code typechecked clean. The problem is an unproven authoring path that
looks supported, not "add a decorators export".

**Risk class:** standard — an externally visible contract (a new published export subpath
on a platform-tier package) plus changes to shared toolchain presets that every opting
member compiles through, across six applications and two bundlers. No money, credentials
or personal data, so not critical; far more than one reversible behaviour, so not low.

**Lifecycle path:** full spec, both review gates. A `--quick` path was rejected because
ADR-0009 makes the unproven toolchain a gate on this work in as many words — _"If the
optional decorators subpath ships, that spike gates it"_ — and a gate that is decided
inside a checklist is a gate nobody reviews. The export subpath is also irreversible once
a second member imports it, which is the case the design gate exists for.

## Discovery

**Current behaviour:** Nothing in this repository authors dependency injection with
decorators, and nothing can. `packages/os/container` does not exist — it was copied in,
parked, and then deleted — so there is no `@stackra/container` and therefore no
`/decorators` subpath to import. The toolchain that would support such a subpath exists
in three places and is consumed by nobody: `@stackra/typescript-config/decorators` turns
on TypeScript's legacy decorator syntax and parameter-type metadata emission,
`@stackra/oxlint-config/decorators` relaxes the two lint rules that would break it, and
`@stackra/vitest-config/preset-decorators` plus the `decorators` option on
`@stackra/tsdown-config` request the same transform from oxc. A repository-wide grep finds
no `tsconfig.json`, lint config or test config that references any of the three, so no
gate in this repository exercises the decorator path at all.

Three concrete gaps sit in that unexercised configuration. First, the TypeScript decorator
preset does not set `useDefineForClassFields`, and it inherits `target: ES2022`, where the
option defaults to `true`; a probe compilation run in this session confirms that a
declared, uninitialised class field is then emitted as a real class field, which creates an
own property whose value is `undefined` on every instance — with the option set to `false`
the declaration is erased entirely. Field injection therefore fails at run time while
typechecking clean. Second, the decorator preset extends the library preset only, so no
decorator configuration exists for the `native`, `worker`, `react`, `node`, `next`, `vite`
or `encore` roles; the library preset also injects `types: ["node", "vitest/globals"]`,
which is wrong for a React Native application. Third, no `babel.config.js` and no
`metro.config.js` exists anywhere in the repository, neither Expo application imports a
metadata polyfill at its entry point, and neither declares one as a dependency — so the
Metro path has no decorator support of any kind today.

TypeScript itself is not the obstacle. A probe compiled with the installed TypeScript
7.0.2 accepted `experimentalDecorators` and `emitDecoratorMetadata`, emitted `__param`
wrappers for a constructor parameter decorator and emitted a `design:paramtypes` entry.
What is unproven is every step after `tsc`: the rolldown transform, the test-runner
transform, and Metro under Hermes.

**Repository topology:** The toolchain presets live at
`packages/tooling/typescript/src/` (`decorators.json`, `base.json`, `library.json`,
`stackra-base.json`, `native.json`, `node.json`, `react.json`, `worker.json`,
`encore.json`, `vite.json`, `next.json`, `vite-node.json`) with their subpaths declared in
`packages/tooling/typescript/package.json`; the lint preset at
`packages/tooling/oxlint/src/decorators.json`; the bundler option at
`packages/tooling/tsdown/src/index.ts`; the test-runner preset at
`packages/tooling/vitest/src/vitest-decorators.ts` and `packages/tooling/vitest/src/setup.ts`.
The decorators subpath itself would land in `packages/os/container`, which does not exist
yet and is built by spec 003 over the primitives spec 002 defines. `packages/os/` today
holds `contracts`, `metadata` and `testing` only. The applications that would consume
decorator authoring are `apps/academorix/{console,landing,coach,family}` and
`apps/figentra/{console,landing}`; `coach` and `family` are Expo applications extending
`@stackra/typescript-config/native`.

**Dependencies:** `typescript ^7.0.2` (default catalog and `catalog:build`),
`reflect-metadata ^0.2.2` (default catalog, already documented there as a runtime
dependency of the vitest decorators preset), `tsdown ^0.23.0` (`catalog:build`),
`vitest ^5.0.1` and `oxlint ^1.85.0` (`catalog:quality`), `expo ^57.0.24` and
`react-native ~0.86.3` (`catalog:mobile`), `vite ^8.3.0` and `next ^16.3.6`
(`catalog:frontend`) — every one read from `pnpm-workspace.yaml`. Upstream spec
dependency: 002-definition-primitives, which defines the explicit authoring functions this
spec's decorators must produce identical output to.

**Ownership:** `release-operations` owns the TypeScript presets — `base.json`'s own file
contract header names that owner and states that a compiler-option change is a toolchain
change requiring an ADR. `package-steward` owns a new export subpath.
`dependency-steward` owns any catalog entry a bundler transform would need.
`architecture-guardian` owns the decorator-free-core invariant ADR-0009 records.

**Constraints:** ADR-0009 (Accepted) decision 6 — decorators are one authoring syntax, not
the architecture, and the container core needs no decorator syntax setting; the same ADR's
follow-up section makes the unproven toolchain an explicit gate on shipping the subpath and
names the missing class-field option. ADR-0022 governs the exports map and what the root
entry point may re-export. ADR-0010 governs file naming and one-symbol-per-file export
discipline. ADR-0004 and ADR-0021 govern layer and tier direction. ADR-0032 governs import
specifiers. ADR-0034 governs test placement. ADR-0011 governs the file contract header and
TSDoc. `.agents/rules/versions.md` requires every version to come from a catalog.
`packages/tooling/typescript/src/base.json`'s change policy requires an ADR for a
compiler-option change.

**Sources:**

| Source                                                                                                                     | What it established                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 7                                                      | The two decorator flavours, that parameter decorators exist only in the legacy flavour, the four named toolchain gaps, and the claim that the spike has never been run.        |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Parts 0, 6, §A.2–A.3                                        | What the decorators are sugar over; decision I-7; this spec's assigned scope and its dependency on 002.                                                                        |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md` (Accepted)                                                            | Decision 6 (optional subpath, no decorator setting in the core) and the follow-up clause making the spike a gate and naming the missing class-field option.                    |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                                                         | The exports-map rule and that the root entry point re-exports a curated set rather than everything.                                                                            |
| `packages/tooling/typescript/src/decorators.json`                                                                          | It extends `library.json`, sets `experimentalDecorators` and `emitDecoratorMetadata`, and sets no class-field option.                                                          |
| `packages/tooling/typescript/src/{base,library,stackra-base,native}.json`                                                  | `target: ES2022` and `verbatimModuleSyntax: true` on the baseline; `library.json` injects `types: ["node","vitest/globals"]`; `native.json` carries no decorator settings.     |
| `packages/tooling/typescript/package.json`                                                                                 | The published subpaths — eleven role presets, one decorators preset, no per-role decorator variant.                                                                            |
| `node_modules/.bin/tsc` probe run in this session (scratchpad, `target: ES2022`)                                           | TypeScript 7.0.2 accepts legacy decorators, emits `__param` and `design:paramtypes`; a declared uninitialised field is emitted as a class field unless the option is `false`.  |
| `node -e` probe run in this session                                                                                        | A class-field declaration creates an own property with value `undefined`; without the declaration the own property is absent — the mechanism by which field injection is lost. |
| `grep -rln "typescript-config/decorators"`, `"oxlint-config/decorators"`, `"preset-decorators"` (excluding `node_modules`) | Zero consumers of all three decorator presets — no repository gate exercises the decorator path.                                                                               |
| `find . -name "babel.config.*" -o -name "metro.config.*"` (excluding `node_modules`)                                       | Neither file exists anywhere in the repository.                                                                                                                                |
| `apps/academorix/coach/{index.ts,tsconfig.json,package.json}`                                                              | The Expo entry point imports no metadata polyfill, the app extends the `native` preset, and no polyfill or transform package is declared.                                      |
| `git log --oneline 8646ab6 c654b95` and `ls packages/os`                                                                   | The container package was parked and then deleted; `packages/os/` holds `contracts`, `metadata`, `testing`.                                                                    |
| `pnpm-workspace.yaml`                                                                                                      | Every pinned version quoted under Dependencies above, and that `reflect-metadata` already has a catalog entry.                                                                 |
| `node tools/spec/spec-status.mjs --json`                                                                                   | The specs root is `.agents/specs`, and `005-decorator-authoring` exists at stage `empty`.                                                                                      |
| `.agents/agents/README.md`                                                                                                 | The owner of each concern named above.                                                                                                                                         |

## Introduction

ADR-0009 settled that dependency injection in this repository is authored by calling
explicit definition functions, and that decorators — `@Injectable`, `@Inject` — are an
optional convenience that produces the same result. That decision makes the core portable:
because nothing in the core requires a decorator, the container compiles and runs on a
Hermes engine that has never heard of decorator metadata, and React Native stops being a
platform blocker and becomes an opt-in question.

The convenience still has to work for the members that want it. Today it does not, and the
way it fails is the expensive kind: the configuration exists, it typechecks, and it breaks
at run time. A class that declares a field for injection compiles into a class that
overwrites that field with `undefined` on every construction. A member that wants
decorators on any runtime other than a plain library gets no configuration at all. An Expo
application gets nothing whatsoever, because the bundler it uses is not the TypeScript
compiler and nobody has configured it. And the step that would have caught all three — an
executable proof that a decorated class actually resolves, run once per runtime — has never
been run, in this repository or the one this work came from.

This spec makes the proof the first thing that happens and the gate on everything after it.
A decorator preset is published for a runtime only once the proof records that runtime as
working; a runtime the proof cannot support is recorded as such, and the explicit
definition functions are named as the authoring path there. That is a better outcome than a
preset that exists and quietly does not work, because it is a fact a reader can act on.

The spec then fixes the class-field defect, extends decorator configuration to the runtimes
this repository actually builds for, settles the Metro path one way or the other, and adds
the optional export subpath under the discipline ADR-0022 sets — separate from the root
entry point, so that a member's import line discloses that it depends on decorator syntax,
and so that a member that never imports it never pays for it.

The single invariant running through all of it is the one ADR-0009 recorded: the core does
not require a decorator. Every criterion below is compatible with a consumer that never
imports the decorators subpath at all.

**Users:**

- **Package Author** — the person or agent writing dependency-injection wiring inside a
  workspace package, choosing between the explicit definition functions and decorators.
- **Toolchain Owner** — `release-operations`, who owns the shared presets and answers for
  a compiler-option change.
- **Expo Application Author** — the person or agent working in `apps/academorix/coach` or
  `apps/academorix/family`, whose bundler is not the TypeScript compiler.
- **Reviewer** — the person deciding whether a member's decorator adoption is safe to merge.

**Business outcome:** A member that wants Nest-shaped authoring syntax can adopt it on any
runtime where it has been demonstrated to work, and is told which runtimes those are before
adopting rather than after shipping.

**In scope:** the executable proof of the decorator toolchain per runtime and its recorded
result; the class-field defect that destroys field injection; decorator configuration for
each runtime role this repository builds for; the React Native and Metro path or its
recorded refusal; the optional decorators export subpath, its separation from the root
entry point, and its behavioural equivalence to the explicit definition functions.

**Out of scope:**

- The explicit definition functions themselves — spec 002 defines them; this spec requires
  equality with them, it does not specify them.
- The container runtime, scopes and disposal — spec 003.
- Module and application composition decorators — spec 004 owns that surface, and nothing
  here presumes its shape.
- Provider interception — spec 006; a new capability, not an authoring question.
- TC39 standard decorators as the authoring flavour — they have no parameter decorator
  form, so an injection site cannot be expressed in them; this is a language-level fact,
  not a preference.
- Reading compiler-emitted parameter types to decide what to inject — ADR-0009 decision 1
  settled that dependencies are declared explicitly; reintroducing inference here would
  reverse it silently.
- Putting decorator settings in the repository baseline preset — it would switch every
  member, including the ones that will never use dependency injection, to the legacy
  parsing flavour.
- Migrating the deleted container package's decorator implementation — it was removed
  deliberately; this is a fresh, much smaller surface.

**Measurable success:** The recorded proof holds one result for every runtime named in the
Glossary, with no blank entries (criteria 1.2 and 1.3). A member applying a decorator
preset constructs a class using field injection and reads the injected dependency back
(criterion 2.1). The container package builds and typechecks with no decorator syntax
setting enabled when only its root entry point is imported (criterion 5.3). Every published
authoring form has a passing equivalence test against its explicit-definition counterpart
(criterion 8.2).

## Glossary

| Term                       | Definition                                                                                                                                                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decorator Authoring Layer  | The optional, separately imported part of the Container Package that offers class and injection-site decorators and turns a decorated class into a Provider Descriptor.                                                                                     |
| Container Package          | The platform-primitive member that publishes the dependency-injection authoring and resolution surface. Built by a separate spec; addressed here only where this spec adds to its published surface.                                                        |
| Definition Surface         | The explicit dependency-injection definition functions that are the Container Package's required authoring path, published from its root entry point. Specified by spec 002; treated here as a fixed reference point.                                       |
| Provider Descriptor        | The value an authoring call produces describing one provider: its kind, its token, the tokens it depends on, its scope and its implementation.                                                                                                              |
| Token                      | The stable string-identified handle that names one injectable dependency, as the Definition Surface defines it.                                                                                                                                             |
| Injection Site             | The position in a decorated class at which one dependency is requested: a constructor parameter or a declared field.                                                                                                                                        |
| Property Injection         | Assignment of a dependency to a declared class field rather than to a constructor parameter.                                                                                                                                                                |
| Runtime Target             | One execution environment this repository builds for and for which a configuration preset exists: Node, Encore, Cloudflare Worker, browser under Vite, browser under Next, React Native under Metro, and the test runner.                                   |
| Legacy Decorator Syntax    | The TypeScript decorator flavour that has a form for an injection site on a constructor parameter.                                                                                                                                                          |
| Standard Decorator Syntax  | The TC39 decorator flavour, which has no form for an injection site on a constructor parameter.                                                                                                                                                             |
| Toolchain Preset Set       | The shared configuration presets this repository publishes for compilation, linting, bundling and testing, together with their documentation.                                                                                                               |
| Decorator Preset           | One member of the Toolchain Preset Set that enables Legacy Decorator Syntax for exactly one Runtime Target.                                                                                                                                                 |
| Repository Baseline Preset | The compilation preset every other preset in the Toolchain Preset Set extends, applied to every workspace member whether or not that member uses dependency injection.                                                                                      |
| Toolchain Proof            | The executable investigation that constructs a decorated class on each Runtime Target and records what happened. This is the spike ADR-0009 names as the gate on shipping the Decorator Authoring Layer; it has never been run.                             |
| Proof Report               | The recorded output of the Toolchain Proof: one entry per Runtime Target, stating whether decorator authoring works there and what failed when it does not.                                                                                                 |
| Metro Bundler              | The bundler an Expo App uses, which applies its own transforms rather than the TypeScript compiler's.                                                                                                                                                       |
| Expo App                   | A workspace member built for React Native through the Metro Bundler.                                                                                                                                                                                        |
| Workspace Quality Gate     | The repository's combined lint, format-check, type-check, test and validation step, run under the task names the repository task vocabulary defines. A requirement naming the Workspace Quality Gate is satisfied when the gate reports the stated outcome. |
| Catalog                    | The repository's central version declaration, the only place a dependency version is stated.                                                                                                                                                                |
| Package Author             | The person or agent writing dependency-injection wiring inside a workspace package.                                                                                                                                                                         |
| Toolchain Owner            | The owner of the Toolchain Preset Set, who answers for a compiler-option change.                                                                                                                                                                            |

## Requirements

### Requirement 1: Prove the decorator toolchain before any member depends on it

**User Story:** As the Toolchain Owner, I want a decorated class actually constructed on
every Runtime Target before any Decorator Preset is published, so that an unsupported
Runtime Target is a recorded fact rather than a discovery made by the first member that
adopts it.

#### Acceptance Criteria

1. THE Toolchain Proof SHALL construct a class authored with Legacy Decorator Syntax and an Injection Site on a constructor parameter, on each Runtime Target named in the Glossary.
2. WHEN the Toolchain Proof finishes on a Runtime Target, THE Proof Report SHALL record for that Runtime Target whether the decorated class produced a Provider Descriptor equal to the one the equivalent Definition Surface call produced.
3. WHEN the Toolchain Proof finishes on a Runtime Target, THE Proof Report SHALL record for that Runtime Target whether compiler-emitted constructor parameter type information is readable at run time.
4. IF the Toolchain Proof fails to construct the decorated class on a Runtime Target, THEN THE Proof Report SHALL record that Runtime Target as unsupported together with the step that failed.
5. WHILE the Proof Report holds no entry for a Runtime Target, THE Toolchain Preset Set SHALL withhold a Decorator Preset for that Runtime Target.
6. WHEN the Workspace Quality Gate runs, THE Workspace Quality Gate SHALL invoke the Toolchain Proof.
7. IF the Toolchain Proof produces a result for a Runtime Target that differs from the entry recorded in the Proof Report, THEN THE Workspace Quality Gate SHALL fail naming that Runtime Target.

### Requirement 2: Keep a field-injected dependency readable after compilation

**User Story:** As a Package Author, I want a dependency assigned to a declared field to be
readable on the constructed instance, so that a class which typechecks clean does not fail
at run time with an undefined dependency.

#### Acceptance Criteria

1. WHERE a member applies a Decorator Preset, WHEN a class that declares an Injection Site on a field is constructed, THE Decorator Authoring Layer SHALL make the injected dependency readable from that field.
2. IF a class authored with the Decorator Authoring Layer declares an Injection Site on a field whose Token no provider registers, THEN THE Decorator Authoring Layer SHALL reject construction with an error naming the class and the field.
3. THE Toolchain Preset Set SHALL carry an executable test that constructs a class using Property Injection and fails when the injected dependency reads as undefined.
4. WHEN the Toolchain Proof runs on a Runtime Target, THE Toolchain Proof SHALL include a class using Property Injection in the result it records for that Runtime Target.

### Requirement 3: Publish one Decorator Preset per Runtime Target a member opts into

**User Story:** As a Package Author, I want a Decorator Preset that matches the Runtime
Target my member builds for, so that opting into decorator authoring does not force me to
give up the compilation settings my Runtime Target requires.

#### Acceptance Criteria

1. WHERE a member requests decorator authoring for a Runtime Target, WHILE the Proof Report records that Runtime Target as supported, THE Toolchain Preset Set SHALL publish a Decorator Preset for that Runtime Target.
2. WHERE a member applies a Decorator Preset for a Runtime Target, THE Decorator Preset SHALL apply each setting that the Toolchain Preset Set's non-decorator preset for the same Runtime Target applies.
3. IF a Decorator Preset omits a setting that its Runtime Target's non-decorator preset applies, THEN THE Workspace Quality Gate SHALL fail naming the Decorator Preset and the omitted setting.
4. WHILE a member applies no Decorator Preset, THE Toolchain Preset Set SHALL keep Standard Decorator Syntax available to that member.
5. IF a member that applies no Decorator Preset contains Legacy Decorator Syntax, THEN THE Workspace Quality Gate SHALL fail naming the file that contains it.
6. THE Repository Baseline Preset SHALL apply the same decorator parsing flavour to a member that uses dependency injection and to a member that does not.

### Requirement 4: Settle the React Native path, one way or the other

**User Story:** As an Expo Application Author, I want a stated answer on whether decorator
authoring works under the Metro Bundler, so that I either configure my application once or
use the Definition Surface knowingly instead of finding out on a device.

#### Acceptance Criteria

1. WHERE an Expo App opts into decorator authoring, WHEN the Metro Bundler bundles that Expo App, THE Expo App SHALL construct a class authored with the Decorator Authoring Layer.
2. WHERE an Expo App opts into decorator authoring, THE Toolchain Preset Set SHALL publish the bundler transform configuration that Expo App applies, including the order in which the transforms run.
3. IF the Metro Bundler fails to construct a class authored with the Decorator Authoring Layer after the published bundler transform configuration is applied, THEN THE Proof Report SHALL record React Native as an unsupported Runtime Target together with the step that failed.
4. WHILE the Proof Report records React Native as unsupported, THE Toolchain Preset Set SHALL state the Definition Surface as the authoring path for an Expo App in its published documentation.
5. THE Toolchain Preset Set SHALL declare each third-party transform package that decorator authoring requires through the Catalog.

### Requirement 5: Keep the decorators entry point optional and separate

**User Story:** As a Reviewer, I want a member's dependency on decorator syntax visible in
its import lines and its configuration, so that I can tell from the diff whether a member
has taken on that dependency.

#### Acceptance Criteria

1. THE Container Package SHALL publish the Decorator Authoring Layer from a subpath distinct from its root entry point.
2. THE root entry point of the Container Package SHALL re-export exactly the Definition Surface.
3. WHILE a consumer imports only the root entry point of the Container Package, THE Container Package SHALL build and typecheck under the Repository Baseline Preset with no decorator syntax setting enabled.
4. IF a member imports the Decorator Authoring Layer while applying no Decorator Preset, THEN THE Workspace Quality Gate SHALL fail naming the member and the Decorator Preset its Runtime Target requires.
5. WHERE a class is authored with the Decorator Authoring Layer, THE Decorator Authoring Layer SHALL produce a Provider Descriptor equal to the one the equivalent Definition Surface call produces.
6. IF the Decorator Authoring Layer publishes an authoring form with no equivalent Definition Surface call, THEN THE Workspace Quality Gate SHALL fail naming that authoring form.

### Requirement 6: Take every dependency from a stated Token, never from an inferred type

**User Story:** As a Package Author, I want each dependency named by a Token at its
Injection Site, so that a decorated class resolves the same way on an engine that carries
no run-time type information as on one that does.

#### Acceptance Criteria

1. THE Decorator Authoring Layer SHALL take each dependency of a decorated class from a Token stated at that dependency's Injection Site.
2. IF an Injection Site of a decorated class states no Token, THEN THE Decorator Authoring Layer SHALL reject that class with an error naming the class and the position of the Injection Site.
3. WHILE compiler-emitted parameter type information is unavailable at run time, THE Decorator Authoring Layer SHALL produce the same Provider Descriptor it produces when that information is available.
4. THE Decorator Authoring Layer SHALL record for each decorated class the same Token identity string that the Definition Surface records for the equivalent provider.

### Requirement 7: State which Runtime Target is supported and on what evidence

**User Story:** As a Reviewer, I want each published Decorator Preset to name its Runtime
Target and the Proof Report entry behind it, so that I can check an adoption against
evidence instead of against a filename.

#### Acceptance Criteria

1. THE Toolchain Preset Set SHALL state for each published Decorator Preset the Runtime Target that Decorator Preset applies to.
2. THE Toolchain Preset Set SHALL state for each published Decorator Preset the Proof Report entry that established support for that Runtime Target.
3. IF a published Decorator Preset names a Runtime Target the Proof Report does not record as supported, THEN THE Workspace Quality Gate SHALL fail naming the Decorator Preset and the Runtime Target.
4. WHEN the Decorator Authoring Layer publishes an authoring form, THE Container Package SHALL document the equivalent Definition Surface call for that authoring form.

## Non-Functional Requirements

### Requirement 8: Verification

**User Story:** As a Reviewer, I want the decorator path exercised by the same gate that
runs on every change, so that a later toolchain upgrade cannot silently reintroduce the
failure this spec removes.

#### Acceptance Criteria

1. WHEN the Workspace Quality Gate runs, THE Workspace Quality Gate SHALL report no lint, format-check, type-check, test or validation failure for a member that applies a Decorator Preset.
2. THE Decorator Authoring Layer SHALL carry an executable equivalence test for each authoring form it publishes, comparing the Provider Descriptor that authoring form produces to the one the equivalent Definition Surface call produces.
3. IF a change to a Decorator Preset alters a compiler option that the Repository Baseline Preset sets, THEN THE Toolchain Preset Set SHALL carry a reference to an accepted architecture decision record for that alteration before that change merges.
4. WHEN the Toolchain Proof runs, THE Toolchain Proof SHALL complete each Runtime Target it is configured for within 10 minutes on a single continuous-integration runner.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts. Not "the record is updated".             |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient". |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.               |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                        |
| Explicit conditions         | Triggers and states are stated, never implied.                                  |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                  |
| One thought per requirement | No compound behaviour behind a single number.                                   |
| No escape clauses           | No "where possible", "if feasible", "as appropriate", "if practical".           |
| No absolutes                | No "never", "always", "all", "100%", "every conceivable".                       |
| Solution-free               | What the system does, not the class, table, queue or library that does it.      |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                               |

### Worked examples

| Defect           | Rejected                                                                                            | Accepted                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vague            | The system shall quickly process requests                                                           | WHEN a request is received, THE System SHALL process it within 200ms                                                                    |
| Vague            | The interface shall be user-friendly                                                                | WHEN a validation error occurs, THE Console SHALL display the failing field name and the correction required                            |
| Passive          | Records shall be archived nightly                                                                   | WHILE the archive window is open, THE Archiver SHALL move records older than 90 days to cold storage                                    |
| Pronoun          | WHEN the job finishes, THE Runner SHALL notify it                                                   | WHEN a job finishes, THE Runner SHALL publish a `job.completed` event to the Notification Service                                       |
| Escape clause    | THE System SHALL retry the payment where possible                                                   | IF a payment attempt returns a retryable error, THEN THE Payment Service SHALL retry the attempt up to 3 times with exponential backoff |
| Absolute         | THE System SHALL never lose a message                                                               | IF the broker acknowledgement is not received within 5s, THEN THE Publisher SHALL re-enqueue the message with the same idempotency key  |
| Compound         | WHEN a user signs up, THE System SHALL create an account and send a welcome email and start a trial | Three criteria, one per behaviour                                                                                                       |
| Solution-bearing | THE System SHALL store sessions in Redis with a 30-minute TTL                                       | WHILE a session has been idle for less than 30 minutes, THE Session Service SHALL treat the session as active                           |
| Negative         | THE System SHALL NOT accept an expired token                                                        | IF a presented token has passed its expiry timestamp, THEN THE Gateway SHALL reject the request with status 401                         |
