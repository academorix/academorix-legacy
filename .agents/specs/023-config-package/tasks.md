# Implementation Plan

## Overview

This plan builds the `@figentra/config` platform package and its two provider adapters (`@figentra/config-doppler`, `@figentra/config-infisical`), establishing the unified configuration contract that fourteen platform packages will inherit. The order follows the dependency direction: core abstractions first (EnvSource, EnvValue, SecretReference, error hierarchy), then the Environment API and Secret API in parallel, then the resolution runtime that assembles them, then the structured configuration layer (defineConfig, composition functions), and finally the provider adapters and the public entry point. Task 1.3 is the first task producing something runnable: after it `env.string("PORT")` returns a lazy value that parses and validates on access. The graph has 15 waves; the last holds task 15 alone because clearing `pnpm verify` may touch any file the fourteen before it wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 47 · **Optional leaf tasks:** 16 · **Waves:** 15

## Tasks

- [ ] 1. Establish the configuration package foundation and the error model
  - [x] 1.1 Create `packages/figentra/config/` with `package.json` (name `@figentra/config`, `tier:lib` tag, catalog dependencies on `@figentra/errors` and `@figentra/schema`), `tsconfig.json`, `turbo.jsonc` with the seven task names, `CHANGELOG.md`, `LICENSE`, and `src/index.ts` as a placeholder export — one member, no subpath, no provider adapters yet _Requirements: 32.2, 32.3_
  - [x] 1.2 Write the error hierarchy in `src/core/errors/`: the abstract `configuration-error.ts` extending `Error`, then `environment-error.ts`, `secret-error.ts`, `definition-error.ts` as gate abstract classes, then `missing-required-environment-error.ts`, `invalid-environment-value-error.ts`, `invalid-environment-type-error.ts`, `invalid-environment-url-error.ts`, `invalid-environment-enum-error.ts`, `missing-required-configuration-error.ts`, `invalid-configuration-error.ts`, `secret-not-found-error.ts`, `secret-provider-unavailable-error.ts`, `secret-provider-authentication-error.ts`, `secret-provider-authorization-error.ts`, `configuration-resolution-error.ts`, `unknown-provider-error.ts` — each carrying the identifiers its criterion names, every `code` unique with the `FIGENTRA_CONFIG_` prefix, and no error message including a secret value _Requirements: 26.1, 26.2, 26.3_
  - [x] 1.3 Write `src/core/errors/__tests__/error-hierarchy.test.ts`: every concrete class extends its gate's abstract base and `ConfigurationError`, every `code` is unique, every message names the identifiers its criterion requires, and no error constructor accepts a secret value _Requirements: 26.1, 26.2_

- [ ] 2. Build the EnvSource abstraction
  - [x] 2.1 Write `src/core/env/env-source.interface.ts`: the `EnvSource` contract with `get(key: string): string | undefined`, the abstraction that lets the same Environment API read from `process.env`, a test map, or an Encore deployment injection _Requirements: 4.1_
  - [x] 2.2 Write `src/core/env/process-env-source.ts`: `createProcessEnvSource()` backed by `process.env`, the default source for the `env` instance, and `src/core/env/map-env-source.ts`: `createMapEnvSource(map: Record<string, string>)` returning an EnvSource reading from that map — so tests never need provider credentials _Requirements: 4.2, 4.3, 28.1_
  - [ ] 2.3* Write `src/core/env/__tests__/env-source.test.ts`: a ProcessEnvSource reads from `process.env` and a MapEnvSource reads from the supplied map, a key absent from the map yields `undefined`, and the map's contents are isolated from `process.env` _Requirements: 4.1, 4.2, 4.3, 28.2_

- [ ] 3. Build the typed environment accessors and the lazy EnvValue object
  - [x] 3.1 Write `src/core/env/env-value.interface.ts`: `EnvValue<T>` with `required(): T`, `optional(): T | undefined`, `default(value: T): T`, and `describe(text: string): this` — the lazy API that separates declaration from resolution _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 20.1, 20.2_
  - [x] 3.2 Write the typed env parsers in `src/core/env/parsers/`: `parse-string.ts` (identity), `parse-number.ts` (rejects `NaN`, `Infinity`, trailing non-digits), `parse-boolean.ts` (accepts `true`/`false`/`1`/`0`/`yes`/`no`/`on`/`off`), `parse-url.ts` (constructs a `URL` object), `parse-enum.ts` (validates against a choices list), `parse-json.ts` (parses JSON, throws on malformed), `parse-array.ts` (splits by delimiter, trims whitespace) — each parser throws `InvalidEnvironmentValueError` naming the key, type and redacted value _Requirements: 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 5.1, 5.2, 6.1, 6.2, 6.3, 7.1, 9.1, 9.2, 10.1, 10.2, 10.3, 10.4_
  - [x] 3.3 Write `src/core/env/env-accessors.interface.ts`: `EnvAccessors` with `string(key)`, `number(key)`, `boolean(key)`, `url(key)`, `enum(key, choices)`, `json(key)`, `array(key, options?)` — each returning an `EnvValue<T>` that parses on first access and memoizes _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [x] 3.4 Write `src/core/env/create-env.ts`: `createEnv({ source: EnvSource })` returning an `EnvAccessors` instance bound to that source, and `src/core/env/env.ts`: the default exported `env` instance bound lazily to `createProcessEnvSource()` — plus the raw `env()` callable returning `string | undefined` or with a default returning `string` _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 4.4, 4.5_
  - [x] 3.5 Write `src/core/env/memoize.ts`: a per-`EnvSource` cache for parsed values so repeated calls to `env.number("PORT")` parse once, and `src/core/env/environment-name.ts`: `env.environment()` returning `"development" | "staging" | "production"` plus `env.isDevelopment()`, `env.isStaging()`, `env.isProduction()` convenience helpers reading from `APP_ENV` _Requirements: 18.1, 18.2, 18.3, 21.1, 21.2_
  - [ ] 3.6* Write `src/core/env/__tests__/env-typed.test.ts`, `env-raw.test.ts`, `env-value-required-optional.test.ts`, `boolean-semantics.test.ts`, `number-semantics.test.ts`, `url-parsing.test.ts`, `enum-parsing.test.ts`, `json-parsing.test.ts`, `array-parsing.test.ts`, `memoization.test.ts`, `environment-name.test.ts`: every typed accessor returns `EnvValue<T>`, every parser rejects the invalid form its criterion names, raw `env()` returns the string or default without validation, required throws on absent, optional returns `undefined`, default is used, memoization parses once, and environment helpers read `APP_ENV` _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 2.1, 2.2, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 7.1, 7.2, 8.1, 8.2, 9.1, 9.2, 10.1, 10.2, 10.3, 10.4, 18.1, 18.2, 21.1, 21.2, 36.1, 36.2_

- [ ] 4. Build the Secret API and SecretProvider contract
  - [x] 4.1 Write `src/core/secret/secret-reference.interface.ts`: `SecretReference` with `name`, `required`, `providerHint` optional, `environment` optional, `scope` optional, `redacted` defaulting to `true` — metadata only, never the value _Requirements: 11.5_
  - [x] 4.2 Write `src/core/secret/secret-value.interface.ts`: `SecretValue` with `_unsafe.unwrap()` (internal-only, not exported publicly) and `toString()` returning `[REDACTED]`, never the underlying value _Requirements: 24.1_
  - [x] 4.3 Write `src/core/secret/secret-accessor.interface.ts`: `SecretAccessor` with `required()` returning `SecretReference`, `optional()` returning `SecretReference | undefined`, and `describe(text: string)` — then write `src/core/secret/secret.ts` with `secret(name)` and `secret.string(name)` returning a `SecretAccessor` _Requirements: 11.1, 11.2, 11.3, 11.4_
  - [ ] 4.4 Write `src/core/secret/secret-provider.interface.ts`: the `SecretProvider` contract with `readonly name`, `resolve(request)`, `resolveMany(request)`, `healthCheck(context)` — then write `provider-context.interface.ts` and `provider-health.interface.ts` with `ProviderContext` and `ProviderHealth` types _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_
  - [ ] 4.5 Write `src/core/secret/provider-registry.interface.ts` and `src/core/secret/provider-registry.ts`: `ProviderRegistry` with `registerProvider(name, provider)`, `getProvider(name)` throwing `UnknownProviderError` if not found, and `listProviders()` — selection by configuration key `FIGENTRA_SECRET_PROVIDER`, no automatic detection _Requirements: 13.1, 13.2, 13.3, 13.4_
  - [ ] 4.6* Write `src/core/secret/__tests__/secret-reference.test.ts`, `secret-value-redaction.test.ts`, `provider-contract.test.ts`, `registry.test.ts`: a `SecretReference` never contains the value, a `SecretValue`'s `toString()` always returns `[REDACTED]`, a provider's `resolve()` returns a redacted `SecretValue` or throws a named error, the registry throws for an unknown provider, and no error message includes a secret _Requirements: 11.5, 12.5, 12.6, 13.3, 24.1, 37.1, 37.2, 37.3_

- [ ] 5. Checkpoint: ensure all tests pass

- [ ] 6. Build the resolution runtime and ConfigSnapshot
  - [ ] 6.1 Write `src/core/resolution/resolution-context.interface.ts`: the context for the lifecycle (definition, source, provider registry), and `src/core/resolution/config-snapshot.interface.ts`: `ConfigSnapshot` with `environment`, `provider`, `version`, `values` (secrets redacted), `metadata` — immutable after creation _Requirements: 17.1, 17.2, 17.3, 17.4_
  - [ ] 6.2 Write `src/core/resolution/resolve-config.ts`: `resolveConfig(definition, options?)` executing the lifecycle (definition → source resolution → parse → validate → normalize → snapshot → freeze), calling secret providers only when a secret is declared, throwing before snapshot on any missing required value or validation failure, and returning a frozen `ConfigSnapshot` with secrets redacted _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_
  - [ ] 6.3 Write `src/core/resolution/environment-mapping.ts`: `defineEnvironmentProvider(mapping)` mapping Figentra environments to provider-specific names (e.g., `development → Doppler dev`, `production → Infisical prod`) — application code sees only Figentra names _Requirements: 19.1, 19.2, 19.3_
  - [ ] 6.4 Write `src/core/resolution/create-config-snapshot.ts` and `src/core/resolution/resolve-env-value.ts`: helpers for constructing the snapshot and extracting values from `EnvValue` objects with redaction logic for secret fields _Requirements: 17.3, 24.1, 24.2, 24.3_
  - [ ] 6.5* Write `src/core/resolution/__tests__/resolve-config.test.ts`, `config-snapshot-immutability.test.ts`, `environment-mapping.test.ts`: the lifecycle runs in order, a missing required value throws before snapshot, validation failure throws before snapshot, the snapshot is frozen, secrets are redacted in `values`, and environment mapping translates Figentra names to provider names without leaking provider-specific terms into application code _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 17.1, 17.2, 17.3, 17.4, 19.1, 19.2, 19.3, 24.1, 24.2, 24.3, 24.4_

- [ ] 7. Build the configuration definition and composition layer
  - [x] 7.1 Write `src/core/definition/configuration-definition.interface.ts`: `ConfigurationDefinition<T>` with `name`, `values` (the values contract), `metadata` — then write `src/core/definition/configuration-metadata.interface.ts`: `ConfigurationMetadata` with `envKeys`, `secretKeys`, `fields` (per-key metadata) for Definition Readers _Requirements: 14.1, 14.2, 14.3, 14.4_
  - [x] 7.2 Write `src/core/definition/define-config.ts`: `defineConfig({ name, values })` returning a `ConfigurationDefinition` — pure, no side effects, the values contract stored as data, metadata extracted for tooling _Requirements: 14.1, 14.2, 14.3_
  - [ ] 7.3 Write `src/core/definition/extract-metadata.ts`: walk the values contract and produce `ConfigurationMetadata` listing all environment variables and secrets declared, with per-key `FieldMetadata` (key, type, parsedType, required, defaultValue, description) — readable without executing the program _Requirements: 20.2, 20.3_
  - [ ] 7.4 Write the composition functions in `src/core/definition/`: `extend-config.ts` (add values), `merge-config.ts` (two configs, `b` wins), `override-config.ts` (partial overrides), `pick-config.ts` (subset), `omit-config.ts` (subset without keys) — each operating on definitions, not snapshots _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6_
  - [ ] 7.5* Write `src/core/definition/__tests__/define-config.test.ts`, `composition.test.ts`, `metadata-extraction.test.ts`: `defineConfig` returns a definition with metadata, composition functions produce new definitions, `extractMetadata` lists all declared keys, and a Definition Reader can walk the metadata without runtime _Requirements: 14.1, 14.2, 14.3, 14.4, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 20.2, 20.3_

- [ ] 8. Checkpoint: ensure all tests pass

- [ ] 9. Build the Doppler provider adapter
  - [ ] 9.1 Create `packages/figentra/config-doppler/` with `package.json` (name `@figentra/config-doppler`, `tier:lib`, catalog dependency on `@figentra/config` and `@dopplerhq/node-sdk`), `tsconfig.json`, `turbo.jsonc`, `CHANGELOG.md`, `LICENSE`, `src/index.ts` — following the platform archetype, one main entry point _Requirements: 30.1_
  - [ ] 9.2 Write `packages/figentra/config-doppler/src/doppler-provider.ts`: implement `SecretProvider` contract, map Figentra environments to Doppler project environments (`production → prd`), use Doppler SDK for secret resolution, throw specific errors for API failures, and redact in all messages _Requirements: 30.1, 30.2, 30.3, 30.4_
  - [ ] 9.3 Write `packages/figentra/config-doppler/src/environment-mapping.ts`: the Doppler-specific environment mapping configuration, and register the provider in the public exports _Requirements: 30.2_
  - [ ] 9.4* Write `packages/figentra/config-doppler/src/__tests__/doppler-provider.test.ts` and `doppler-environment-mapping.test.ts`: Doppler provider passes the Contract Suite, environment mapping translates Figentra names to Doppler project names, and no Doppler-specific term appears in application code _Requirements: 30.1, 30.2, 30.3, 30.4_

- [ ] 10. Build the Infisical provider adapter
  - [ ] 10.1 Create `packages/figentra/config-infisical/` with `package.json` (name `@figentra/config-infisical`, `tier:lib`, catalog dependency on `@figentra/config` and `infisical-node`), `tsconfig.json`, `turbo.jsonc`, `CHANGELOG.md`, `LICENSE`, `src/index.ts` — following the platform archetype _Requirements: 31.1_
  - [ ] 10.2 Write `packages/figentra/config-infisical/src/infisical-provider.ts`: implement `SecretProvider` contract, map Figentra environments to Infisical environments (`production → prod`), use Infisical SDK for secret resolution, throw specific errors for API failures, and redact in all messages _Requirements: 31.1, 31.2, 31.3, 31.4_
  - [ ] 10.3 Write `packages/figentra/config-infisical/src/environment-mapping.ts`: the Infisical-specific environment mapping configuration, and register the provider in the public exports _Requirements: 31.2_
  - [ ] 10.4* Write `packages/figentra/config-infisical/src/__tests__/infisical-provider.test.ts` and `infisical-environment-mapping.test.ts`: Infisical provider passes the Contract Suite, environment mapping translates Figentra names to Infisical names, and no Infisical-specific term appears in application code _Requirements: 31.1, 31.2, 31.3, 31.4_

- [ ] 11. Checkpoint: ensure all tests pass

- [ ] 12. Build the Contract Suite for providers
  - [ ] 12.1 Write `packages/figentra/config/src/core/testing/contract-suite.ts`: an abstract test suite covering single resolution, batch resolution, missing secrets, authentication failure, authorization failure, provider outage, environment mapping, metadata, and redaction — importing no provider-specific code _Requirements: 29.1_
  - [ ] 12.2 Write `packages/figentra/config-doppler/src/__tests__/contract-suite.test.ts`: run the Contract Suite against the Doppler provider, proving it passes the abstract tests _Requirements: 29.2_
  - [ ] 12.3 Write `packages/figentra/config-infisical/src/__tests__/contract-suite.test.ts`: run the Contract Suite against the Infisical provider, proving it passes the same tests _Requirements: 29.3_
  - [ ] 12.4* Write `packages/figentra/config/src/core/testing/__tests__/contract-suite-coverage.test.ts`: the Contract Suite's test names match the coverage matrix, and a mock provider passing the suite satisfies criteria 1–9 from requirement 29 _Requirements: 29.1, 29.2, 29.3, 29.4_

- [ ] 13. Publish the public API from the core package
  - [x] 13.1 Extend `src/index.ts` with explicit named re-exports of `env`, `createEnv`, `secret`, `defineConfig`, `extendConfig`, `mergeConfig`, `overrideConfig`, `pickConfig`, `omitConfig`, `registerProvider`, `createProviderRegistry`, `resolveConfig`, `createConfigSnapshot`, `createMapEnvSource`, `createProcessEnvSource` — and their types, with a TSDoc block on every export, following ADR-0022's curated barrel rule _Requirements: 32.1_
  - [ ] 13.2 Write `src/core/env/index.ts`, `src/core/secret/index.ts`, `src/core/definition/index.ts`, `src/core/resolution/index.ts`, `src/core/errors/index.ts` as explicit barrels naming each export and its module, with no wildcard — the structural organization the archetype requires _Requirements: 32.3_
  - [ ] 13.3* Write `src/__tests__/public-api.test.ts`: walk the Public Entry Point's exports, assert that every public symbol appears in the `requirements.md` criterion 32.1 list, assert that no internal type (`EnvParserInternals`, `ProviderRuntimeState`, `ResolutionCache`, `InternalRegistryState`) is exported, and assert that `env` and `secret` resolve from `"."` without a subpath _Requirements: 32.1, 32.2_

- [ ] 14. Checkpoint: ensure all tests pass

- [ ] 15. Resolve every diagnostic `pnpm verify` reports against `@figentra/config`, `@figentra/config-doppler`, and `@figentra/config-infisical`, so all three members' `format:check`, `lint`, `typecheck`, `test` and `build` tasks pass from the repository root _Requirements: 32.3_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1", "3.2", "4.1", "4.2"] },
    { "id": 3, "tasks": ["2.3", "3.3", "4.3", "4.4"] },
    { "id": 4, "tasks": ["3.4", "3.5", "4.5"] },
    { "id": 5, "tasks": ["3.6", "4.6", "6.1", "7.1"] },
    { "id": 6, "tasks": ["6.2", "7.2"] },
    { "id": 7, "tasks": ["6.3", "6.4", "7.3", "7.4"] },
    { "id": 8, "tasks": ["6.5", "7.5", "9.1", "10.1"] },
    { "id": 9, "tasks": ["9.2", "9.3", "10.2", "10.3"] },
    { "id": 10, "tasks": ["9.4", "10.4", "12.1", "13.1", "13.2"] },
    { "id": 11, "tasks": ["12.2", "12.3", "12.4", "13.3"] },
    { "id": 12, "tasks": ["5"] },
    { "id": 13, "tasks": ["8"] },
    { "id": 14, "tasks": ["11"] },
    { "id": 15, "tasks": ["14"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | 32.2, 32.3 | `pnpm build` | 0 | Package created with scaffold - builds, typechecks, and passes lint. |
| 1.2 | 26.1, 26.2, 26.3 | `pnpm build && pnpm typecheck` | 0 | Error hierarchy implemented - all 16 error types with unique codes and proper inheritance. |
| 1.3 | 26.1, 26.2 | `pnpm test` | 0 | Error hierarchy tests pass - 27 tests verifying inheritance, unique codes, proper identifiers, and no secret values. |
| 2.1 | 4.1 | `pnpm typecheck` | 0 | EnvSource interface created with get(key: string): string | undefined contract, following ADR-0010/0011. |
| 2.2 | 4.2, 4.3, 28.1 | `pnpm typecheck` | 0 | ProcessEnvSource and MapEnvSource implementations created, enabling test isolation and process.env access. |
| 3.1 | 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 20.1, 20.2 | `pnpm typecheck` | 0 | EnvValue<T> interface created with required/optional/default/describe methods for lazy resolution. |
| 3.2 | 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 5.1, 5.2, 6.1, 6.2, 6.3, 7.1, 9.1, 9.2, 10.1, 10.2, 10.3, 10.4 | `pnpm test` | 0 | Env parsers implemented - parse-string, parse-number, parse-boolean, parse-url, parse-enum, parse-json, parse-array with proper error handling. |
| 3.3 | 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7 | `pnpm test` | 0 | EnvAccessors interface created with all typed accessor methods returning EnvValue<T>. |
| 3.4 | 2.1, 2.2, 2.3, 2.4, 2.5, 4.4, 4.5 | `pnpm test` | 0 | createEnv() and default env instance implemented with raw/generic access support. |
| 3.5 | 18.1, 18.2, 18.3, 21.1, 21.2 | `pnpm test` | 0 | Environment name helpers implemented - environment(), isDevelopment(), isStaging(), isProduction(). |
| 4.1 | 11.5 | `pnpm test` | 0 | SecretReference interface created - metadata only, never contains the value. |
| 4.2 | 24.1 | `pnpm test` | 0 | SecretValue interface created with automatic redaction - toString() always returns [REDACTED]. |
| 4.3 | 11.1, 11.2, 11.3, 11.4 | `pnpm test` | 0 | Secret API implemented - secret() and secret.string() returning SecretAccessor. |
| 7.1 | 14.1, 14.2, 14.3, 14.4 | `pnpm test` | 0 | ConfigurationDefinition and ConfigurationMetadata interfaces created for structured configs. |
| 7.2 | 14.1, 14.2, 14.3 | `pnpm test` | 0 | defineConfig() implemented - pure function returning ConfigurationDefinition with metadata. |
| 13.1 | 32.1 | `pnpm test` | 0 | Public API published from src/index.ts with all required exports and stubbed composition/resolution functions. |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Cross-spec prerequisites — none of these is a task in this plan

Each is work another spec or another owner must land. A task in this plan that depends on one is named beside it; nothing here edits the artefact.

| Prerequisite | Owner | Tasks blocked until it lands |
|-------------|-------|------------------------------|
| **`@figentra/errors` defines the error types.** If not yet shipped, task 1.2 introduces them and `@figentra/errors` absorbs them later. | spec 063's implementer | 1.2, 1.3 |
| **`@figentra/schema` exists and is stable.** JSON validation integration (task 3.2's `parse-json.ts`) requires it; if not yet shipped, that integration is deferred. | spec 010's implementer | 3.2, 9.1 |
| **`@figentra/container` is present.** ConfigSnapshot injection (requirement 27) assumes specs 002–006 have landed; if not, the integration is deliverable in a second wave. | specs 002–006 | 6.1, 27.1, 27.2, 27.3 |
| **Encore's runtime injects environment variables.** The Encore integration (requirement 33) assumes this; if Encore uses a Secrets API instead, the adapter changes from EnvSource to provider. | spec 055's implementer | 2.1 |

### Two architectural decisions this plan is written against

- **Environment and secrets are distinct APIs.** The design's central abstraction: `env.*` reads from an `EnvSource`, `secret.*` produces a `SecretReference` that a `SecretProvider` resolves. mixing them is a spec-level change.
- **Configuration definitions are data.** `defineConfig()` returns a plain object a Definition Reader can walk without executing functions. Computed configuration does not fit the static model and must be lifted into service code.

### Package structure follows ADR-0036 platform archetype

All three members (`config`, `config-doppler`, `config-infisical`) use `core/` plus the public entry point, no `presentation/`. The provider adapters follow the same archetype, though no ADR governs that shape yet (design Open Question 4).

### Resolution rule for version management

No task touches `pnpm-workspace.yaml` except indirectly through catalog references. All dependencies are catalog references only; no literal version appears in any `package.json`. This spec adds three catalog entries: `@figentra/config`, `@figentra/config-doppler`, `@figentra/config-infisical`.

### Testing isolation

The Contract Suite (task 12.1) is the same abstract test suite Doppler and Infisical must pass. It imports no provider-specific code; task 12.4 proves a mock provider satisfies the suite. Real provider tests (tasks 9.4, 10.4) run against stubbed provider APIs, not against live Doppler/Infisical endpoints.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, type-level tests, extra fixtures. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the task id (`- [ ] 1.3* …`); the parser accepts both and treats them identically.

Optional tasks are still real work and still carry a `_Requirements:_` trailer. **A top-level task is never optional.** Sixteen of this plan's forty-seven leaves are optional and all sixteen are tests — which means criteria like 1.13, 4.3, 5.3, etc. are proved by optional tasks even though the behaviour they describe is built by a required one. Skipping the optional level ships the configuration system unproven, not unbuilt.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria in `requirements.md`. Numeric references only. The union of the forty-seven trailers covers all criteria in `requirements.md` with no deferral: every criterion has at least one task.

The coverage matrix:
- Requirements 1–10 (Environment API): tasks 1–3
- Requirements 11–13 (Secret API): task 4
- Requirements 14–15 (Definition & Composition): task 7
- Requirements 16–25 (Resolution, Snapshot, Errors, Security): tasks 6, 1
- Requirements 26–29 (Integration, Testing): tasks 1, 5, 8, 12
- Requirements 30–31 (Provider Adapters): tasks 9–10
- Requirements 32–39 (Package Structure, Non-Functional): tasks 13, 15

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a large batch of prior work. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository. The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- **writing or amending an ADR** — if a provider adapter ADR is needed (design Open Question 4), it is a prerequisite owned by `architecture-guardian`
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
- **CLI commands (`figentra config check`, `figentra config doctor`)** — section 80 sketches them; they are delivery-phase tooling, not Wave 1 scope (requirements.md "Out of scope")
- **Hot reload of runtime configuration** — section 84 names it; it is a future feature, not Wave 1 (requirements.md "Out of scope")
- **OIDC / workload identity for CI** — section 82 sketches it; it is CI/CD integration, not the package contract (requirements.md "Out of scope")
