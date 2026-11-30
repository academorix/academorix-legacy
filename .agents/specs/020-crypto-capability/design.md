# Design Document — `@stackra/crypto` (spec 020)

## Overview

`@stackra/crypto` is one workspace member, `packages/os/crypto`, with two capabilities and one shared core (ADR-0055 Decision 1). **Encryption** (Requirements 1–11) turns a Plaintext into a Ciphertext Envelope, turns it back, and reads which Data Key protects an envelope without holding any Data Key. **Hashing** (Requirements 12–22) turns a credential into a Digest, verifies a credential against a Digest **and reports in the same answer whether that Digest is behind the configuration**, and describes a Digest from the Digest alone. The **Shared Core** (Requirement 23) holds the four things both capabilities used to write separately: the Secret Source port under `CRYPTO_SECRET_SOURCE`, the Random Source port, the one constant-time comparison, and the strict Base64 codecs with the secret-name rule. One security review of `src/core/` therefore covers every credential path in the member.

**Commands MUST be defined using defineConsoleCommand from @stackra/console.** Each capability publishes a Command Table (spec 030), and every CLI command the Crypto Package contributes uses that registration mechanism. The reference's `key:generate` command printed key material and reported actions it did not perform; that command is out of scope, but the pattern it demonstrates — console commands live in the console package, not in the capability — is the pattern this member follows when it later contributes its own commands. Command family files live in `src/core/commands/`, one per family, with `command-table.ts` as the frozen assembly.

This document is a consolidation of the former spec 020 design (encryption) and the former spec 018 design (hashing). Their components, orderings, properties and tests are carried over unchanged wherever the consolidation does not force a change; the changes it does force are listed under "What the consolidation changed" below, each with its reason. Property numbering is contiguous: Properties 1–48 are the former 020 properties in their original order, Properties 49–110 are the former 018 properties 1–62 renumbered by +48, and Properties 111–115 are new for Requirement 23. Every criterion reference to former-018 material uses the new numbers (018's `N.M` is `(N+11).M`).

**Approach:** the Shared Core owns every primitive that touches secret material or randomness; `src/encryption/` and `src/hashing/` each import only the Shared Core and never each other; each published entry point has its own flat tsdown key and its own distinctly named source file, so importing one capability loads nothing that belongs only to the other.

**Key trade-off:** encryption's envelope, ordering and failure taxonomy, and hashing's verification ordering and outdatedness rule, are written once each and give a Driver Author almost no freedom — a Driver cannot choose its envelope, cannot hold a key, cannot choose what a failure says, and a Hasher cannot compare without deriving. What is bought is that both references' central defects (a second, incompatible implementation of one capability; a safety helper present and unreachable) are not things a contributor can write. What is given up is a drop-in path for a remote-key encryption Driver (it implements `Encryption` directly and reuses the envelope codec) and a small amount of per-algorithm speed (hashing re-derives and compares itself rather than calling each library's `verify`).

### Research summary

`requirements.md`'s two `## Discovery` sections established what the repository does today and catalogued the fourteen encryption and eighteen hashing reference defects with `file:line` citations. The two source designs re-read every cited line; this summary keeps their findings and records what the consolidation re-checked.

**Carried from the former 020 design (encryption), unchanged.**

- **The reference's unauthenticated path is the `else` branch** (`encryption.service.ts:253–258`: GCM, otherwise CBC), and its factory's `cipher.includes('gcm')` (`encryption-factory.service.ts:117`) is the mirror-image substring defect. Remedy: algorithm and version dispatch are lookups in closed frozen records with no default branch and no substring test.
- **`resolveKey` had three fallbacks** ending in `Buffer.alloc` plus a truncating copy (`aes-gcm.driver.ts:202–218`), and `validateKey` then checked a length the allocation guaranteed. Remedy: one decode-and-check function with one return path.
- **Lenient base64 decoders do not throw** — Node's `Buffer.from(s, "base64")` silently skips out-of-alphabet characters — so criterion 6.4 cannot be "decode and catch". Remedy: an alphabet-and-shape test plus a decode/re-encode canonicality check before the length check. The consolidation moves this codec into the Shared Core and writes it without `Buffer`, so it is portable (below).
- **The Encoded Form** is four `.`-separated segments with a clear, authenticated header, shaped by criterion 5.8 (Key Identifier readable without decrypting) and criterion 3.5 (the version readable before anything else). It follows the JWE Compact Serialization's structure reduced to what Requirement 3 asks, with JWA's `A256GCM` spelling, and stops short of JOSE's header dictionary.
- **The `2 ** 32` default Encryption Budget** is the widely cited invocation limit for AES-GCM under a 96-bit random nonce; the primary text was not read (Open Question 4).
- **Spec 013's shapes** (`.agents/specs/013-keyed-provider-resolution/design.md`): `defineKeyed(token, { keys, defaultKey })`, a Key Entry `{ driver, config? }`, a Driver Configuration asserted to be a closed `JsonValue`, and `defineDriver(TOKEN, { config, useFactory: (config, ...rest) => T })` passing the configuration first and injected dependencies after. None of `defineKeyed`, `defineDriver`, `contributeKeys` exists: `packages/os/container/src/` has no `keyed/` (Open Question 1).
- **Eager construction is spec 004's**: `.agents/specs/004-application-split/design.md:254–255, 1789` instantiates every `Scope.DEFAULT` registration at `start()` and turns a raising construction into `StartupFailedError`; `.agents/specs/003-container-runtime/design.md:904` records that a bare resolver is lazy (Open Question 3).
- **`.gitleaks.toml`'s allowlist exempts `'''.*/tests?/.*fixtures?/.*'''`**, so the one scanner that would catch key material in a file ignores the directory a test vector would be put in (Open Question 2).

**Carried from the former 018 design (hashing), unchanged.**

- **Re-derive and compare, rather than delegating to each library's `verify`.** It makes "the Recorded Cost Parameters drove the derivation" (13.6) and "the comparison was constant-time" (13.3) observable properties of this member, and makes one total parse function shared by verification, outdatedness and description — which is what makes reference defect 8 (an unreadable Digest reported up to date) unreachable.
- **OWASP's password-storage floors**: argon2id `m=19456` KiB, `t=2`, `p=1`; scrypt `N=2^17`, `r=8`, `p=1`; bcrypt cost 10. The bounds table below sets the lower bounds at or near these floors, because criterion 22.2 runs the suite at the least admitted value.
- **The error shape** read at `packages/os/container/src/errors/invalid-scope.error.ts` and `packages/os/cache/src/errors/cache.error.ts`: an abstract package error with an abstract `code`, the offending value as a readonly field — narrowed here so that **no hashing error constructor accepts a free-form string**.
- **Type-level assertions are checked by `typecheck`, not vitest.** `packages/os/cache/vitest.config.ts` sets `include: ["src/**/*.test.ts"]` and no `typecheck` block, so `.test-d.ts` files are checked by `tsc --noEmit`, which honours `@ts-expect-error`. Criteria 11.7, 22.6 and 22.7 are satisfied by the `typecheck` task.
- **No algorithm encoding has a field for a Pepper Identifier** (argon2's PHC field list is fixed, bcrypt's is a fixed 60 bytes), which forces the Pepper Envelope (Open Question 10).

**What the consolidation changed, and why.** Six decisions the two source designs made separately are re-made once here.

1. **Argon2 needs no package.** The former 018 design said Node has no built-in argon2. That is stale: the repository pins `node = "24"` in `mise.toml`, the installed runtime reports `v24.21.0`, and `typeof require("node:crypto").argon2` is `"function"` there (checked this session). `crypto.argon2(algorithm, { message, nonce, parallelism, tagLength, memory, passes }, callback)` takes an explicit salt (`nonce`) and returns the raw tag, so the Argon2 Hasher writes its own PHC encoding. It was added in Node 24.7 and is documented as experimental (not re-read this session — Open Question 17). The Availability Probe tests for it, so a Node 24 older than 24.7 fails Host construction rather than a login (criterion 19.3).
2. **Bcrypt is `bcryptjs`, an optional peer dependency** (ADR-0055 Decision 1). It is pure JavaScript, so no install script and no `allowBuilds` entry arises, which closes the former 018 Open Question 3. `bcryptjs`'s `hash(plaintext, saltString)` accepts a caller-built salt string, which is what lets the salt come from the shared Random Source (criterion 23.3). The package ships its own type declarations, so no `@types/*` entry is needed.
3. **Encryption uses WebCrypto (`globalThis.crypto.subtle`), not `node:crypto`.** The former 020 design used `createCipheriv`. `./encryption` and `"."` now import no `node:*` module at all: AES-256-GCM through `subtle.encrypt`/`subtle.decrypt` with `{ name: "AES-GCM", iv, additionalData, tagLength: 128 }`, key import through `subtle.importKey("raw", …, false, ["encrypt", "decrypt"])`, and random bytes through `crypto.getRandomValues`. Three reasons. ADR-0055's revival trigger ("split `crypto` if hashing ever needs a native addon that must not reach Workers through `./encryption`") assumes `./encryption` is Worker-reachable. WebCrypto's AES-GCM decrypt is one-shot and returns nothing until the tag verifies, which makes criterion 1.5's ordering a property of the platform API rather than of the order of four calls. And an imported Data Key becomes a **non-extractable `CryptoKey`**, so after admission no byte of it is reachable from JavaScript at all — which is stronger than the former design's closure-held `Uint8Array` for Requirement 7. The envelope, the Canonical Header, the ordering and every property are unchanged.
4. **Data Keys and Peppers both come through `CRYPTO_SECRET_SOURCE`** (criterion 23.1). A Key Ring Entry records a **Secret Name**, not key material; the Pepper Identifier **is** the Secret Name of the Pepper. This closes the former 020 Open Question 3 (key material inside a JSON-serializable Driver Configuration that an IR snapshot could carry to disk): the Driver Configuration now holds only names. It also replaces the former 018 `PepperSource.combine` port, which returned an HMAC output so a Pepper never crossed the boundary. The shared port returns the secret's text, and the Shared Core imports it into a non-extractable `CryptoKey` (AES-GCM or HMAC-SHA-256) and zeroes the decoded bytes in the same function. Pepper bytes therefore exist in this member for one function call, and no published operation of `./hashing` returns one; Open Question 13 records the reading of criterion 17.5 this rests on.
5. **One constant-time comparison, written in TypeScript in the Shared Core.** The former 018 design used `node:crypto.timingSafeEqual` and rejected any hand-written fallback. The Shared Core must stay portable because `./encryption` imports it, so `constantTimeEqual` is an XOR-OR accumulation over two equal-length arrays: no early return, no data-dependent index, and a throw for unequal lengths before the loop. That is the same algorithm as OpenSSL's `CRYPTO_memcmp`, which `timingSafeEqual` binds. The JIT caveat is the same one criterion 13.3's Assumption 6 already accepts. Encryption's shipped Driver calls no comparison at all, because the tag is compared inside WebCrypto. Open Question 18 records the trade.
6. **Tokens are namespaced**: `CRYPTO_SECRET_SOURCE` has Token Identity `"CryptoSecretSource"` (ADR-0055), and `CRYPTO_RANDOM_SOURCE` has `"CryptoRandomSource"` by the same pattern. The bare `"RandomSource"` identity the former 020 design flagged as a collision risk is not used.

**Not adopted.** The consolidation brief also mentioned HKDF and a `HasherBase` class. HKDF: no criterion derives a key. Deriving a Data Key is out of scope in `requirements.md`, and a Data Key arrives at its full Key Length or is rejected (criterion 6.3). `HasherBase`: the former 018 design's decision stands. There is **no** base class. Each Hasher calls the shared functions (`checkPlaintext`, `compareWork`, `constantTimeEqual`) on its own path. A module function is either imported and called or is dead code that a bundler and a coverage report both name, which is the property reference defect 5's unreachable `BaseHashingDriver` lacked. Criterion 18.11 would permit a base class that every Hasher extends, but nothing here needs one.

**Where the source discoveries stopped short, now answered.** What the Encoded Form is (Components, Encryption 3). Whether the Encryption Port Type is synchronous: `encrypt`/`decrypt` are asynchronous, which a WebCrypto implementation requires anyway, and `keyIdentifierOf` is synchronous. Where a Pepper Identifier is recorded: the Pepper Envelope. How the three entry points are built without the `index2.d.mts` collision: ADR-0055 Decision 3, applied under "Entry points and build".

## Applicable Standards

| Standard                                                                  | Governs                                                                                                                                                                                                                              | Enforced by                                                                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `apps/academorix/docs/src/adr/0055-crypto-and-events-consolidation.md`               | Membership (`packages/os/crypto`), the entry-point list, the Shared Core's contents and the `CRYPTO_SECRET_SOURCE` identity, isolation between entry points, `bcryptjs` as an optional peer, and Decision 3's entry-file naming rule | Review; `__tests__/entry-isolation.test.ts` (Properties 114, 115); Open Question 2 names the lint rule that should exist |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                             | `crypto` is an existing Wave 3 member; ADR-0055 amends its "Owns" text                                                                                                                                                               | Review                                                                                                                   |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | Driver and Hasher selection is a keyed binding; Amendment 1 names each Port Type for its capability (`Encryption`, `Hasher`)                                                                                                         | Spec 013's port-vocabulary gate (unimplemented, Open Question 1); criteria 9.4, 18.4                                     |
| `.agents/specs/013-keyed-provider-resolution/`                            | `defineKeyed`, `defineDriver`, `contributeKeys`, Key Entry, Key Table, Key List, Default Key, the directory word `drivers`                                                                                                           | Spec 013's own gates — unimplemented, Open Question 1                                                                    |
| `.agents/specs/014-cache-capability/design.md`                            | The driver-package layout this member is the second instance of; the root-binds-nothing subset export                                                                                                                                | Review against that document and `packages/os/cache` as built                                                            |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | The `platform` archetype, declared in `manifest.json`                                                                                                                                                                                | `pnpm validate` → `checkManifestStructure`; `pnpm scaffold:check`                                                        |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | Decision 5 — a capability's root entry point binds nothing (criteria 9.8, 18.8)                                                                                                                                                      | No gate exists — Open Question 2                                                                                         |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | `Encryption`, `Hasher`, `SecretSource`, `RandomSource` are declared in this member, not in `@stackra/contracts`                                                                                                                      | Review; criteria 9.3, 18.3                                                                                               |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | The `exports` map, `types` + `import` per entry, ESM only                                                                                                                                                                            | `pnpm validate` → `entryPointFindings` (scoped to the Foundation Closure — Open Question 2)                              |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | One exported symbol per file; the kind suffix                                                                                                                                                                                        | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — scoped to four members, not this one                             |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | The module header on every file, including its `Runtime:` line (`isomorphic` under `core/`, `encryption/`, `testing/`; `node` under `hashing/`)                                                                                      | `node tools/scripts/doc-standard.mjs`                                                                                    |
| `apps/academorix/docs/src/adr/0012-core-layer.md` via `.oxlintrc.jsonc`               | `packages/*/*/src/core/**` may not import React, Encore, `pg`, `drizzle-orm` or `@mikro-orm/*` — applies to the Shared Core                                                                                                          | `pnpm lint` (`.oxlintrc.jsonc:80`)                                                                                        |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                     | `tier:lib`; no import of a service or an app                                                                                                                                                                                         | Turborepo `boundaries` + `turbo.jsonc` `tags`                                                                            |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` beside the code under test                                                                                                                                                                                              | `pnpm validate` → `checkSourceLayout`                                                                                    |
| `.agents/rules/secrets.md`                                                | No Data Key, Pepper, Digest, Salt, Plaintext or Ciphertext value in any file, test, fixture, log or message; setting a value is a human's task                                                                                       | `pnpm secrets:scan` (gitleaks) — with the fixture exemption of Open Question 2; member-local source-reading tests        |
| `.agents/rules/versions.md`                                               | Catalog references only; `bcryptjs`'s peer range through a catalog entry (criterion 21.2); `allowBuilds` is a security approval                                                                                                      | `pnpm validate` → `CATALOG_ENTRY_MISSING`, `LITERAL_VERSION`                                                             |
| `.agents/rules/task-vocabulary.md`                                        | The seven task names                                                                                                                                                                                                                 | Turborepo scheduling; `pnpm validate` → `checkPackageJson`                                                               |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/<name>`, scope `@stackra`, tag `tier:lib`; `pnpm scaffold packages/ts-platform` as the creation path                                                                                                                    | `pnpm validate` → `checkTurboTag`; `pnpm scaffold:check`                                                                 |

**Unenforced standards are a finding, not a footnote.** Twelve criteria name a Workspace Quality Gate that does not exist today: 7.2, 7.4, 7.5, 9.8, 10.7, 10.8, 15.8, 17.6, 17.8, 18.8, 18.10, 18.11, and 21.5 for a new member. The adjacent mechanism, `EXCLUDED_FRAMEWORKS = ["@nestjs/", "rxjs"]` in `tools/scripts/validate-repository.mjs:801`, is scoped to `STRUCT_SCOPE` (line 522), which lists four members and not this one. Entry isolation (23.4, 23.5) has a member-local test and no lint rule. Open Question 2 names each missing check and where it belongs. The design treats none of them as satisfied by review.

## Glossary

Inherits every term from `requirements.md` — including the consolidation's Crypto Package, Shared Core, Encryption Package (the `./encryption` entry point) and Hashing Package (the `./hashing` entry points) — and contradicts none. Where `requirements.md`'s hashing Glossary still says the Hashing Package is "published as `@stackra/hashing`", the consolidation's definition governs (Open Question 14). The terms below are introduced by this document.

| Term                               | Definition                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry Source File                  | The one source file a published entry point is built from, named for that entry point's flat tsdown key (`src/encryption.ts` for key `encryption`). No two Entry Source Files share a basename (ADR-0055 Decision 3).                                                |
| Entry Isolation                    | The invariant that the static module closure of one capability's Entry Source Files contains no module under the other capability's directory (`src/encryption/**` versus `src/hashing/**`). Requirement 23's criteria 23.4 and 23.5.                                |
| Secret Name                        | The name under which the Secret Source holds one value: 1 to 128 characters, an ASCII letter followed by ASCII letters, digits and `_`. It is the only form in which a Data Key or a Pepper appears in a Driver Configuration. A Pepper Identifier is a Secret Name. |
| `SecretSource`                     | The Shared Core's port onto the Secret Source: `get(name)` resolving the secret's text or `undefined`. Implemented by a Composition Author; this member ships none outside `./testing`.                                                                              |
| `CRYPTO_SECRET_SOURCE`             | The Token the `SecretSource` is bound under. Token Identity `"CryptoSecretSource"`.                                                                                                                                                                                  |
| `RandomSource`                     | The Shared Core's port for unpredictable bytes: `bytes(length)`. Every Nonce and every Salt is drawn from it.                                                                                                                                                        |
| `CRYPTO_RANDOM_SOURCE`             | The Token the `RandomSource` is bound under. Token Identity `"CryptoRandomSource"`.                                                                                                                                                                                  |
| `constantTimeEqual`                | The Shared Core's one comparison of two secret-derived byte sequences of equal length, in time independent of the position of the first differing byte. Internal: exported from no entry point.                                                                      |
| Strict base64 / strict base64url   | RFC 4648 §4 (standard, padded or unpadded as the caller declares) and §5 (URL-safe, unpadded) alphabets, canonical: a decoded value must re-encode to exactly the input, or the input is refused.                                                                    |
| Admitted Secret                    | A value resolved from the Secret Source, decoded under the Key Encoding, length-checked, imported into a non-extractable `CryptoKey`, and whose decoded bytes were zeroed before the importing function returned.                                                    |
| `Encryption`                       | The Encryption Port Type, as a TypeScript interface: `encrypt`, `decrypt`, `keyIdentifierOf`.                                                                                                                                                                        |
| Encoded Form                       | `requirements.md`'s term, made concrete: `SE1.⟨key-identifier⟩.⟨algorithm-identifier⟩.⟨body⟩`.                                                                                                                                                                       |
| Envelope Header                    | The first three segments of the Encoded Form. Readable without a Data Key; covered by the Authenticator through the Canonical Header.                                                                                                                                |
| Envelope Body                      | The fourth segment: strict base64url of `Nonce ‖ Ciphertext ‖ Authenticator`, with no length prefixes.                                                                                                                                                               |
| Canonical Header                   | The bytes the AEAD receives as additional authenticated data: the Envelope Header's canonical bytes, `0x00`-separated, then an Associated Data presence flag, a 32-bit big-endian length and the Associated Data bytes.                                              |
| Envelope Codec / Envelope Registry | One Envelope Version's serialize-and-parse pair, retained forever; and the frozen mapping from each published Envelope Version to its codec, with no default branch.                                                                                                 |
| `AeadPrimitive`                    | The internal contract a local-key encryption Driver supplies: an Algorithm Identifier, three declared lengths, a default Encryption Budget, and stateless `importKey`/`seal`/`open` that take the Data Key as a parameter. Not a Port Type.                          |
| Admitted Key Ring                  | The result of Requirement 6's admission: per entry, a Key Identifier, a non-extractable `CryptoKey`, an Encryption Budget and whether it is the Primary Data Key. Exported from no entry point.                                                                      |
| Pre-Key Phase / Post-Key Phase     | Everything `decrypt` does before any Data Key is used, decided from the envelope alone; and everything from the AEAD open onward, where every failure collapses to one outcome.                                                                                      |
| Constant Failure                   | `UndecryptableEnvelopeError` — a zero-argument error class with a module-level frozen message. Requirement 8's indistinguishability as a property of the class's arity.                                                                                              |
| Payload Bytes                      | UTF-8 of the JSON text of an encryption Plaintext.                                                                                                                                                                                                                   |
| Encryption Counter                 | Envelopes one Encryption Instance has produced under its Primary Data Key since construction.                                                                                                                                                                        |
| Work Vector                        | The ordered tuple of a Hasher's Cost Parameters that contribute to Work, compared componentwise.                                                                                                                                                                     |
| Parsed Digest                      | What a Hasher's parse returns for a Digest it read completely: algorithm, each Recorded Cost Parameter or `null` where absent, the Salt, the recorded derived bytes. The only path from a Digest string to any parameter.                                            |
| Pepper Envelope / Bare Digest      | The wrapper `$sh1$⟨pepper-identifier⟩$⟨algorithm encoding⟩`, written only when a Pepper contributed; and a Digest without it.                                                                                                                                        |
| Algorithm Map                      | The mapping from an algorithm name to the Hasher that reads it, derived from the Key Table.                                                                                                                                                                          |
| Availability Probe                 | The one-time resolution of a Hasher's algorithm implementation during Host construction.                                                                                                                                                                             |
| Hashing Chain                      | `withPepper(withAlgorithmDispatch(hasher, algorithmMap, keyList), secretSource, pepperIdentifier)` — what one hashing Key resolves to.                                                                                                                               |
| Credential Material                | A Plaintext, a Digest, a Salt, a Pepper value, a Data Key, or any derived byte sequence.                                                                                                                                                                             |

## Architecture

The member is `packages/os/crypto` (`@stackra/crypto`, `tier:lib`, archetype `platform`), placed by ADR-0055 Decision 1 and by `.agents/rules/workspace-layout.md`'s platform-primitive test: a second, unrelated product would need it verbatim. It has four source directories and one Entry Source File per published entry point:

- `src/core/` — the Shared Core. Runtime `isomorphic`: it uses only `globalThis.crypto` and `TextEncoder`/`TextDecoder`, and imports no `node:*` module.
- `src/encryption/` — the encryption capability. Runtime `isomorphic`: WebCrypto only.
- `src/hashing/` — the hashing capability. Runtime `node`: `node:crypto` for argon2 and scrypt, and `bcryptjs` loaded dynamically by the Bcrypt Hasher's Availability Probe.
- `src/testing/` — test doubles for the Shared Core's ports, published at `./testing`.

```mermaid
graph TD
    subgraph entries["Entry Source Files (flat tsdown keys)"]
      IDX["src/index.ts → '.'"]
      ENC["src/encryption.ts → './encryption'"]
      ENCK["src/encryption-keyed.ts → './encryption/keyed'"]
      HSH["src/hashing.ts → './hashing'"]
      HA2["src/hashing-argon2.ts → './hashing/argon2'"]
      HSC["src/hashing-scrypt.ts → './hashing/scrypt'"]
      HBC["src/hashing-bcrypt.ts → './hashing/bcrypt'"]
      HK["src/hashing-keyed.ts → './hashing/keyed'"]
      TST["src/testing.ts → './testing'"]
    end
    subgraph core["src/core — Shared Core (isomorphic)"]
      SS["SecretSource + CRYPTO_SECRET_SOURCE<br/>resolveSecret · importSecretKey"]
      RS["RandomSource + CRYPTO_RANDOM_SOURCE<br/>systemRandomSource"]
      CT["constantTimeEqual"]
      B64["strict base64 / base64url · utf8 · zero"]
      SN["isSecretName"]
      SUB["subtle — the one WebCrypto handle"]
      CE["CryptoError · SecretSourceFailedError"]
    end
    subgraph enc["src/encryption (isomorphic)"]
      AE["createAeadEncryption"]
      ENV["envelope/ · key-ring/ · plaintext/"]
      GCM["drivers/aes-gcm — the only subtle.encrypt/decrypt call site"]
    end
    subgraph hsh["src/hashing (node)"]
      CHAIN["withPepper → withAlgorithmDispatch"]
      A2["drivers/argon2 (node:crypto.argon2)"]
      SC["drivers/scrypt (node:crypto.scrypt)"]
      BC["drivers/bcrypt (bcryptjs, optional peer)"]
    end
    IDX --> core
    ENC --> enc
    ENCK --> enc
    HSH --> hsh
    HA2 --> A2
    HSC --> SC
    HBC --> BC
    HK --> hsh
    TST --> core
    enc --> core
    hsh --> core
    BC -.->|"dynamic import in the Availability Probe only"| BCJ["bcryptjs"]
```

The consolidation's four structural invariants:

- **Entry Isolation.** `src/encryption/**` and `src/hashing/**` never import each other; each imports `src/core/**` only. So the static closure of `src/encryption.ts` and `src/encryption-keyed.ts` holds no hashing module (criterion 23.4), and the closure of the five hashing Entry Source Files holds no encryption module (criterion 23.5). The build keeps this true in `dist/`: tsdown's shared-chunk splitting may place `src/core/**` in a shared chunk, but no chunk holds modules from both capability directories (see "Entry points and build").
- **`bcryptjs` is reachable only through a dynamic `import()`** inside `src/hashing/drivers/bcrypt/bcrypt-availability.ts`. No static import of it exists anywhere, so its absence cannot break module loading of any entry point, `./hashing/bcrypt` included. It is reported by the Availability Probe as a Host-construction failure (criterion 19.3), and it cannot reach `./encryption` at all (criterion 23.6).
- **One call site per primitive.** `SecretSource.get` is called only in `core/secret/resolve-secret.ts`. `crypto.getRandomValues` is called only in `core/random/system-random-source.ts`. `globalThis.crypto.subtle` is referenced only in `core/webcrypto/subtle.ts`. `subtle.encrypt`/`subtle.decrypt` are called only in `encryption/drivers/aes-gcm/aes-gcm.primitive.ts`. `node:crypto` is imported only by `hashing/drivers/argon2/argon2-derive.ts` and `hashing/drivers/scrypt/scrypt-derive.ts`. A member-level test asserts each count, which is what keeps a second implementation of any of them from appearing unreviewed.
- **Key material exists as bytes for one function call.** `importSecretKey` resolves, decodes, length-checks and imports the key into a non-extractable `CryptoKey`, then zeroes the decoded bytes in a `finally`. Every downstream holder has a `CryptoKey` whose bytes JavaScript cannot read.

### Encryption: authentication before anything derived from the Plaintext

Criterion 1.5 fixes the ordering. The design gives the phases different owners: the Pre-Key Phase belongs to the Envelope Codec, the AEAD open to the `AeadPrimitive`, and the deserialization to neither — `fromPlaintextBytes` is called by `createAeadEncryption` on the value `primitive.open` returned. The two failure arrows that carry a value (unknown version, unknown Key Identifier) name facts the envelope already publishes in the clear. The four that carry none are the ones an attacker could otherwise use to tell a wrong key from a modification from a truncation.

```mermaid
sequenceDiagram
    autonumber
    participant C as Consumer Author
    participant E as createAeadEncryption
    participant V as Envelope Registry
    participant K as Admitted Key Ring
    participant P as AeadPrimitive (AES-GCM)
    participant D as fromPlaintextBytes
    C->>E: decrypt(encodedForm, { associatedData?, guard? })
    E->>E: split on "." → exactly 4 segments, else Constant Failure
    E->>V: codec for segment 0
    V--xE: absent → UnknownEnvelopeVersionError(recorded version)
    V-->>E: the SE1 codec
    E->>E: strict base64url decode segment 1 → Key Identifier
    E->>K: entryFor(Key Identifier)
    K--xE: absent → UnknownKeyIdentifierError(recorded id, ring's ids)
    K-->>E: entry (identifier, budget, CryptoKey handle)
    E->>E: segment 2 equals primitive.algorithmIdentifier, else Constant Failure
    E->>E: strict base64url decode segment 3, then length ≥ nonce + tag, else Constant Failure
    Note over E: end of Pre-Key Phase — no Data Key has been used
    E->>E: canonicalHeader(version, keyIdentifier, algorithm, associatedData)
    E->>P: open({ key, nonce, header, ciphertext, authenticator })
    P--xE: any rejection → Constant Failure (one throw site, no argument)
    P-->>E: Payload Bytes (subtle.decrypt resolves only after the tag verified)
    Note over E: authentication succeeded — only now is the Plaintext looked at
    E->>D: fromPlaintextBytes(payloadBytes, guard?)
    D--xE: not a form the deserialization accepts → DeserializationFailedError
    D-->>E: the Plaintext
    E-->>C: the Plaintext
```

### Hashing: verification, end to end

Outermost to innermost: **`withPepper`, then `withAlgorithmDispatch`, then the algorithm Hasher.** `withPepper` must be outside because the Pepper Envelope wraps the algorithm encoding, and the dispatcher cannot read an algorithm until the envelope is stripped. `withAlgorithmDispatch` must be outside the Hashers because it alone holds more than one (criterion 19.5). The Maximum Plaintext Length check is applied by neither decorator: it runs against the **submitted** Plaintext, before the Pepper turns it into a fixed 32-byte HMAC output, at exactly two named sites (`checkPlaintext`, Components, Hashing 4). `outdated` is a disjunction computed layer by layer; no layer can clear another's term.

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant P as withPepper
    participant S as resolveSecret (CRYPTO_SECRET_SOURCE)
    participant D as withAlgorithmDispatch
    participant H as Argon2Hasher
    participant X as constantTimeEqual (Shared Core)
    C->>P: verify(plaintext, digest)
    P->>P: readPepperEnvelope(digest) → { pepperIdentifier | null, inner }
    alt envelope names a Pepper Identifier
        P->>S: pepper key for identifier (cached HMAC CryptoKey, else resolve + import)
        S--xP: undefined → AbsentPepperError(identifier) (criterion 16.8)
        S-->>P: non-extractable HMAC-SHA-256 CryptoKey
        P->>P: message = HMAC(key, utf8(plaintext)) — 32 bytes
    end
    P->>D: verify(message or plaintext, inner)
    D->>D: describeDigest(inner).algorithm → Algorithm Map lookup
    alt no Key Entry names that algorithm
        D-->>C: throw UnknownAlgorithmError(algorithm, Key List) (criterion 19.6)
    end
    D->>H: verify(message, inner)
    H->>H: parse → Parsed Digest, or throw MalformedDigestError (criterion 13.4)
    H->>H: checkPlaintext(message, maximumPlaintextLength, "verify")
    H->>H: derive with the PARSED salt and PARSED parameters (criterion 13.6)
    H->>X: constantTimeEqual(derived, parsed.derived)
    X-->>H: matched
    H->>H: zero(derived), then compareWork(parsed, configured) → outdated
    H-->>D: { matched, outdated }
    D-->>P: OR the foreign-algorithm term (criterion 14.4)
    P-->>C: OR the foreign-Pepper term (criterion 16.9)
```

Every rejection happens before any derivation, and every derivation before any comparison. A malformed Digest, an unknown algorithm and an absent Pepper are all raised to the left of the derivation, so none can be reported as a mismatch.

### Dependency direction

- **Between members.** `@stackra/crypto` depends on `@stackra/contracts` (`defineToken`, `Scope`) and, once spec 013 lands, on `@stackra/container`, both as `workspace:*`. It has one optional peer, `bcryptjs`. It depends on no `@figentra/*` or `@academorix/*` member, no service, no app, and nothing under `@nestjs`. `@stackra/testing` is a dev dependency only. Enforced by Turborepo `boundaries` over `tier:lib`.
- **Inside the member.** `core/` imports nothing from `encryption/`, `hashing/` or `testing/`. `encryption/` and `hashing/` import `core/` and never each other. `testing/` imports `core/` only. Inside each capability, `drivers/` imports the capability's own interfaces and nothing from `keyed/`, and `errors/` imports only `core/errors/`. Enforced by `__tests__/entry-isolation.test.ts` today, and by a proposed `.oxlintrc.jsonc` override (Open Question 2): `packages/os/crypto/src/encryption/**` may not import `**/hashing/**`, the reverse likewise, and `src/core/**` may import neither.

## Components

### Folder structure — the whole member

```text
packages/os/crypto/
├── AGENTS.md                         7.8, 10.9, 19.7, 21.3, 21.4 — Declared Secret sentence, SE1 arrangement, Default Key reason, install-script statement, credential-material statement
├── README.md                         15.10 bounds table; 17.7 examples (every credential check through verify)
├── CHANGELOG.md · LICENSE
├── manifest.json                     archetype "platform" — 10.3, 21.1
├── package.json                      seven tasks; exports map of nine entries; dependencies: workspace members only; peerDependencies bcryptjs (catalog) + peerDependenciesMeta optional — 10.1, 10.2, 10.5, 11.4, 21.2
├── turbo.jsonc                       tags ["tier:lib"] — 10.4
├── tsconfig.json · vitest.config.ts
├── tsdown.config.ts                  flat keys → one Entry Source File each (ADR-0055 Decision 3)
└── src/
    ├── index.ts                      "."                   → dist/index.mjs · index.d.mts        Shared Core surface only; binds nothing
    ├── encryption.ts                 "./encryption"        → dist/encryption.mjs · .d.mts        9.7 — Port Type, ENCRYPTION, types, readEnvelopeHeader, errors; binds nothing (9.8)
    ├── encryption-keyed.ts           "./encryption/keyed"  → dist/encryption-keyed.mjs · .d.mts  createAesGcmEncryption, aesGcmEncryption, encryptionKeyed, encryptionCoreModule
    ├── hashing.ts                    "./hashing"           → dist/hashing.mjs · .d.mts           18.7 — Hasher, HASHING, types, errors; binds nothing (18.8)
    ├── hashing-argon2.ts             "./hashing/argon2"    → dist/hashing-argon2.mjs · .d.mts    Argon2Hasher, createArgon2Hasher, defineArgon2Hasher
    ├── hashing-scrypt.ts             "./hashing/scrypt"    → dist/hashing-scrypt.mjs · .d.mts    ScryptHasher, createScryptHasher, defineScryptHasher
    ├── hashing-bcrypt.ts             "./hashing/bcrypt"    → dist/hashing-bcrypt.mjs · .d.mts    BcryptHasher, createBcryptHasher, defineBcryptHasher (no static bcryptjs import)
    ├── hashing-keyed.ts              "./hashing/keyed"     → dist/hashing-keyed.mjs · .d.mts     hashingKeyed, hashingCoreModule, createHashingChain
    ├── testing.ts                    "./testing"           → dist/testing.mjs · .d.mts           createMemorySecretSource, createRecordedRandomSource, createSeededRandomSource
    ├── core/
    │   ├── secret/
    │   │   ├── secret-source.interface.ts          SecretSource (23.1)
    │   │   ├── crypto-secret-source.token.ts       CRYPTO_SECRET_SOURCE, identity "CryptoSecretSource"
    │   │   ├── secret-name.ts                      SECRET_NAME_PATTERN, isSecretName
    │   │   ├── resolve-secret.ts                   the ONE call site of SecretSource.get; wraps a raising port as SecretSourceFailedError
    │   │   ├── key-encoding.ts                     decodeKeyEncoding — strict padded base64, three-step check, one return path
    │   │   ├── import-secret-key.ts                resolve → decode → length check → subtle.importKey(non-extractable) → zero
    │   │   └── __tests__/
    │   │       ├── secret-name.test.ts
    │   │       ├── resolve-secret.test.ts
    │   │       ├── key-encoding.test.ts
    │   │       └── import-secret-key.test.ts
    │   ├── random/
    │   │   ├── random-source.interface.ts          RandomSource (23.3)
    │   │   ├── crypto-random-source.token.ts       CRYPTO_RANDOM_SOURCE, identity "CryptoRandomSource"
    │   │   ├── system-random-source.ts             the ONE getRandomValues call site; chunks requests above 65536 bytes
    │   │   └── __tests__/system-random-source.test.ts
    │   ├── bytes/
    │   │   ├── constant-time-equal.ts              the ONE comparison of secret-derived bytes (13.3, 23.2) — internal
    │   │   ├── base64.ts                           strict RFC 4648 §4, padded or unpadded by parameter
    │   │   ├── base64url.ts                        strict RFC 4648 §5, unpadded
    │   │   ├── utf8.ts                             encodeUtf8, decodeUtf8 (fatal), utf8ByteLength
    │   │   ├── zero.ts                             overwrite a Uint8Array with zeros (12.8)
    │   │   └── __tests__/
    │   │       ├── constant-time-equal.test.ts
    │   │       ├── base64.test.ts
    │   │       ├── base64url.test.ts
    │   │       └── utf8.test.ts
    │   ├── webcrypto/
    │   │   ├── subtle.ts                           the ONE reference to globalThis.crypto.subtle; throws at first use if absent
    │   │   └── webcrypto.types.ts                  CryptoKey, AesGcmParams, HmacImportParams aliases (lib "DOM" not required)
    │   └── errors/
    │       ├── crypto.error.ts                     abstract CryptoError, code STACKRA_{CRYPTO|ENCRYPTION|HASHING}_*
    │       ├── secret-source-failed.error.ts       STACKRA_CRYPTO_SECRET_SOURCE_FAILED — names the Secret Name only
    │       └── __tests__/crypto-errors.test.ts
    ├── encryption/
    │   ├── encryption.interface.ts                 Encryption — the Port Type (9.3, 9.4)
    │   ├── encryption.token.ts                     ENCRYPTION — the Keyed Token
    │   ├── encrypt-options.interface.ts            { associatedData? }
    │   ├── decrypt-options.interface.ts            { associatedData?, guard? }
    │   ├── plaintext.type.ts                       Plaintext — a Serializable Representation at the type level
    │   ├── aead-primitive.interface.ts             AeadPrimitive, SealInput, SealOutput, OpenInput
    │   ├── create-aead-encryption.ts               the one Encryption implementation (Requirements 1–5, 8)
    │   ├── plaintext/
    │   │   ├── to-plaintext-bytes.ts               1.1, 1.6
    │   │   ├── from-plaintext-bytes.ts             1.8, 8.4
    │   │   └── __tests__/
    │   │       ├── to-plaintext-bytes.test.ts
    │   │       └── from-plaintext-bytes.test.ts
    │   ├── envelope/
    │   │   ├── envelope-version.type.ts            "SE1" — 3.5, 3.9
    │   │   ├── algorithm-identifier.type.ts        "A256GCM"
    │   │   ├── envelope-header.interface.ts
    │   │   ├── envelope-codec.interface.ts
    │   │   ├── envelope-se1.codec.ts               3.1, 3.7 (uses core base64url)
    │   │   ├── envelope-registry.ts                frozen, no default branch — 3.6, 3.9
    │   │   ├── canonical-header.ts                 3.3, 4.1–4.4
    │   │   ├── read-envelope-header.ts             5.8
    │   │   └── __tests__/
    │   │       ├── envelope-se1.codec.test.ts
    │   │       ├── envelope-registry.test.ts
    │   │       ├── canonical-header.test.ts
    │   │       └── read-envelope-header.test.ts
    │   ├── key-ring/
    │   │   ├── key-ring-entry-config.interface.ts  { id, secret, primary?, encryptionBudget? } — 6.1, 23.1
    │   │   ├── key-ring.interface.ts               the Admitted Key Ring — exported from no entry point
    │   │   ├── admit-key-ring.ts                   Requirement 6 in fixed order; 2.9
    │   │   ├── create-encryption-counter.ts        2.5–2.8
    │   │   └── __tests__/
    │   │       ├── admit-key-ring.test.ts
    │   │       └── create-encryption-counter.test.ts
    │   ├── drivers/
    │   │   └── aes-gcm/
    │   │       ├── aes-gcm.primitive.ts            the ONLY subtle.encrypt / subtle.decrypt call site
    │   │       ├── aes-gcm-config.interface.ts     { keyRing }
    │   │       ├── create-aes-gcm-encryption.ts    plain async factory (config, secretSource, randomSource) — buildable today
    │   │       ├── define-aes-gcm-encryption.ts    ← BLOCKED on defineDriver (spec 013)
    │   │       └── __tests__/
    │   │           ├── aes-gcm.primitive.test.ts
    │   │           ├── round-trip.test.ts          1.1, 1.2, 4.1
    │   │           ├── byte-flip.test.ts           1.3, 11.8
    │   │           └── rotation.test.ts            5.3, 5.4, 5.7
    │   ├── keyed/
    │   │   ├── encryption.keyed.ts                 ← BLOCKED on defineKeyed (9.1, 9.2, 9.5)
    │   │   └── encryption-core.module.ts           ← BLOCKED on defineKeyed + defineModule (9.9, 9.11)
    │   ├── errors/
    │   │   ├── encryption.error.ts                 abstract, code STACKRA_ENCRYPTION_*
    │   │   ├── decryption-failure.error.ts         abstract — the Glossary's one outcome
    │   │   ├── undecryptable-envelope.error.ts     the Constant Failure
    │   │   ├── unknown-key-identifier.error.ts     5.5, 5.6, 8.6
    │   │   ├── unknown-envelope-version.error.ts   3.5
    │   │   ├── deserialization-failed.error.ts     1.8, 8.4
    │   │   ├── unserializable-plaintext.error.ts   1.6
    │   │   ├── key-ring-rejected.error.ts          Requirement 6 — one class, closed reason
    │   │   ├── encryption-budget-exhausted.error.ts 2.7
    │   │   └── __tests__/encryption-errors.test.ts
    │   └── __tests__/
    │       ├── create-aead-encryption.test.ts
    │       ├── ordering.test.ts                    1.5, 8.4
    │       ├── indistinguishability.test.ts        8.1–8.3, 8.5
    │       └── decryption-failure.test-d.ts        11.7 — checked by typecheck
    ├── hashing/
    │   ├── hasher.interface.ts                     Hasher — the Port Type (18.3, 18.4)
    │   ├── hashing.token.ts                        HASHING — the Keyed Token
    │   ├── verification-result.interface.ts        13.8
    │   ├── digest-description.interface.ts         Requirement 20
    │   ├── parsed-digest.interface.ts              internal
    │   ├── algorithm-name.type.ts                  20.4, 20.5, 20.6
    │   ├── cost-parameters.type.ts                 the supplied-against shape (14.7)
    │   ├── hasher-driver-config.interface.ts       the Key Entry config shape (15.1, 16.4)
    │   ├── resolved-cost-parameters.type.ts        post-validation, no optional field
    │   ├── work-vector.type.ts
    │   ├── compare-work.ts                         componentwise strict (14.1–14.3, 14.5)
    │   ├── check-plaintext.ts                      12.6, 12.7, 13.7
    │   ├── cost-parameter-bounds.ts                bounds + defaults (15.2, 15.3)
    │   ├── resolve-cost-parameters.ts              15.1, 15.2, 15.4, 15.5, 15.9, 16.4
    │   ├── describe-digest.ts                      Requirement 20 over the three parsers
    │   ├── with-algorithm-dispatch.ts              14.4, 19.5, 19.6
    │   ├── pepper/
    │   │   ├── pepper-envelope.ts                  read/write $sh1$…$ (16.6)
    │   │   ├── pepper-key-cache.ts                 Secret Name → HMAC CryptoKey, filled at construction and on demand
    │   │   ├── with-pepper.ts                      Requirement 16
    │   │   └── __tests__/
    │   │       ├── pepper-envelope.test.ts
    │   │       └── with-pepper.test.ts
    │   ├── drivers/
    │   │   ├── argon2/
    │   │   │   ├── argon2-hasher.ts
    │   │   │   ├── argon2-derive.ts                node:crypto.argon2 — importer 1 of 2 of node:crypto
    │   │   │   ├── argon2-parameters.interface.ts
    │   │   │   ├── parse-argon2-digest.ts          PHC grammar, unpadded strict base64 (core)
    │   │   │   ├── argon2-availability.ts          probe: typeof crypto.argon2 === "function" (19.3)
    │   │   │   ├── create-argon2-hasher.ts         plain factory — buildable today
    │   │   │   ├── define-argon2-hasher.ts         ← BLOCKED on defineDriver
    │   │   │   └── __tests__/
    │   │   │       ├── argon2-hasher.test.ts
    │   │   │       └── parse-argon2-digest.test.ts
    │   │   ├── scrypt/
    │   │   │   ├── scrypt-hasher.ts
    │   │   │   ├── scrypt-derive.ts                node:crypto.scrypt — importer 2 of 2 of node:crypto
    │   │   │   ├── scrypt-parameters.interface.ts
    │   │   │   ├── parse-scrypt-digest.ts
    │   │   │   ├── create-scrypt-hasher.ts
    │   │   │   ├── define-scrypt-hasher.ts         ← BLOCKED on defineDriver
    │   │   │   └── __tests__/
    │   │   │       ├── scrypt-hasher.test.ts
    │   │   │       └── parse-scrypt-digest.test.ts
    │   │   └── bcrypt/
    │   │       ├── bcrypt-hasher.ts
    │   │       ├── bcrypt-base64.ts                bcrypt's own "./A–Za–z0–9" alphabet, for the salt string
    │   │       ├── bcrypt-parameters.interface.ts
    │   │       ├── parse-bcrypt-digest.ts
    │   │       ├── bcrypt-availability.ts          the ONLY reference to "bcryptjs": a dynamic import() (19.3, 23.6)
    │   │       ├── create-bcrypt-hasher.ts
    │   │       ├── define-bcrypt-hasher.ts         ← BLOCKED on defineDriver
    │   │       └── __tests__/
    │   │           ├── bcrypt-hasher.test.ts       skipped when bcryptjs is absent (22.5)
    │   │           └── parse-bcrypt-digest.test.ts
    │   ├── keyed/
    │   │   ├── create-hashing-chain.ts             composes withPepper(withAlgorithmDispatch(…)) — buildable today
    │   │   ├── hashing.keyed.ts                    ← BLOCKED on defineKeyed (18.1, 18.2, 18.6)
    │   │   └── hashing-core.module.ts              ← BLOCKED on defineKeyed + startup hook (15.6, 16.5, 18.9, 19.3)
    │   ├── errors/
    │   │   ├── hashing.error.ts                    abstract, code STACKRA_HASHING_*
    │   │   ├── malformed-digest.error.ts
    │   │   ├── implementation-failure.error.ts
    │   │   ├── unavailable-hasher.error.ts
    │   │   ├── unknown-algorithm.error.ts
    │   │   ├── invalid-plaintext.error.ts
    │   │   ├── invalid-driver-config.error.ts
    │   │   ├── absent-pepper.error.ts
    │   │   └── __tests__/hashing-errors.test.ts    17.1, 17.2
    │   └── __tests__/
    │       ├── compare-work.test.ts
    │       ├── check-plaintext.test.ts
    │       ├── resolve-cost-parameters.test.ts
    │       ├── with-algorithm-dispatch.test.ts
    │       ├── describe-digest.test.ts
    │       ├── cross-algorithm.test.ts             14.4, 19.5, 19.6
    │       ├── hasher-surface.test-d.ts            22.6 — checked by typecheck
    │       └── verification-result.test-d.ts       22.7 — checked by typecheck
    ├── testing/
    │   ├── memory-secret-source.ts                 a SecretSource over a Map the test fills with run-generated values
    │   ├── recorded-random-source.ts               yields a recorded sequence (11.2)
    │   ├── seeded-random-source.ts                 deterministic generator for property tests
    │   └── __tests__/testing-doubles.test.ts
    └── __tests__/                                  member-level, source- and build-reading
        ├── conformance.test.ts                     Requirement 10; 21.1 via spec 014 Requirement 10
        ├── entry-isolation.test.ts                 23.4, 23.5, 23.6 — source closure AND dist load
        ├── one-call-site.test.ts                   23.1, 23.2, 23.3 and the single-call-site counts
        ├── encryption-surface.test.ts              7.1, 7.2, 7.6, 9.7, 9.8
        ├── hashing-surface.test.ts                 15.8, 17.5, 17.6, 18.7, 18.8, 18.11
        ├── no-recorded-secret.test.ts              7.5, 17.8 — the gate gitleaks exempts
        ├── no-ambient-read.test.ts                 7.4, 11.5, 16.3
        ├── no-output-stream.test.ts                17.4
        └── examples.test.ts                        17.7
```

Eight files are marked `← BLOCKED`. They are all spec 013 wrappers, and no other file depends on anything that does not exist today. `create-aes-gcm-encryption.ts`, the three `create-*-hasher.ts` factories and `create-hashing-chain.ts` are plain factories that take their dependencies as arguments. So both capabilities are buildable, testable and green before `defineDriver`/`defineKeyed` land, and Amendment 1's build order (Shared Core, then hashing, then encryption) needs no keyed work until its final wave.

### Entry points and build

**Responsibility:** publish each capability through its own entry, so importing one loads nothing that belongs only to the other (criteria 23.4, 23.5), and build without the declaration-name collision ADR-0055 Decision 3 records.

**Location:** `package.json` `exports`, `tsdown.config.ts`, and the nine Entry Source Files under `src/`.

| Subpath              | Flat tsdown key    | Entry Source File         | Output                                | Publishes                                                                                                                                                                                                                                   | Runtime    |
| -------------------- | ------------------ | ------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `.`                  | `index`            | `src/index.ts`            | `./dist/index.{mjs,d.mts}`            | `SecretSource`, `CRYPTO_SECRET_SOURCE`, `RandomSource`, `CRYPTO_RANDOM_SOURCE`, `systemRandomSource`, `isSecretName`, `CryptoError`, `SecretSourceFailedError`                                                                              | isomorphic |
| `./encryption`       | `encryption`       | `src/encryption.ts`       | `./dist/encryption.{mjs,d.mts}`       | `Encryption`, `ENCRYPTION`, `Plaintext`, `EncryptOptions`, `DecryptOptions`, `EnvelopeHeader`, `EnvelopeVersion`, `AlgorithmIdentifier`, `KeyRingEntryConfig`, `AesGcmEncryptionConfig`, `readEnvelopeHeader`, every encryption error class | isomorphic |
| `./encryption/keyed` | `encryption-keyed` | `src/encryption-keyed.ts` | `./dist/encryption-keyed.{mjs,d.mts}` | `createAesGcmEncryption`, `aesGcmEncryption`, `encryptionKeyed`, `encryptionCoreModule`                                                                                                                                                     | isomorphic |
| `./hashing`          | `hashing`          | `src/hashing.ts`          | `./dist/hashing.{mjs,d.mts}`          | `Hasher`, `HASHING`, `VerificationResult`, `DigestDescription`, `CostParameters`, `AlgorithmName`, `HasherDriverConfig`, every hashing error class                                                                                          | node       |
| `./hashing/argon2`   | `hashing-argon2`   | `src/hashing-argon2.ts`   | `./dist/hashing-argon2.{mjs,d.mts}`   | `Argon2Hasher`, `createArgon2Hasher`, `defineArgon2Hasher`                                                                                                                                                                                  | node       |
| `./hashing/scrypt`   | `hashing-scrypt`   | `src/hashing-scrypt.ts`   | `./dist/hashing-scrypt.{mjs,d.mts}`   | `ScryptHasher`, `createScryptHasher`, `defineScryptHasher`                                                                                                                                                                                  | node       |
| `./hashing/bcrypt`   | `hashing-bcrypt`   | `src/hashing-bcrypt.ts`   | `./dist/hashing-bcrypt.{mjs,d.mts}`   | `BcryptHasher`, `createBcryptHasher`, `defineBcryptHasher`                                                                                                                                                                                  | node       |
| `./hashing/keyed`    | `hashing-keyed`    | `src/hashing-keyed.ts`    | `./dist/hashing-keyed.{mjs,d.mts}`    | `createHashingChain`, `hashingKeyed`, `hashingCoreModule`                                                                                                                                                                                   | node       |
| `./testing`          | `testing`          | `src/testing.ts`          | `./dist/testing.{mjs,d.mts}`          | `createMemorySecretSource`, `createRecordedRandomSource`, `createSeededRandomSource`                                                                                                                                                        | isomorphic |

```typescript
// tsdown.config.ts — one flat key per entry, one distinctly named source per key (ADR-0055 Decision 3).
export default library({
  index: "src/index.ts",
  encryption: "src/encryption.ts",
  "encryption-keyed": "src/encryption-keyed.ts",
  hashing: "src/hashing.ts",
  "hashing-argon2": "src/hashing-argon2.ts",
  "hashing-scrypt": "src/hashing-scrypt.ts",
  "hashing-bcrypt": "src/hashing-bcrypt.ts",
  "hashing-keyed": "src/hashing-keyed.ts",
  testing: "src/testing.ts",
});
```

Each `exports` entry is `{ "types": "./dist/<key>.d.mts", "import": "./dist/<key>.mjs" }`. `bcryptjs` is declared under `peerDependencies` as `"catalog:"` (criterion 21.2 requires the catalog entry; `.agents/rules/versions.md` allows a single-consumer catalog entry when a criterion requires one). It is also marked `{ "optional": true }` under `peerDependenciesMeta` and marked external in the build.

**Why `"."` holds the Shared Core only.** ADR-0055 Decision 3's worked example names `src/encryption.ts` and `src/hashing.ts`, and the Shared Core is what both capabilities have in common. A consumer importing `"."` gets the port types and tokens a Composition Author binds, and nothing that pulls in a capability. Criteria 9.7, 10.5 and 18.7 say "root entry point" and `"."`. This design reads each capability's root entry point as its own entry: `./encryption` for the Encryption Package, `./hashing` for the Hashing Package. That follows the consolidation Glossary's definitions of those two terms. Open Question 14 records the reading.

**Why there is a `./encryption/keyed` and a `./testing`.** ADR-0055 lists `./hashing/keyed` and no binding entry for encryption. Criterion 9.8 forbids the encryption root from registering an implementation, so the AES-GCM Driver and the Keyed Provider Definition need an entry of their own, and `./encryption/keyed` mirrors `./hashing/keyed`. `./testing` gives other members' tests the Shared Core doubles without reaching into `src/`. Neither entry is in ADR-0055's list (Open Question 15).

**Entry Isolation in `dist/`.** Rolldown moves modules shared by several entries into shared chunks. Here the only shared modules are under `src/core/`, because the capability directories do not import each other. So each capability's entries load only their own chunks plus the core chunk(s). `entry-isolation.test.ts` asserts this against the built output (Testing Strategy, Properties 114–115), because a source-level closure proves nothing about how the bundler grouped modules.

```typescript
// src/encryption.ts — the Encryption Package's root entry point. Binds nothing (criterion 9.8).
export type { Encryption } from "./encryption/encryption.interface.js";
export { ENCRYPTION } from "./encryption/encryption.token.js";
export { readEnvelopeHeader } from "./encryption/envelope/read-envelope-header.js";
export { UndecryptableEnvelopeError } from "./encryption/errors/undecryptable-envelope.error.js";
// … the remaining published types and error classes; no Provider Definition, no module.
```

### Shared Core 1 — `SecretSource`, `CRYPTO_SECRET_SOURCE` and `importSecretKey`

**Responsibility:** the one path by which Data Key material and Pepper values reach the process (criterion 23.1), and the one place they exist as bytes.

**Location:** `src/core/secret/`.

```typescript
/**
 * The Crypto Package's port onto the Secret Source (`.agents/rules/secrets.md`).
 *
 * @remarks
 * Implemented by a Composition Author over whatever holds this repository's secrets;
 * this member ships no implementation outside `./testing`. The value is the secret's
 * text as stored — for a Data Key or a Pepper, strict padded base64 (the Key Encoding).
 * The Crypto Package never reads the process environment or a file (criteria 7.4, 16.3).
 */
export interface SecretSource {
  /**
   * @param name - a Secret Name. Never a value.
   * @returns the secret's text, or `undefined` when no value is held under `name`.
   */
  get(name: string): Promise<string | undefined>;
}

/** Token Identity "CryptoSecretSource" (ADR-0055 Decision 1). */
export const CRYPTO_SECRET_SOURCE: Token<SecretSource> =
  defineToken<SecretSource>("CryptoSecretSource");

/** 1–128 characters: an ASCII letter, then ASCII letters, digits and "_". No "$", no ".", no whitespace. */
export const SECRET_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;
export function isSecretName(value: unknown): value is string;
```

```typescript
/** What an import produces. Internal: never exported. */
export type ImportSecretKeyOutcome =
  | { readonly kind: "admitted"; readonly key: CryptoKey }
  | { readonly kind: "absent" } // the Secret Source holds no value
  | { readonly kind: "encoding" } // not strict padded base64
  | { readonly kind: "length"; readonly recorded: number; readonly declared: number };

/**
 * Resolve one secret and import it as a non-extractable CryptoKey.
 *
 * @param usage - `{ algorithm: "AES-GCM", uses: ["encrypt","decrypt"] }` for a Data Key;
 *   `{ algorithm: { name: "HMAC", hash: "SHA-256" }, uses: ["sign"] }` for a Pepper.
 * @param lengthRule - exact length (a Data Key: the Driver's Key Length) or a minimum (a Pepper: 32).
 * @throws {SecretSourceFailedError} Only when the injected SecretSource itself raises.
 */
export function importSecretKey(
  source: SecretSource,
  name: string,
  usage: SecretKeyUsage,
  lengthRule: { readonly exactly: number } | { readonly atLeast: number },
): Promise<ImportSecretKeyOutcome>;
```

```
importSecretKey(source, name, usage, lengthRule):
    text ← await resolveSecret(source, name)            # the ONE SecretSource.get call site; a raise → SecretSourceFailedError(name)
    if text is undefined: return { kind: "absent" }
    bytes ← decodeKeyEncoding(text)                      # step 1 alphabet+padding shape; step 2 canonical round trip
    if bytes is invalid: return { kind: "encoding" }
    try:
        if length(bytes) violates lengthRule:            # step 3 — the ONLY length decision; no padding, no hash, no derivation
            return { kind: "length", recorded: length(bytes), declared: lengthRule's number }
        key ← await subtle.importKey("raw", bytes, usage.algorithm, extractable = false, usage.uses)
        return { kind: "admitted", key }
    finally:
        zero(bytes)                                      # the decoded bytes never outlive this call
```

It returns an outcome rather than throwing, because the two capabilities report a rejected secret differently. Encryption reports a Key Ring Rejection with a closed reason (criteria 6.3, 6.4). Hashing reports `InvalidDriverConfigError` or `AbsentPepperError` (criteria 16.5, 16.8). A function that threw would make each caller catch and re-map, which is how a guard becomes a `catch` that swallows something else. **No outcome carries the text or the bytes.** The `length` outcome carries two integers, and criterion 6.3 requires both of them in the diagnostic. `resolveSecret` wraps a raising port in `SecretSourceFailedError`, which names the Secret Name and the thrown value's constructor name, and never its message.

**Failure modes.** A Secret Source that is unreachable at Host construction is a `SecretSourceFailedError`, and construction fails. A Secret Source that is unreachable at verification (a foreign Pepper Identifier not yet cached) raises the same error to the caller. It is distinguishable from `AbsentPepperError` and from a mismatch.

### Shared Core 2 — `RandomSource` and `systemRandomSource`

**Location:** `src/core/random/`.

```typescript
/** The source of unpredictable bytes every Nonce and every Salt is drawn from (criteria 2.1, 12.4, 23.3). */
export interface RandomSource {
  /** @returns exactly `length` unpredictable bytes. */
  bytes(length: number): Uint8Array;
}

/** Token Identity "CryptoRandomSource". */
export const CRYPTO_RANDOM_SOURCE: Token<RandomSource> =
  defineToken<RandomSource>("CryptoRandomSource");

/** Over globalThis.crypto.getRandomValues — the ONE call site; requests above 65536 bytes are filled in chunks. */
export const systemRandomSource: RandomSource;
```

Injected into both capabilities (criteria 2.10, 22.8's sibling for randomness). A test supplies `createRecordedRandomSource([...])` (criterion 11.2) or `createSeededRandomSource(seed)`.

### Shared Core 3 — `constantTimeEqual`

**Location:** `src/core/bytes/constant-time-equal.ts`. Exported from no entry point. Criterion 17.6 forbids publishing a comparison that derives nothing, and the reference's exported `timingSafeCompare` was defect 3.

```typescript
/**
 * Compare two secret-derived byte sequences in time independent of the position of the
 * first differing byte (criteria 13.3, 11.6's rule for any future authenticator, 23.2).
 *
 * @throws {RangeError} When the lengths differ. Every caller reaches this with two
 *   sequences whose length the recorded parameters fix; unequal length means a parse
 *   admitted something it should have refused — a program defect, raised, never `false`.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean;
```

```
constantTimeEqual(a, b):
    if length(a) ≠ length(b): throw RangeError        # decided on lengths the Recorded Cost Parameters fix, before the loop
    difference ← 0
    for i in 0 .. length(a) − 1:                      # every byte read, no early exit
        difference ← difference OR (a[i] XOR b[i])
    return difference = 0
```

**The construction argument** (which Assumption 6 of the hashing requirements and Assumption 15 of the encryption requirements ask for in place of a timing test). The loop has no data-dependent branch, no early return, and no data-dependent memory index. It reads both operands in full and accumulates a difference mask, which is the algorithm of OpenSSL's `CRYPTO_memcmp`. Both operands always have the same length, and the **Recorded Cost Parameters** fix it, never the submitted Plaintext: scrypt's `l`, argon2's tag length recorded implicitly by the PHC hash field's decoded length (32 bytes, and the parse rejects any other), and bcrypt's 23-byte derived tail of a 60-character encoding. What this does not claim: that a JIT never introduces a data-dependent path, and that a benchmark could show it. That limit is stated under "Out of scope for automated testing".

### Shared Core 4 — strict codecs, `utf8`, `zero`, `subtle`, errors

**Location:** `src/core/bytes/`, `src/core/webcrypto/`, `src/core/errors/`.

- `base64.ts`: strict RFC 4648 §4. `decode(text, { padded: true | false })` returns bytes or `null`. It accepts only the declared padding form, and it requires `encode(decode(text)) === text`. Written without `Buffer`, so it is portable. The Key Encoding uses `padded: true`. PHC fields use `padded: false`.
- `base64url.ts`: strict RFC 4648 §5, unpadded, canonical. Used by the Encoded Form.
- `utf8.ts`: `encodeUtf8`, `decodeUtf8` (a `TextDecoder` with `fatal: true`, so malformed UTF-8 is a failure rather than U+FFFD), and `utf8ByteLength`. Criterion 12.6 counts bytes, not UTF-16 units.
- `zero.ts`: `zero(buffer)` fills with `0`. Called in a `finally` wherever derived or decoded bytes exist (criterion 12.8).
- `subtle.ts`: `getSubtle()` returns `globalThis.crypto.subtle` and throws a `TypeError` naming the missing runtime capability if it is absent. It is the only reference to `globalThis.crypto.subtle`.
- `crypto.error.ts` and `secret-source-failed.error.ts` — see Error Handling.

### Encryption 1 — `Encryption`, the Port Type

**Location:** `src/encryption/encryption.interface.ts`. Declared in this member (ADR-0035, criterion 9.3) and named for the capability (ADR-0038 Amendment 1, criterion 9.4).

```typescript
/**
 * Hold a value in a form recoverable only with the Data Key a Key Identifier names,
 * and only if nothing about the record changed.
 *
 * @remarks
 * `encrypt`/`decrypt` are asynchronous, which WebCrypto requires and which a future
 * key-management-service Driver needs. `keyIdentifierOf` is synchronous: it reads the
 * Envelope Header, uses no Data Key and makes no call, and a caller sweeping a store for
 * envelopes under a Retired Data Key must not pay a round trip per row (criterion 5.8).
 * No operation returns a Data Key (criterion 7.1).
 */
export interface Encryption {
  /**
   * @throws {UnserializablePlaintextError} When the Plaintext has no Serializable Representation.
   * @throws {EncryptionBudgetExhaustedError} When the Primary Data Key has reached its Encryption Budget.
   */
  encrypt(plaintext: Plaintext, options?: EncryptOptions): Promise<string>;

  /**
   * @throws {UndecryptableEnvelopeError} Wrong Data Key, modified, truncated or malformed envelope,
   *   or an Algorithm Identifier that disagrees. One outcome, one message.
   * @throws {UnknownEnvelopeVersionError} When the recorded Envelope Version is not published.
   * @throws {UnknownKeyIdentifierError} When no Key Ring Entry records the recorded Key Identifier.
   * @throws {DeserializationFailedError} When authentication succeeded and the Payload Bytes are
   *   not a form the requested deserialization accepts.
   */
  decrypt<T = unknown>(envelope: string, options?: DecryptOptions<T>): Promise<T>;

  /**
   * @throws {UnknownEnvelopeVersionError} When the recorded Envelope Version is not published.
   * @throws {UndecryptableEnvelopeError} When the value is not in a published Encoded Form.
   */
  keyIdentifierOf(envelope: string): string;
}

export type Plaintext =
  string | number | boolean | null | readonly Plaintext[] | { readonly [key: string]: Plaintext };

export interface EncryptOptions {
  /** Bound into the Authenticator, absent from the Ciphertext (4.5). Absent and zero-length differ (4.3, 4.4). */
  readonly associatedData?: Uint8Array | string;
}

export interface DecryptOptions<T> {
  readonly associatedData?: Uint8Array | string;
  /** Criterion 1.8's requested deserialization, applied only after authentication succeeded. */
  readonly guard?: (value: unknown) => value is T;
}
```

`getKey()` was on the reference's Port Type, so every implementation had to publish key material (defect 10). Here the three return types are `Promise<string>`, `Promise<T>` and `string`, and there is nothing to add a key to. `generateKey()` has no home either (criterion 7.6).

### Encryption 2 — `AeadPrimitive` and the AES-GCM Driver

**Location:** `src/encryption/aead-primitive.interface.ts` and `src/encryption/drivers/aes-gcm/aes-gcm.primitive.ts`. The directory is `drivers` (criterion 9.6, spec 013 criterion 7.5).

```typescript
/** A local-key authenticated construction, reduced to what the envelope needs. Not a Port Type. */
export interface AeadPrimitive {
  readonly algorithmIdentifier: AlgorithmIdentifier; // recorded in segment 2
  readonly keyLength: number; // criterion 6.2's Key Length
  readonly nonceLength: number; // criterion 2.2's Nonce Length
  readonly authenticatorLength: number; // fixed, so the body needs no length prefix
  readonly defaultEncryptionBudget: number; // criterion 2.6

  /** Import admitted Data Key bytes as a non-extractable CryptoKey. Called only by importSecretKey's usage. */
  readonly keyUsage: SecretKeyUsage;
  /** Produce the Ciphertext and the Authenticator. Holds nothing. */
  seal(input: SealInput): Promise<SealOutput>;
  /** Recover the Payload Bytes or reject with anything — the caller collapses every rejection. */
  open(input: OpenInput): Promise<Uint8Array>;
}

export interface SealInput {
  readonly key: CryptoKey;
  readonly nonce: Uint8Array;
  readonly header: Uint8Array;
  readonly plaintext: Uint8Array;
}
export interface SealOutput {
  readonly ciphertext: Uint8Array;
  readonly authenticator: Uint8Array;
}
export interface OpenInput {
  readonly key: CryptoKey;
  readonly nonce: Uint8Array;
  readonly header: Uint8Array;
  readonly ciphertext: Uint8Array;
  readonly authenticator: Uint8Array;
}
```

```typescript
/** AES-256 in Galois/Counter Mode — the one construction this member ships. */
export const aesGcmPrimitive: AeadPrimitive = {
  algorithmIdentifier: "A256GCM",
  keyLength: 32,
  nonceLength: 12,
  authenticatorLength: 16,
  defaultEncryptionBudget: 2 ** 32, // Open Question 4
  keyUsage: { algorithm: "AES-GCM", uses: ["encrypt", "decrypt"] },
  async seal(input) {
    /* … */
  },
  async open(input) {
    /* … */
  },
};
```

```
seal(key, nonce, header, plaintext):
    out ← await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: header, tagLength: 128 }, key, plaintext)
    return { ciphertext: out[0 .. len(out) − 16), authenticator: out[len(out) − 16 .. len(out)) }

open(key, nonce, header, ciphertext, authenticator):
    return await subtle.decrypt({ name: "AES-GCM", iv: nonce, additionalData: header, tagLength: 128 },
                                key, concat(ciphertext, authenticator))   # rejects (OperationError) on a tag mismatch; returns nothing before
```

What a reviewer checks: **`additionalData` is always the Canonical Header, never the caller's Associated Data directly.** AES-GCM treats an empty AAD and an absent AAD identically, and criteria 4.3 and 4.4 require them to differ. **`subtle.decrypt` is one-shot**, so no decrypted byte exists before the tag verified, and the streaming hazard the former design guarded against by call order cannot arise. **Criterion 11.6's comparison is not written here.** The tag comparison happens inside the platform's AES-GCM, so this member contains no authenticator comparison for its shipped Driver. `AGENTS.md` records the rule for a future Driver that computes its own authenticator: use the Shared Core's `constantTimeEqual`, whose length precondition is checked before the loop. That avoids the leak the reference's `verifyMac` had (`aes-cbc.driver.ts:192–214`), where an early return on mismatched lengths made the length observable.

How this closes defects 1, 2, 3 and 6: there is one `AeadPrimitive` and its identifier is `A256GCM`, so there is no CBC path. Segment 2 is **compared** against `primitive.algorithmIdentifier`, and a mismatch is the Constant Failure, not a branch (criterion 3.4). The Canonical Header covers all three header segments (criterion 3.3). And `importSecretKey` is the only function that turns secret text into a key.

### Encryption 3 — the Envelope Codec, the Envelope Registry and the Canonical Header

**Location:** `src/encryption/envelope/`. Unchanged from the former design except that the strict base64url codec is now the Shared Core's.

```text
   segment 0     segment 1                 segment 2                segment 3
   SE1       .   ⟨key id⟩              .   ⟨algorithm id⟩       .   ⟨body⟩
   Envelope      strict base64url of       ASCII token from a       strict base64url of
   Version       the Key Identifier's      closed published set     Nonce ‖ Ciphertext ‖ Authenticator
                 UTF-8 bytes               (v1: A256GCM)
```

- **The version is first**, read by taking the text up to the first `.`, before any arrangement is committed to (criterion 3.5).
- **The Key Identifier is segment 1**, so criterion 5.8 is a split and one short decode. It is base64url-encoded because Requirement 6 does not forbid a `.` in a Key Identifier, and a verbatim one could forge a segment boundary.
- **The Algorithm Identifier is in the clear, from a closed set**, compared before any key is used (criterion 3.2) and usable for routing an envelope to the right instance without trial decryption (defect 8).
- **The body has no length prefixes.** The declared lengths slice it, so there is no field an attacker can edit to change the slicing.
- **Both base64url segments are strict**, so one envelope has one spelling (criterion 3.7).

**Size.** The header overhead is `3 + 1 + ceil(4·|kid|/3) + 1 + |alg| + 1` characters, and the body is `ceil(4·(12 + |payload| + 16)/3)`. **No example envelope appears in this document**: a concrete envelope is a ciphertext, and `.agents/rules/secrets.md` admits none.

```typescript
export interface EnvelopeHeader {
  readonly version: EnvelopeVersion;
  readonly keyIdentifier: string;
  readonly algorithmIdentifier: AlgorithmIdentifier;
}

/** One Envelope Version's arrangement; one instance per published version, retained forever. */
export interface EnvelopeCodec {
  readonly version: EnvelopeVersion;
  serialize(input: {
    header: EnvelopeHeader;
    nonce: Uint8Array;
    ciphertext: Uint8Array;
    authenticator: Uint8Array;
  }): string;
  /** @throws {UndecryptableEnvelopeError} Wrong segment count, non-canonical base64url, empty Key Identifier,
   *  unpublished Algorithm Identifier, or a body shorter than nonceLength + authenticatorLength. */
  parse(
    encodedForm: string,
    lengths: { nonceLength: number; authenticatorLength: number },
  ): ParsedEnvelope;
}

/** Frozen, no default branch: a version it does not hold is UnknownEnvelopeVersionError, never a fallback. */
export const ENVELOPE_REGISTRY: Readonly<Record<EnvelopeVersion, EnvelopeCodec>>;
export type EnvelopeVersion = "SE1";
export type AlgorithmIdentifier = "A256GCM";

/** Criterion 5.8, published: a pure function, no Data Key, no Encryption Instance. */
export function readEnvelopeHeader(encodedForm: string): EnvelopeHeader;
```

```
canonicalHeader(version, keyIdentifier, algorithmIdentifier, associatedData):
    out ← ascii(version) ‖ 0x00 ‖ utf8(keyIdentifier) ‖ 0x00 ‖ ascii(algorithmIdentifier) ‖ 0x00
    if associatedData is absent: out ‖= 0x00
    else: out ‖= 0x01 ‖ uint32be(length(associatedData)) ‖ associatedData
    return out
```

The `0x00` separators and the 32-bit length make the encoding injective. The presence flag separates absent from zero-length Associated Data. The Key Identifier enters as decoded bytes, so the invariant binds a value rather than a spelling.

### Encryption 4 — Key Ring admission, with no repair path

**Location:** `src/encryption/key-ring/`.

```typescript
/**
 * One Key Ring Entry as a Composition Author records it in a Driver Configuration.
 * @remarks Criterion 6.1 with criterion 23.1: the Driver Configuration names the Data Key
 * by Secret Name, and the value arrives only through CRYPTO_SECRET_SOURCE. No field holds
 * key material, so an IR snapshot or registry dump of this configuration carries none.
 */
export interface KeyRingEntryConfig {
  /** The Key Identifier, recorded in every envelope this Data Key produces. */
  readonly id: string;
  /** The Secret Name under which the Secret Source holds this Data Key in the Key Encoding. */
  readonly secret: string;
  /** Exactly one entry of a Key Ring records `true` (6.5, 6.6). */
  readonly primary?: boolean;
  /** Criterion 2.5; where omitted, the construction's default applies (2.6). */
  readonly encryptionBudget?: number;
}

export interface AesGcmEncryptionConfig {
  readonly keyRing: readonly KeyRingEntryConfig[];
}
```

**The Key Encoding is strict padded standard base64**, validated in three steps (alphabet and padding shape, canonical round trip, then the only length decision), because a lenient decoder silently skips foreign characters. It is standard rather than URL-safe because the value is operator-facing, and a value produced by a vault or by `openssl rand -base64 32` is standard base64.

```
admitKeyRing(config, primitive, secretSource):
    if config.keyRing is empty: throw KeyRingRejected("no-primary")                          # 6.5 covers the empty ring
    admitted ← []
    for position, entry in config.keyRing:                                                   # per entry, in order
        if entry.id is empty or all whitespace: throw KeyRingRejected("blank-identifier", position)   # 6.8 — the POSITION
        if not isSecretName(entry.secret): throw KeyRingRejected("secret-name", entry.id)
        outcome ← await importSecretKey(secretSource, entry.secret, primitive.keyUsage, { exactly: primitive.keyLength })
        match outcome.kind:
            "absent"   → throw KeyRingRejected("secret-absent", entry.id)
            "encoding" → throw KeyRingRejected("encoding", entry.id)                          # 6.4
            "length"   → throw KeyRingRejected("length", entry.id, outcome.recorded, outcome.declared)   # 6.3
        budget ← entry.encryptionBudget ?? primitive.defaultEncryptionBudget                 # 2.5, 2.6
        if budget is not an integer > 0: throw KeyRingRejected("budget", entry.id)           # 2.9
        admitted ‖= { keyIdentifier: entry.id, key: outcome.key, budget, isPrimary: entry.primary === true }
    if identifiers of admitted have a duplicate d: throw KeyRingRejected("duplicate-identifier", d)   # 6.7
    primaries ← admitted where isPrimary
    if count(primaries) = 0: throw KeyRingRejected("no-primary")                             # 6.5
    if count(primaries) > 1: throw KeyRingRejected("many-primaries", identifiers of primaries)        # 6.6
    return KeyRing { primary: primaries[0], entryFor, keyIdentifiers }
```

Per-entry checks run before cross-entry checks. A blank Key Identifier cannot take part in a duplicate check, which is why criterion 6.8 names a position. `secret-name` and `secret-absent` are two reasons the consolidation adds. No criterion states them, but each is a Key Ring Rejection naming the Key Identifier, and criterion 6.11's timing applies to both. **The Admitted Key Ring is exported from no entry point.** `createAeadEncryption` closes over it, and the returned instance has three methods, no data properties, and a `toJSON()` that reports `{ algorithmIdentifier, keyIdentifiers }` only.

### Encryption 5 — `createAeadEncryption`: the ordering, the budget and the collapse

**Location:** `src/encryption/create-aead-encryption.ts`; wrapped by `drivers/aes-gcm/create-aes-gcm-encryption.ts`.

```typescript
/**
 * Build an Encryption Instance. Every behavioural criterion of Requirements 1–5 and 8 is implemented here, once.
 * @throws {KeyRingRejectedError} From admitKeyRing — Requirement 6.
 */
export function createAeadEncryption(options: {
  readonly config: AesGcmEncryptionConfig;
  readonly primitive: AeadPrimitive;
  readonly secretSource: SecretSource;
  readonly randomSource: RandomSource;
  readonly version?: EnvelopeVersion;
}): Promise<Encryption>;

/** The plain factory the Driver wraps; buildable today. */
export function createAesGcmEncryption(
  config: AesGcmEncryptionConfig,
  secretSource: SecretSource,
  randomSource: RandomSource,
): Promise<Encryption>;
```

```
encrypt(plaintext, options):
    payload ← toPlaintextBytes(plaintext)                                   # 1.1, 1.6 — before any side effect
    entry   ← ring.primary                                                  # 5.1
    if counter.countFor(entry) ≥ entry.budget:
        throw EncryptionBudgetExhausted(entry.keyIdentifier, entry.budget)  # 2.7
    nonce   ← randomSource.bytes(primitive.nonceLength)                     # 2.1, 2.2, 23.3
    header  ← { version, keyIdentifier: entry.keyIdentifier, algorithmIdentifier: primitive.algorithmIdentifier }   # 3.1
    aad     ← canonicalHeader(header, options?.associatedData)              # 3.3, 4.x
    sealed  ← await primitive.seal({ key: entry.key, nonce, header: aad, plaintext: payload })
    counter.record(entry)                                                   # only after a successful seal
    return codecFor(version).serialize({ header, nonce, ...sealed })        # 3.7

decrypt(encodedForm, options):
    # Pre-Key Phase
    version ← segment 0, or Constant Failure unless exactly 4 segments
    codec   ← ENVELOPE_REGISTRY[version] or UnknownEnvelopeVersion(version)                        # 3.5
    parsed  ← codec.parse(encodedForm, primitive lengths)                                            # 1.4, 1.7, 3.7
    entry   ← ring.entryFor(parsed.header.keyIdentifier)
              or UnknownKeyIdentifier(parsed.header.keyIdentifier, ring.keyIdentifiers)             # 5.2, 5.5, 5.6, 8.6
    if parsed.header.algorithmIdentifier ≠ primitive.algorithmIdentifier: throw Constant Failure    # 3.2, 3.4
    # Post-Key Phase
    aad ← canonicalHeader(parsed.header, options?.associatedData)
    try: payload ← await primitive.open({ key: entry.key, nonce, header: aad, ciphertext, authenticator })
    catch anything: throw Constant Failure                                                           # 1.3, 8.1–8.3, 8.5 — one site, no argument
    return fromPlaintextBytes(payload, options?.guard)                                               # 1.5, 1.8, 8.4

keyIdentifierOf(encodedForm):
    return readEnvelopeHeader(encodedForm).keyIdentifier                                             # 5.8 — no key, no await
```

Four structural facts carry over unchanged. The Constant Failure's constructor takes no argument. The budget is recorded only after a successful seal. Serialization precedes the budget check and the nonce draw, so criterion 1.6's rejection has no side effect. The Encryption Counter is per instance and per process (Open Question 4).

**Plaintext serialization** (`src/encryption/plaintext/`). `toPlaintextBytes` walks the value and rejects a function, a symbol, a `bigint`, a host object or a cycle, naming the operation and the dotted field path. It then returns UTF-8 of the JSON text. A bare `JSON.stringify` would silently drop or convert values. `fromPlaintextBytes` decodes UTF-8 (fatal), parses JSON, applies the guard, and reports any failure as `DeserializationFailedError`. It is reachable from exactly one line, after `open` resolved. Criterion 1.2's zero-length Plaintext is `""`. Binary Plaintexts are not supported in `SE1` (Open Question 7).

### Encryption 6 — the keyed binding

**Location:** `src/encryption/drivers/aes-gcm/define-aes-gcm-encryption.ts` and `src/encryption/keyed/`. Published at `./encryption/keyed`.

```typescript
// BLOCKED: defineDriver does not exist yet (spec 013).
export const aesGcmEncryption = defineDriver(AES_GCM_ENCRYPTION, {
  config: driverConfig<AesGcmEncryptionConfig>(),
  inject: [CRYPTO_SECRET_SOURCE, CRYPTO_RANDOM_SOURCE] as const,
  scope: Scope.DEFAULT, // Eager Registration — criterion 6.11 (Open Question 3)
  useFactory: (config, secretSource: SecretSource, randomSource: RandomSource) =>
    createAesGcmEncryption(config, secretSource, randomSource),
});

// BLOCKED: defineKeyed does not exist yet (spec 013).
export const encryptionKeyed = defineKeyed(ENCRYPTION, {
  keys: { "aes-gcm": { driver: aesGcmEncryption, config: { keyRing: [] } } }, // shape; a Composition Author supplies the ring
  defaultKey: "aes-gcm", // criterion 9.5
});
```

`Scope.DEFAULT` is the load-bearing line: the spec 004 Startup Sequence constructs it at `start()`, so a Key Ring Rejection is a `StartupFailedError` naming the module (criteria 6.9–6.11). A contributed Key Entry (criterion 9.9) needs no reservation: `contributeKeys(encryptionKeyed, { … })`. A Key nothing records (criterion 9.11) is reported by spec 013's `DriverNotDeclaredError`, which names the Key and the Key List. The factory is `async` because admission resolves secrets (Open Question 3).

### Hashing 1 — `Hasher`, the Port Type

**Location:** `src/hashing/hasher.interface.ts`. Declared in this member (criterion 18.3) and named `Hasher` (criterion 18.4, Assumption 3 of the hashing requirements).

```typescript
/**
 * Turn a Plaintext into a Digest, verify a Plaintext against one, and describe a Digest.
 *
 * @remarks
 * A match and a mismatch are the two arms of `VerificationResult`; a failure is a thrown
 * `HashingError`. `boolean` never appears in a return position of verify, so an
 * implementation has nowhere to put "I am broken" except a throw (reference defect 1).
 * No operation admits a Cost Parameter (criterion 15.8).
 */
export interface Hasher {
  readonly algorithm: AlgorithmName;
  /** 72 for bcrypt (19.4); 1024 for argon2 and scrypt (recorded in README.md). */
  readonly maximumPlaintextLength: number;

  /**
   * @throws {InvalidPlaintextError} Zero bytes (12.7) or over maximumPlaintextLength (12.6).
   * @throws {ImplementationFailureError} When the algorithm implementation raises.
   */
  hash(plaintext: string): Promise<string>;

  /**
   * @throws {MalformedDigestError} Unreadable algorithm, Cost Parameter block or Salt (13.4).
   * @throws {ImplementationFailureError} When the implementation raises during derivation (13.5).
   * @throws {UnknownAlgorithmError} When no Key Entry names the Digest's algorithm (19.6).
   * @throws {AbsentPepperError} When the Digest names a Pepper the Secret Source holds no value for (16.8).
   * @throws {SecretSourceFailedError} When the Secret Source itself raises.
   */
  verify(plaintext: string, digest: string): Promise<VerificationResult>;

  /** Synchronous; bound to verify's `outdated` for the same Digest (14.6). `against` replaces the configuration (14.7). */
  isOutdated(digest: string, against?: CostParameters): boolean;

  /** Total: an unrecognised value is described, not rejected (20.6). */
  describe(digest: string): DigestDescription;
}

export interface VerificationResult {
  readonly matched: boolean;
  /** Present on both arms: criteria 14.1–14.5 condition on the Digest, not on the match. */
  readonly outdated: boolean;
}

export type AlgorithmName =
  "argon2id" | "argon2i" | "argon2d" | "scrypt" | "bcrypt" | "unrecognised";

export interface DigestDescription {
  readonly algorithm: AlgorithmName;
  /** `null` for an unrecognised value; a member is `null` where that field is absent (14.5). */
  readonly costParameters: Readonly<Record<string, number | null>> | null;
}

export type CostParameters =
  | {
      readonly algorithm: "argon2id";
      readonly memoryCost?: number;
      readonly timeCost?: number;
      readonly parallelism?: number;
    }
  | {
      readonly algorithm: "scrypt";
      readonly cost?: number;
      readonly blockSize?: number;
      readonly parallelization?: number;
      readonly keyLength?: number;
    }
  | { readonly algorithm: "bcrypt"; readonly rounds?: number };
```

`isOutdated` is synchronous even for a Pepper Envelope, because the foreign-Pepper term compares identifiers and needs no Pepper value.

**Usage — the upgrade-on-login pattern**, the one non-obvious use of this surface (criterion 17.7: every credential check goes through `verify`):

```typescript
const result = await hasher.verify(submitted, stored);
if (!result.matched) return deny();
if (result.outdated) {
  const upgraded = await hasher.hash(submitted); // produced first …
  await users.replaceDigest(userId, upgraded); // … written second; the old Digest stays valid until then
}
return allow();
```

### Hashing 2 — Digest grammars and parsing

**Location:** `src/hashing/drivers/<algorithm>/parse-<algorithm>-digest.ts`, each returning `ParsedDigest` (`src/hashing/parsed-digest.interface.ts`). The grammars are given as grammars. **This document contains no Digest, Salt, Plaintext or Pepper instance** (criterion 17.8).

| Hasher          | Grammar                                                                                                              | Salt                                                          | Parse failures                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Argon2          | `$<variant>$v=19$m=<memoryCost>,t=<timeCost>,p=<parallelism>$<unpadded base64 salt>$<unpadded base64 derived>` (PHC) | 16 bytes from the Random Source                               | unknown variant tag; salt or derived not strict unpadded base64; derived not 32 bytes; fewer than six `$` fields |
| Scrypt          | `$scrypt$N=<cost>,r=<blockSize>,p=<parallelization>,l=<keyLength>$<unpadded base64 salt>$<unpadded base64 derived>`  | 32 bytes from the Random Source                               | `l` absent, or `derived.length ≠ l`; salt shorter than 16 bytes                                                  |
| Bcrypt          | `$<variant>$<rounds>$<22-char salt><31-char derived>`                                                                | 16 bytes from the Random Source, encoded in bcrypt's alphabet | total length not 60; variant not a bcrypt tag; rounds not two digits                                             |
| Pepper Envelope | `$sh1$<pepperIdentifier>$<any grammar above>`                                                                        | —                                                             | identifier not a Secret Name; nothing after the third `$`                                                        |

A field the parser does not find is `null` in `ParsedDigest.parameters` and is **never** seeded from the configuration, because a parse function takes one argument, the Digest. That makes reference defect 8 (an unreadable parameter block reported as up to date) unreachable. The scrypt grammar records `l`, so a truncated derived value is a `MalformedDigestError` rather than a silently shorter comparison. Where a Digest parses completely except that a Work Vector field is **absent**, the result is `null`, which is outdated (criterion 14.5). Where the structure itself is unreadable, the parse raises (criterion 13.4). Open Question 12(b) records this distinction.

### Hashing 3 — `compareWork`, outdatedness that never rehashes downward

**Location:** `src/hashing/compare-work.ts`, `src/hashing/work-vector.type.ts`.

```typescript
/** Outdated exactly when some component of the parsed Work Vector is `null` or strictly less than `against`'s. */
export function compareWork(parsed: ParsedDigest, against: ResolvedCostParameters): boolean;
```

| Hasher | Work Vector                                     | Excluded, and why                                                                        |
| ------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Argon2 | `(memoryCost, timeCost)`                        | `parallelism`: for fixed `m` and `t`, more lanes divide the same work (Open Question 11) |
| Scrypt | `(cost, blockSize, parallelization, keyLength)` | nothing                                                                                  |
| Bcrypt | `(rounds)`                                      | nothing                                                                                  |

"Outdated iff some component is strictly less or `null`" gives three results. Equal in every component is not outdated (14.1). Less in any component is outdated (14.2), including the mixed case. Greater in every component is not outdated (14.3). The reference's `!==` rehashed downward (`bcrypt.driver.ts:90–95`). `<` cannot, because the rehash uses the Configured Cost Parameters, which criterion 15.4 has already bounded.

### Hashing 4 — `checkPlaintext`: one function, two named call sites

**Location:** `src/hashing/check-plaintext.ts`.

```typescript
export type PlaintextOperation = "hash" | "verify";
/** Returns a reason rather than throwing: `hash` raises InvalidPlaintextError (12.6, 12.7); `verify` returns a mismatch (13.7). */
export function checkPlaintext(
  plaintext: string | Uint8Array,
  maximumPlaintextLength: number,
  operation: PlaintextOperation,
): "ok" | "empty" | "too-long";
```

The two call sites are the outermost `hash` entry (against the selected Hasher's maximum) and the dispatched Hasher's `verify` entry. Byte length is `utf8ByteLength` from the Shared Core. At verification, an over-length Plaintext returns a mismatch without deriving (Open Question 12(c)).

### Hashing 5 — `withPepper` and the Pepper Envelope

**Location:** `src/hashing/pepper/`.

```typescript
/**
 * Wrap a Hasher so a configured Pepper contributes to every Digest and a Digest recording a
 * Pepper Identifier is verified with that Pepper.
 *
 * @param pepperIdentifier - a Secret Name, or `null` for no Pepper (16.10) — then no envelope is written.
 * @param pepperKeys - the cache of non-extractable HMAC-SHA-256 CryptoKeys; filled for the declared identifier
 *   at Host construction (16.5) and on demand for a foreign identifier a Digest records (16.7).
 */
export function withPepper(
  inner: Hasher,
  pepperKeys: PepperKeyCache,
  pepperIdentifier: string | null,
): Hasher;

export interface PepperKeyCache {
  /** Resolves through importSecretKey(CRYPTO_SECRET_SOURCE, identifier, HMAC usage, { atLeast: 32 }). */
  keyFor(
    identifier: string,
  ): Promise<
    { kind: "admitted"; key: CryptoKey } | { kind: "absent" } | { kind: "encoding" | "length" }
  >;
}
```

What goes inward is `HMAC-SHA-256(pepperKey, utf8(plaintext))`, 32 bytes, computed through `subtle.sign`. Three consequences. The inner Hasher never sees a Pepper, so criterion 16.2 holds because no Pepper value is in scope where the Digest is built. The inner input is a fixed 32 bytes, inside bcrypt's 72 and clear of its NUL-byte truncation. And criterion 12.6's check has therefore already happened further out, at the outermost `hash`. The Pepper Envelope is written **only** when a Pepper contributed, so a no-Pepper corpus stays in each algorithm's canonical encoding (Open Question 10). **Rotation**: a Digest naming a different identifier is verified with the identifier the Digest names (16.7) and reported outdated (16.9). A Bare Digest verified while a Pepper is configured is verified without a Pepper and reported outdated for the same reason.

### Hashing 6 — `withAlgorithmDispatch`

**Location:** `src/hashing/with-algorithm-dispatch.ts`.

```typescript
/**
 * @param selected - every `hash` goes here (15.7).
 * @param algorithmMap - the Hasher that reads each algorithm, derived from the Key Table; passed explicitly so this is testable before defineKeyed.
 * @param keyList - the Key Table's Keys in ascending order, for 19.6's diagnostic.
 */
export function withAlgorithmDispatch(
  selected: Hasher,
  algorithmMap: ReadonlyMap<AlgorithmName, Hasher>,
  keyList: readonly string[],
): Hasher;
```

`verify`, `isOutdated` and `describe` dispatch on `describeDigest(digest).algorithm`. A Digest whose algorithm is not `selected.algorithm` has criterion 14.4's term ORed in. An algorithm the map does not hold raises `UnknownAlgorithmError` naming it and the Key List (19.6).

### Hashing 7 — the three Hashers

**Location:** `src/hashing/drivers/{argon2,scrypt,bcrypt}/`. Each `implements Hasher` directly, and **no class is exported that any Hasher extends** (criterion 18.11).

```typescript
export class Argon2Hasher implements Hasher {
  readonly algorithm = "argon2id" as const; // criterion 19.8
  readonly maximumPlaintextLength = 1024;
  /** @param parameters - already validated by resolveCostParameters; @param randomSource - Salts (23.3). */
  constructor(
    parameters: ResolvedArgon2Parameters,
    randomSource: RandomSource,
    implementation: Argon2Implementation,
  );
  hash(plaintext: string): Promise<string>;
  verify(plaintext: string, digest: string): Promise<VerificationResult>;
  isOutdated(digest: string, against?: CostParameters): boolean;
  describe(digest: string): DigestDescription;
}
// ScryptHasher (maximumPlaintextLength 1024) and BcryptHasher (maximumPlaintextLength 72, criterion 19.4) have the same shape.
```

| Hasher | Derivation                                                                                                 | Implementation                              | Availability Probe (criterion 19.3)       |
| ------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------- |
| Argon2 | `crypto.argon2("argon2id", { message, nonce: salt, memory: m, passes: t, parallelism: p, tagLength: 32 })` | `node:crypto` (Node ≥ 24.7)                 | `typeof crypto.argon2 === "function"`     |
| Scrypt | `crypto.scrypt(message, salt, l, { N, r, p, maxmem: 128·N·r·p + 1 MiB })`                                  | `node:crypto` — no package (criterion 19.2) | always available on Node                  |
| Bcrypt | `bcrypt.hash(message, "$2b$" + rounds + "$" + bcryptBase64(salt16))`                                       | `bcryptjs`, optional peer                   | `await import("bcryptjs")` resolves, once |

```
verify(plaintext, digest):
    parsed = parse(digest)                                   # throws MalformedDigestError — 13.4
    if checkPlaintext(plaintext, maximumPlaintextLength, "verify") ≠ "ok":
        return { matched: false, outdated: compareWork(parsed, configured) }       # 13.7
    try: derived = derive(plaintext, parsed.salt, parsed.parameters)             # 13.6 — PARSED, never configured
    catch e: raise ImplementationFailureError(algorithm, constructorNameOf(e))    # 13.5
    try: matched = constantTimeEqual(derived, parsed.derived)                     # 13.3, 23.2
    finally: zero(derived)                                                        # 12.8
    return { matched, outdated: compareWork(parsed, configured) }
```

The parse is first, so a malformed Digest cannot be a mismatch. The guard is before the derivation, so an inadmissible Plaintext costs no work. The derivation reads only `parsed.parameters`, so criterion 13.6 holds because no other value is in scope. The derived buffer is zeroed in a `finally`.

### Hashing 8 — Cost Parameters: configuration, bounds, defaults

**Location:** `src/hashing/hasher-driver-config.interface.ts`, `cost-parameter-bounds.ts`, `resolve-cost-parameters.ts`.

```typescript
/** One Key Entry's config. Every Cost Parameter optional (15.2); a Pepper is named, never carried (16.4). */
export interface HasherDriverConfig {
  readonly algorithm: "argon2id" | "scrypt" | "bcrypt";
  readonly memoryCost?: number;
  readonly timeCost?: number;
  readonly parallelism?: number;
  readonly cost?: number;
  readonly blockSize?: number;
  readonly parallelization?: number;
  readonly keyLength?: number;
  readonly rounds?: number;
  /** A Secret Name, or absent for no Pepper (16.10). */
  readonly pepperIdentifier?: string;
}

/**
 * @throws {InvalidDriverConfigError} Out of bounds (15.4), non-integer (15.5), scrypt cost not a power of two (15.9),
 *   a field carrying a Pepper value (16.4 — the message names the Key and omits the value), or a pepperIdentifier
 *   that is not a Secret Name.
 */
export function resolveCostParameters(
  key: string,
  config: HasherDriverConfig,
): ResolvedCostParameters;
```

| Hasher | Cost Parameter          | Least | Greatest | Default | Why this floor                                                                                                     |
| ------ | ----------------------- | ----- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| Argon2 | `memoryCost` (KiB)      | 8192  | 4194304  | 65536   | Below OWASP's 19456, admitted so the suite runs at 8 MiB; a lower production value is a decision `README.md` names |
| Argon2 | `timeCost`              | 2     | 20       | 3       | OWASP's floor                                                                                                      |
| Argon2 | `parallelism`           | 1     | 16       | 1       | the guidance; the reference's 4 was an unnamed literal                                                             |
| Scrypt | `cost` (`N`)            | 16384 | 4194304  | 131072  | `2^14` is the lowest power of two worth admitting; `2^17` is the guidance                                          |
| Scrypt | `blockSize` (`r`)       | 1     | 32       | 8       | `r=1` for the suite; `r=8` the guidance                                                                            |
| Scrypt | `parallelization` (`p`) | 1     | 16       | 1       | guidance                                                                                                           |
| Scrypt | `keyLength` (`l`)       | 32    | 128      | 64      | a full SHA-256-width derived value                                                                                 |
| Bcrypt | `rounds`                | 10    | 16       | 12      | OWASP's floor; 16 is about eight seconds per derivation                                                            |

A Pepper-value field is any key of the config whose name matches `/pepper/i` other than `pepperIdentifier`. The check is structural, so a value never has to be looked at to be refused.

### Hashing 9 — the keyed binding and Host construction

**Location:** `src/hashing/keyed/`. Published at `./hashing/keyed`.

```typescript
// BLOCKED on defineKeyed (spec 013). Shape only.
export const hashingKeyed = defineKeyed(HASHING, {
  defaultKey: "argon2", // criterion 18.6; AGENTS.md records why (19.7)
  keys: {
    argon2: { driver: defineArgon2Hasher, config: { algorithm: "argon2id" } },
    scrypt: { driver: defineScryptHasher, config: { algorithm: "scrypt" } },
    bcrypt: { driver: defineBcryptHasher, config: { algorithm: "bcrypt" } },
  },
});
```

`hashingCoreModule`'s startup work, in order: resolve every Key Entry's Cost Parameters, then run every Availability Probe, then admit every declared Pepper Identifier through the pepper cache, then allow the startup lifecycle hook. Every refusal of every kind is collected and reported together, naming every offending Key (criteria 15.6, 16.5, 19.3). Because the Key Table records a bcrypt Key Entry (criterion 18.2), a composition that imports `./hashing/keyed` has the bcrypt probe run at Host construction. `bcryptjs` is therefore optional for every entry point except the keyed binding (Open Question 16). `createHashingChain(selectedKey, keyTable, deps)` is the buildable-today composition that the two blocked files wrap.

## Data Model

The member persists nothing and owns no schema. Its entities are two Driver Configuration shapes, the Admitted Key Ring, and two string formats (the Encoded Form and the Digest grammars). The relationships are what a rotation moves.

```mermaid
erDiagram
    SECRET_SOURCE ||--o{ KEY_RING_ENTRY : "holds the Data Key named by"
    SECRET_SOURCE ||--o{ HASHER_KEY_ENTRY : "holds the Pepper named by"
    ENCRYPTION_INSTANCE ||--|{ KEY_RING_ENTRY : "admits"
    KEY_RING_ENTRY ||--o{ CIPHERTEXT_ENVELOPE : "Key Identifier names"
    HASHER_KEY_ENTRY ||--o{ DIGEST : "Cost Parameters and Pepper Identifier recorded in"
    KEY_RING_ENTRY {
        string id "Key Identifier"
        string secret "Secret Name — never a value"
        boolean primary "exactly one true per ring"
        int encryptionBudget "optional"
    }
    CIPHERTEXT_ENVELOPE {
        string version "segment 0 — SE1"
        string keyIdentifier "segment 1 — base64url"
        string algorithmIdentifier "segment 2 — A256GCM"
        bytes body "segment 3 — nonce, ciphertext, authenticator"
    }
    HASHER_KEY_ENTRY {
        string algorithm "argon2id, scrypt or bcrypt"
        int costParameters "per the bounds table"
        string pepperIdentifier "optional Secret Name"
    }
    DIGEST {
        string pepperEnvelope "optional $sh1$ identifier"
        string algorithm "recorded tag"
        string parameters "Recorded Cost Parameters"
        bytes salt "at least 16 bytes"
        bytes derived "fixed by the parameters"
    }
```

```typescript
/** The Admitted Key Ring. Declared in src/encryption/key-ring/; exported from no entry point. */
interface AdmittedKeyRingEntry {
  readonly keyIdentifier: string;
  /** Non-extractable; its bytes are unreachable from JavaScript. */
  readonly key: CryptoKey;
  readonly encryptionBudget: number;
  readonly isPrimary: boolean;
}
interface KeyRing {
  readonly primary: AdmittedKeyRingEntry;
  entryFor(keyIdentifier: string): AdmittedKeyRingEntry | undefined;
  /** Safe to print: criterion 5.5's diagnostic names these. */
  readonly keyIdentifiers: readonly string[];
}

/** Hashing's parse result. Internal. */
interface ParsedDigest {
  readonly algorithm: AlgorithmName;
  readonly parameters: Readonly<Record<string, number | null>>;
  readonly salt: Uint8Array;
  readonly derived: Uint8Array;
}
```

| Field                                 | Type             | Nullable | Meaning                                                  | Mutable after write                                                 |
| ------------------------------------- | ---------------- | -------- | -------------------------------------------------------- | ------------------------------------------------------------------- |
| `KeyRingEntryConfig.id`               | `string`         | no       | Label recorded in every envelope this Data Key produces  | No — changing it orphans every envelope under the old label         |
| `KeyRingEntryConfig.secret`           | `string`         | no       | Secret Name of the Data Key in the Secret Source         | No at run time — read once at admission                             |
| `KeyRingEntryConfig.primary`          | `boolean`        | yes      | Whether new envelopes use this Data Key                  | No — a rotation is a configuration change and a new construction    |
| `KeyRingEntryConfig.encryptionBudget` | `number`         | yes      | Envelopes this Data Key may produce per instance         | No                                                                  |
| `AdmittedKeyRingEntry.key`            | `CryptoKey`      | no       | The admitted, non-extractable Data Key                   | No — never copied, never a property of the returned instance        |
| `EnvelopeHeader.*`                    | strings          | no       | Version, Key Identifier, Algorithm Identifier            | No — authenticated; an edit is a Decryption Failure                 |
| Encryption Counter                    | `number`         | no       | Envelopes under the Primary Data Key since construction  | **Yes** — the member's one mutable value; per instance, per process |
| `HasherDriverConfig.algorithm`        | literal union    | no       | Which Hasher this Key Entry names                        | No                                                                  |
| `HasherDriverConfig.<cost parameter>` | `number`         | optional | One Cost Parameter; default from the bounds table        | No                                                                  |
| `HasherDriverConfig.pepperIdentifier` | `string`         | optional | Secret Name of the Pepper — never a value (16.4)         | No                                                                  |
| `ParsedDigest.parameters[k]`          | `number \| null` | no       | A Recorded Cost Parameter, or `null` where absent (14.5) | No                                                                  |
| `ParsedDigest.salt` / `.derived`      | `Uint8Array`     | no       | Read from the Digest                                     | No — `derived` is zeroed when the operation ends                    |

### Migrations

There is no schema. The member has two format migrations, and each is additive by procedure.

**Envelope Version.** (1) Add the token to `EnvelopeVersion` and a new codec module, and never edit an existing codec. (2) Add a row to `ENVELOPE_REGISTRY` and remove none. (3) Change the `version` the Driver passes. (4) Record it in `AGENTS.md` (criterion 10.9). (5) The criterion 3.6 regression test round-trips **each** version's own serializer through the current parser. It builds no stored fixture, because a stored envelope is a ciphertext.

**Digest corpus.** Raising a cost, changing the Default Key or rotating a Pepper migrates by upgrade-on-login (Requirement 14). A Pepper rotation is: add the new Pepper to the Secret Source, then change the Key Entry's `pepperIdentifier`, then keep the old Pepper until the corpus has turned over. Every prefix of that sequence is safe.

## Correctness Properties

Derived by classifying every criterion of `requirements.md` in order, 1.1 through 23.6. Properties 1–48 are the former spec 020 properties in their original numbering. Properties 49–110 are the former spec 018 properties 1–62, renumbered by +48, with their `**Validates:**` lines renumbered by +11. Where the consolidation changed the mechanism — the Secret Source replacing the `PepperSource` port, `constantTimeEqual` replacing `equalInConstantTime`, a non-extractable `CryptoKey` replacing a closure-held key, a capability's own entry replacing `"."` — the property's wording names the new mechanism, and its quantified domain and condition are unchanged. Properties 111–115 are new, for Requirement 23.

Property 1: A Plaintext round-trips through one Encryption Instance

For every Plaintext with a Serializable Representation and every Encryption Instance whose Key Ring holds the Data Key its Primary Data Key's Key Identifier names, decrypting the Ciphertext Envelope that Encryption Instance produced returns a Plaintext deep-equal to the Plaintext supplied.

**Validates: Requirements 1.1**

Property 2: Every single-byte change to the Authenticated Parts is refused

For every Ciphertext Envelope and for every byte position of its Authenticated Parts, an envelope differing from it at exactly that position and at no other reports a Decryption Failure and returns no Plaintext.

**Validates: Requirements 1.3, 11.8**

Property 3: A shortened envelope is refused

For every Ciphertext Envelope and every proper prefix of its Ciphertext, the envelope carrying that prefix in place of its Ciphertext reports a Decryption Failure and returns no Plaintext.

**Validates: Requirements 1.4**

Property 4: No outcome derived from the Plaintext precedes authentication

For every Ciphertext Envelope whose Authenticator does not accept its Authenticated Parts, the deserialization is not invoked, and for every Ciphertext Envelope whose Authenticator does accept them, the deserialization is invoked exactly once and after the construction's open operation has returned.

**Validates: Requirements 1.5**

Property 5: A Plaintext with no Serializable Representation is refused before any side effect

For every value holding, at any depth, a function, a symbol, a `bigint`, a host object or a cycle, an encryption reports a rejection naming the operation, draws no Nonce, and advances no Encryption Counter.

**Validates: Requirements 1.6**

Property 6: Every value that is not a published Encoded Form is one Decryption Failure

For every string that is not a Ciphertext Envelope in a published Encoded Form — any segment count other than four, any non-canonical base64url segment, any empty Key Identifier segment, any Algorithm Identifier outside the published set — a decryption reports a Decryption Failure whose diagnostic equals the diagnostic reported for an envelope the recorded Data Key does not authenticate.

**Validates: Requirements 1.7**

Property 7: A Deserialization Failure is reported only after the Authenticator accepted

For every Ciphertext Envelope, a Deserialization Failure is reported if and only if the Authenticator accepted that envelope's Authenticated Parts and the recovered Plaintext is not a form the requested deserialization accepts; and for every envelope the Authenticator did not accept, a Decryption Failure is reported instead.

**Validates: Requirements 1.8, 8.4**

Property 8: Every Nonce is drawn from the Random Source at the declared length

For every encryption an Encryption Instance performs, the Nonce recorded in the returned Ciphertext Envelope is the next value the injected Random Source yielded, and its length in bytes equals the Nonce Length the selected construction declares.

**Validates: Requirements 2.1, 2.2**

Property 9: Two encryptions of one Plaintext differ in both Nonce and Ciphertext

For every Plaintext and every pair of encryptions of that Plaintext under one Primary Data Key with a Random Source that yields no value twice, the two Ciphertext Envelopes record unequal Nonces and unequal Ciphertexts.

**Validates: Requirements 2.3, 2.4**

Property 10: Every Key Ring Entry's Encryption Budget comes from its configuration or from the construction's default

For every Key Ring Entry, the Encryption Budget the Encryption Instance enforces equals the Encryption Budget that Key Ring Entry records where it records one, and equals the default the selected construction declares for its Algorithm Identifier where it records none.

**Validates: Requirements 2.5, 2.6**

Property 11: An Encryption Instance at its Encryption Budget produces no further envelope

For every Encryption Instance and every Encryption Budget of N, the first N encryptions return a Ciphertext Envelope and every subsequent encryption reports a rejection naming the Primary Data Key's Key Identifier and N, producing no Ciphertext Envelope.

**Validates: Requirements 2.7**

Property 12: An Encryption Instance at its Encryption Budget still decrypts

For every Encryption Instance that has reached its Primary Data Key's Encryption Budget and every Ciphertext Envelope that Encryption Instance's Key Ring can recover, a decryption returns the recorded Plaintext.

**Validates: Requirements 2.8**

Property 13: An Encryption Budget outside the admitted domain is refused at admission

For every Key Ring Entry recording an Encryption Budget that is not an integer greater than zero — zero, a negative, a non-integer, `NaN`, an infinity — the admission reports a Key Ring Rejection naming that Key Ring Entry's Key Identifier and constructs no Encryption Instance.

**Validates: Requirements 2.9**

Property 14: Every Ciphertext Envelope records all six parts

For every Ciphertext Envelope an Encryption Instance produces, the Encoded Form yields, without any Data Key, the Envelope Version the Encryption Instance writes, the Key Identifier of its Primary Data Key, the Algorithm Identifier of its construction, a Nonce of the declared length, a Ciphertext, and an Authenticator of the declared length.

**Validates: Requirements 3.1**

Property 15: The recorded Algorithm Identifier must equal the construction's

For every Ciphertext Envelope, a decryption compares the recorded Algorithm Identifier against the Algorithm Identifier of the construction the Key Ring Entry's Driver declares, and reports a Decryption Failure whenever the two differ, having invoked no construction.

**Validates: Requirements 3.2, 3.4**

Property 16: The Envelope Header is covered by the Authenticator

For every Ciphertext Envelope and every change to its Envelope Version, Key Identifier or Algorithm Identifier segment that leaves the Envelope Version in the published set, the Key Identifier in the Key Ring and the Algorithm Identifier equal to the construction's, a decryption reports a Decryption Failure and returns no Plaintext.

**Validates: Requirements 3.3**

Property 17: An unpublished Envelope Version is reported by name and before any key is read

For every string whose first segment is not an Envelope Version the Encryption Package publishes, a decryption reports a Decryption Failure whose diagnostic contains that first segment, and reads no Data Key and invokes no construction in doing so.

**Validates: Requirements 3.5**

Property 18: Every published Envelope Version stays readable

For every Envelope Version the Envelope Registry records and every Ciphertext Envelope that version's own serializer produces, the current dispatching parser recovers the recorded Plaintext.

**Validates: Requirements 3.6**

Property 19: The Encoded Form is text, and one value has one spelling

For every Ciphertext Envelope an Encryption Instance produces, the Encoded Form consists only of the characters `A–Z`, `a–z`, `0–9`, `-`, `_` and `.`; and for every Encoded Form, a decryption accepts it only if each of its base64url segments re-encodes to exactly itself.

**Validates: Requirements 3.7**

Property 20: An envelope is readable by any Encryption Instance holding an equal Key Ring Entry

For every Ciphertext Envelope one Encryption Instance produced and every second Encryption Instance whose Key Ring records a Key Ring Entry equal to the producing entry for that envelope's Key Identifier, the second Encryption Instance returns the recorded Plaintext.

**Validates: Requirements 3.8**

Property 21: The Envelope Registry is a function of the Envelope Version

For every Envelope Version the Encryption Package publishes, the Envelope Registry records exactly one Envelope Codec; and for every Ciphertext Envelope, the codec that parses it is the codec its recorded Envelope Version names and no other.

**Validates: Requirements 3.9**

Property 22: Associated Data supplied at both ends round-trips

For every Plaintext and every Associated Data, decrypting with Associated Data equal to the Associated Data supplied at encryption returns the recorded Plaintext.

**Validates: Requirements 4.1**

Property 23: Any disagreement about Associated Data is refused

For every Plaintext and every pair of Associated Data values that are not equal — including the pair "some value" and absent, the pair absent and "some value", and the pair absent and the zero-length value — decrypting with the second where the first was supplied at encryption reports a Decryption Failure and returns no Plaintext.

**Validates: Requirements 4.2, 4.3, 4.4**

Property 24: Associated Data is not recoverable from the envelope

For every Plaintext and every Associated Data, no substring of the Ciphertext Envelope equals the Associated Data's encoding under the Encoded Form's alphabet, and the Encoded Form's length is a function of the Plaintext's length and the Key Identifier's length alone.

**Validates: Requirements 4.5**

Property 25: An encryption uses the Primary Data Key

For every Encryption Instance and every encryption it performs, the Key Identifier recorded in the returned Ciphertext Envelope equals its Key Ring's Primary Data Key's Key Identifier.

**Validates: Requirements 5.1**

Property 26: A decryption uses exactly the Data Key the envelope names

For every Ciphertext Envelope and every Encryption Instance whose Key Ring records more than one Key Ring Entry, the decryption supplies the Data Key of the one Key Ring Entry whose Key Identifier equals the recorded Key Identifier, and supplies no other Data Key to the construction, for any outcome.

**Validates: Requirements 5.2**

Property 27: A rotation leaves every earlier envelope readable

For every Key Ring, every Ciphertext Envelope produced under it, and every Key Ring extending it with a further Key Ring Entry recorded as the Primary Data Key while retaining the preceding Key Ring Entry, an Encryption Instance over the extended Key Ring returns that envelope's recorded Plaintext.

**Validates: Requirements 5.3**

Property 28: A rotation redirects every later envelope

For every Key Ring extended with a further Key Ring Entry recorded as the Primary Data Key, every Ciphertext Envelope an Encryption Instance over the extended Key Ring produces records that further Key Ring Entry's Key Identifier.

**Validates: Requirements 5.4**

Property 29: An unrecorded Key Identifier is the one Decryption Failure that names a cause

For every Ciphertext Envelope whose recorded Key Identifier equals no Key Ring Entry's Key Identifier — including every envelope whose Key Ring Entry was removed from the Key Ring — the Decryption Failure's diagnostic contains the recorded Key Identifier and every Key Identifier the Key Ring records, and contains no other value; and for every Ciphertext Envelope whose recorded Key Identifier the Key Ring does record, the Decryption Failure's diagnostic contains no Key Identifier.

**Validates: Requirements 5.5, 5.6, 8.6**

Property 30: A re-encryption lands on the Primary Data Key

For every Ciphertext Envelope recorded under a Retired Data Key, encrypting the Plaintext recovered from it returns a Ciphertext Envelope recording the Primary Data Key's Key Identifier.

**Validates: Requirements 5.7**

Property 31: The Key Identifier is readable without any Data Key

For every Ciphertext Envelope, the Key Identifier the Encryption Surface reports for it equals the Key Identifier recorded in it, and is reported without reading any Data Key, without invoking any construction, and by an operation that returns synchronously.

**Validates: Requirements 5.8**

Property 32: Every admitted Data Key is exactly the declared Key Length

For every Key Ring Entry the admission admits, the byte sequence decoded from that Key Ring Entry's secret and imported as its Data Key has a length equal to the Key Length the selected construction declares, and the imported key is non-extractable.

**Validates: Requirements 6.2**

Property 33: A Data Key of the wrong length is refused and never repaired

For every Key Ring Entry whose recorded Data Key decodes to a length other than the declared Key Length, the admission reports a Key Ring Rejection naming that Key Ring Entry's Key Identifier, the decoded length and the declared Key Length; constructs no Encryption Instance; and for no such Key Ring Entry is any key imported or any byte sequence of the declared Key Length derived, padded or truncated from it.

**Validates: Requirements 6.3**

Property 34: A Data Key outside the Key Encoding is refused

For every string outside the declared Key Encoding — one containing a character outside the alphabet, one whose padding is malformed, and one that decodes but does not re-encode to itself — the admission reports a Key Ring Rejection naming that Key Ring Entry's Key Identifier and constructs no Encryption Instance.

**Validates: Requirements 6.4**

Property 35: A Key Ring records exactly one Primary Data Key

For every Key Ring recording no Key Ring Entry as the Primary Data Key, including the empty Key Ring, the admission reports a Key Ring Rejection naming the Encryption Instance's Key; and for every Key Ring recording more than one, the admission reports a Key Ring Rejection naming each such Key Ring Entry's Key Identifier.

**Validates: Requirements 6.5, 6.6**

Property 36: Key Identifiers within one Key Ring are unique

For every Key Ring in which two Key Ring Entries record one Key Identifier, the admission reports a Key Ring Rejection naming that Key Identifier and constructs no Encryption Instance.

**Validates: Requirements 6.7**

Property 37: A blank Key Identifier is refused by position

For every Key Ring Entry whose Key Identifier is empty or consists only of whitespace, the admission reports a Key Ring Rejection whose diagnostic contains that Key Ring Entry's position in the Key Ring, and does so before any check that would name a Key Identifier.

**Validates: Requirements 6.8**

Property 38: A Key Ring Rejection becomes a Host failure and no instance

For every Key Ring the admission rejects, the Host reports a failure whose diagnostic contains the Encryption Instance's Key, and no Encryption Instance is obtainable for that Key from that Host.

**Validates: Requirements 6.9, 6.10**

Property 39: A Key Ring Rejection precedes the first operation

For every Key Ring the admission rejects, the rejection is reported at Host construction, and no encryption and no decryption is ever performed against that Key.

**Validates: Requirements 6.11**

Property 40: Every diagnostic is drawn from the safe field list

For every diagnostic the Encryption Package produces, whether read as a message or produced by converting a failure to a string, the diagnostic's content is drawn only from operation names, Key Identifiers the Key Ring records, the Envelope Version, the Algorithm Identifier and the declared lengths; and for every Data Key, no diagnostic contains that Data Key's encoding, any substring of it of length four or more, or its length.

**Validates: Requirements 7.3, 7.7**

Property 41: Every non-recovery with a recorded Key Identifier is a Decryption Failure

For every Ciphertext Envelope whose recorded Key Identifier the Key Ring records and from which no Plaintext is recovered, the reported outcome is a Decryption Failure, and no other outcome and no returned value is possible.

**Validates: Requirements 8.1**

Property 42: Wrong Data Key, modification and truncation are one observable outcome

For every Plaintext, the Decryption Failures reported for an envelope produced under a different Data Key of the declared Key Length, for an envelope differing at any byte position of its Authenticated Parts, and for an envelope any suffix of which has been removed, are instances of one error class carrying one code and one message string, byte-identical across all three.

**Validates: Requirements 8.2, 8.3**

Property 43: Every error the construction raises collapses to the one outcome

For every error a construction's open operation raises, whatever its type and whatever its message, the Encryption Surface reports the same Decryption Failure with the same message as for a wrong Data Key, and no part of the raised error's message appears in that diagnostic.

**Validates: Requirements 8.5**

Property 44: The root entry point binds nothing

For every symbol the Encryption Package's root entry point (`./encryption`) publishes, that symbol is a type, a Token, a pure function or an error class, and none is a Provider Definition, a Keyed Provider Definition or a module.

**Validates: Requirements 9.8**

Property 45: A contributed Key Entry answers for its Key

For every Key Entry a second module contributes for the Encryption Package's Keyed Token, a resolution naming that Key returns an instance produced by that Key Entry's Driver with that Key Entry's Driver Configuration.

**Validates: Requirements 9.9**

Property 46: Every shipped Driver declares its parameters, and its envelopes agree with them

For every Driver the Encryption Package ships, that Driver declares a Key Length, a Nonce Length and an Algorithm Identifier; and for every Ciphertext Envelope that Driver produces, the recorded Nonce's length equals the declared Nonce Length, the recorded Algorithm Identifier equals the declared Algorithm Identifier, and the admitted Data Key's length equals the declared Key Length.

**Validates: Requirements 9.10**

Property 47: A Key nothing records is reported with the Key List

For every Key a Key Entry names that neither the Encryption Package's Key Table nor any Key Contribution records, the Host reports a failure whose diagnostic contains that Key and every Key the Key Table records.

**Validates: Requirements 9.11**

Property 48: A recorded Random Source determines the Nonce exactly

For every byte sequence a test's Random Source is configured to return and every encryption performed against that Random Source, the Nonce recorded in the returned Ciphertext Envelope equals that byte sequence.

**Validates: Requirements 11.2**

Property 49: A hashed Plaintext verifies

For every Plaintext of one to the selected Hasher's Maximum Plaintext Length bytes, and for every Hasher the Hashing Package ships at every set of Cost Parameters its Cost Parameter Bounds admit, the Verification Result returned for that Plaintext against the Digest the Hashing Surface produced from it reports a match.

**Validates: Requirements 12.1, 13.1**

Property 50: Two hashings of one Plaintext produce two Digests

For every Plaintext and every Hasher Instance, two successive hashing operations on that Plaintext through that Hasher Instance return two Digests that are not equal as strings, and each of the two Digests reports a match for that Plaintext.

**Validates: Requirements 12.2**

Property 51: A Digest records what produced it

For every Digest the Hashing Surface produces, the Parsed Digest read back from that Digest reports the algorithm of the Hasher that produced it, a numeric value for every Cost Parameter of that Hasher's Work Vector, and a Salt of non-zero length.

**Validates: Requirements 12.3**

Property 52: Every Salt is at least 16 bytes

For every Digest the Hashing Surface produces through any Hasher the Hashing Package ships, the Salt the Parsed Digest reports is at least 16 bytes long.

**Validates: Requirements 12.4**

Property 53: The whole Plaintext drives the derivation

For every pair of Plaintexts that differ at any byte position within the selected Hasher's Maximum Plaintext Length, the Verification Result returned for the second Plaintext against a Digest produced from the first reports a mismatch.

**Validates: Requirements 12.5**

Property 54: An over-length Plaintext is refused before any derivation

For every Hasher the Hashing Package ships and every Plaintext whose UTF-8 byte length exceeds that Hasher's Maximum Plaintext Length, the hashing operation raises `InvalidPlaintextError` naming that Maximum Plaintext Length and that Hasher, produces no Digest, and invokes the algorithm implementation zero times.

**Validates: Requirements 12.6**

Property 55: A zero-byte Plaintext is refused at hashing

For every Hasher the Hashing Package ships, a hashing operation submitting a Plaintext of zero bytes raises `InvalidPlaintextError` naming the hashing operation and produces no Digest.

**Validates: Requirements 12.7**

Property 56: No operation leaves a Plaintext or a Digest reachable from the Hasher

For every Hasher Instance and every sequence of hashing and verification operations performed on it, no own enumerable property of that Hasher Instance, at any depth, is equal to any submitted Plaintext or to any produced Digest after those operations return; and every intermediate derived byte buffer the operation allocated reads as all zero bytes once the operation returns.

**Validates: Requirements 12.8**

Property 57: A Plaintext that did not produce a Digest reports a mismatch

For every pair of distinct Plaintexts within the selected Hasher's Maximum Plaintext Length, the Verification Result returned for the first against a Digest produced from the second reports a mismatch and raises nothing.

**Validates: Requirements 13.2**

Property 58: The derived-value comparison is length-fixed and position-independent

For every Verification Result the Hashing Surface returns, the comparison of the derived value against the Digest's recorded derived value was performed by exactly one call to `constantTimeEqual`, whose two operands had equal length, whose length was determined by the Recorded Cost Parameters of that Digest and by no property of the submitted Plaintext, and which contains no branch, no early return and no allocation whose execution depends on the position of the first differing byte.

**Validates: Requirements 13.3**

Property 59: A malformed Digest is a rejection, never a mismatch

For every value whose algorithm tag, Cost Parameter block, Salt or derived value the Hashing Surface cannot read, every verification operation supplying that value raises `MalformedDigestError` carrying the malformed-Digest code, and returns no Verification Result.

**Validates: Requirements 13.4**

Property 60: An implementation failure is a rejection, never a mismatch

For every Hasher the Hashing Package ships and every failure the algorithm implementation raises during a derivation, the verification operation raises `ImplementationFailureError` carrying the implementation-failure code, and returns no Verification Result.

**Validates: Requirements 13.5**

Property 61: The Digest's own parameters drive the verification derivation

For every Digest and every set of Configured Cost Parameters that differ from that Digest's Recorded Cost Parameters, the parameters the algorithm implementation receives during the verification derivation equal the Recorded Cost Parameters and the salt it receives equals the Digest's recorded Salt.

**Validates: Requirements 13.6**

Property 62: A zero-byte Plaintext at verification is a mismatch

For every Digest any Hasher the Hashing Package ships produced, a verification operation submitting a Plaintext of zero bytes against that Digest returns a Verification Result reporting a mismatch, raises nothing, and invokes the algorithm implementation zero times.

**Validates: Requirements 13.7**

Property 63: A Verification Result carries two booleans and nothing else

For every Verification Result the Hashing Surface returns, the set of that value's own enumerable property names is exactly the two names `matched` and `outdated`, and neither value is a Digest Description, a Salt, a derived value or a Plaintext.

**Validates: Requirements 13.8**

Property 64: Outdatedness is componentwise strict, so it never rehashes downward

For every Digest and every set of Cost Parameters of that Digest's algorithm, the Hashing Surface reports that Digest as an Outdated Digest if and only if at least one component of that Digest's recorded Work Vector is `null` or is strictly less than the corresponding component of the supplied Work Vector; and therefore for every Digest whose every recorded component equals the supplied component the report is not outdated, and for every Digest whose every recorded component is strictly greater the report is not outdated.

**Validates: Requirements 14.1, 14.2, 14.3**

Property 65: A Digest from another algorithm is outdated

For every Digest whose recorded algorithm is not the selected Hasher's algorithm, and for every set of Recorded Cost Parameters that Digest carries, the Hashing Surface reports that Digest as an Outdated Digest.

**Validates: Requirements 14.4**

Property 66: An absent Cost Parameter field is outdated, never up to date

For every Digest that parses completely except that the field of at least one Cost Parameter of its algorithm's Work Vector is absent, the Hashing Surface reports that Digest as an Outdated Digest, and the Digest Description reports `null` for that Cost Parameter rather than any Configured Cost Parameter value.

**Validates: Requirements 14.5**

Property 67: The standalone query and the verification agree

For every Digest and every Hasher Instance, the boolean the standalone outdatedness query returns for that Digest equals the `outdated` field of the Verification Result that Hasher Instance returns for that Digest, for every submitted Plaintext and for both outcomes of the match.

**Validates: Requirements 14.6**

Property 68: Supplied Cost Parameters replace the configured ones

For every Digest and every set of Cost Parameters of that Digest's algorithm, the standalone outdatedness query supplied with that set returns the value the componentwise rule yields against that set, for every Configured Cost Parameters the Hasher Instance holds.

**Validates: Requirements 14.7**

Property 69: Reporting an Outdated Digest produces no replacement

For every Digest the Hashing Surface reports as an Outdated Digest, whether through a verification or through the standalone query, that operation invokes the algorithm implementation's derivation at most once and returns no second Digest.

**Validates: Requirements 14.8**

Property 70: Every Cost Parameter the derivation uses came from the Driver Configuration

For every Key Entry and every Cost Parameter of the Hasher that Key Entry names, the value the algorithm implementation receives for that Cost Parameter during a hashing operation equals the value that Key Entry records, or that Cost Parameter's recorded default where the Key Entry records none.

**Validates: Requirements 15.1**

Property 71: An absent Cost Parameter takes the recorded default

For every Hasher the Hashing Package ships and every subset of that Hasher's Cost Parameters, a Key Entry recording only that subset yields Resolved Cost Parameters whose every other component equals the default the Cost Parameter Bounds table records for it.

**Validates: Requirements 15.2**

Property 72: An out-of-bounds Cost Parameter is refused, naming three things

For every Hasher the Hashing Package ships, every Cost Parameter of that Hasher, and every integer strictly below that Cost Parameter's least admitted value or strictly above its greatest, a Key Entry recording that value is refused with `InvalidDriverConfigError` whose message names that Cost Parameter, the supplied value and both Bounds, and no Hasher Instance is constructed.

**Validates: Requirements 15.4**

Property 73: A non-integer Cost Parameter is refused

For every Cost Parameter of every Hasher the Hashing Package ships and every value that is a non-integer number, a numeric string, `null`, a boolean, `NaN` or either infinity, a Key Entry recording that value is refused with `InvalidDriverConfigError` naming that Cost Parameter and the supplied value, and no Hasher Instance is constructed.

**Validates: Requirements 15.5**

Property 74: Every configuration rejection precedes the startup lifecycle hook

For every set of Key Entries containing at least one Key Entry that the bounds rule, the integer rule or the power-of-two rule refuses, Host construction reports every one of those refusals and invokes no startup lifecycle hook.

**Validates: Requirements 15.6**

Property 75: A produced Digest records the Key Entry's Cost Parameters

For every Key Entry and every Plaintext, the Recorded Cost Parameters of the Digest the Hashing Surface produces equal the Resolved Cost Parameters of that Key Entry, so the standalone outdatedness query reports a freshly produced Digest as not outdated.

**Validates: Requirements 15.7**

Property 76: No published operation admits a Cost Parameter

For every operation the Hashing Package's published type declarations expose, no parameter of that operation has a type that admits a Cost Parameter of any Hasher the Hashing Package ships.

**Validates: Requirements 15.8**

Property 77: A scrypt cost that is not a power of two is refused

For every integer inside the Scrypt Hasher's cost Bounds that is not a power of two, a Key Entry recording that value is refused with `InvalidDriverConfigError` naming the supplied cost parameter, and no Scrypt Hasher Instance is constructed.

**Validates: Requirements 15.9**

Property 78: A configured Pepper changes every derivation

For every Plaintext and every Pepper Identifier, the bytes the algorithm implementation receives as its input during a hashing operation through a Hasher Instance configured with that Pepper Identifier equal the HMAC-SHA-256 of that Plaintext's UTF-8 bytes under the Pepper the Secret Source holds for that identifier, and are not equal to the Plaintext's own bytes.

**Validates: Requirements 16.1**

Property 79: No Digest carries Pepper material

For every Plaintext and every Pepper Identifier, no contiguous byte sequence of the Digest produced through a Hasher Instance configured with that Pepper Identifier equals any four or more consecutive bytes of the value the Secret Source holds for that identifier.

**Validates: Requirements 16.2**

Property 80: Every Pepper reaches a derivation only through the injected port

For every hashing and every verification operation the Hashing Surface performs with a Pepper configured, every byte of Pepper-derived material the operation uses came from a value the Secret Source bound to `CRYPTO_SECRET_SOURCE` returned for the Pepper Identifier in use, and no module of the Hashing Package reads an environment variable, a file or a process argument.

**Validates: Requirements 16.3**

Property 81: A Pepper value in a Key Entry is refused, and the diagnostic omits it

For every Key Entry recording any field whose name matches the Pepper naming rule other than `pepperIdentifier`, and for every `pepperIdentifier` value that is not a string, the Hashing Package refuses that Driver Configuration with `InvalidDriverConfigError` whose message names the Key and contains no substring of the recorded value of length four or greater.

**Validates: Requirements 16.4**

Property 82: A declared Pepper Identifier with no available Pepper fails construction

For every set of Key Entries in which at least one declares a Pepper Identifier for which the Secret Source holds no value, Host construction reports a failure naming each such Pepper Identifier and invokes no startup lifecycle hook.

**Validates: Requirements 16.5**

Property 83: A Pepper's identifier is recorded, and only where a Pepper contributed

For every Plaintext, the Digest produced through a Hasher Instance configured with a Pepper Identifier carries a Pepper Envelope whose identifier field equals that Pepper Identifier; and the Digest produced through a Hasher Instance configured with no Pepper Identifier carries no Pepper Envelope and is the algorithm's own encoding.

**Validates: Requirements 16.6**

Property 84: Verification requests the Pepper the Digest names

For every Digest carrying a Pepper Envelope, every verification operation against that Digest obtains the Pepper for exactly the Pepper Identifier that envelope records from the Secret Source (or from the cache filled from it), for every Pepper Identifier the Hasher Instance is configured with, and combines that Pepper with the submitted Plaintext before any derivation.

**Validates: Requirements 16.7**

Property 85: An unavailable Pepper at verification is a rejection, never a mismatch

For every Digest carrying a Pepper Envelope naming an identifier for which the Secret Source holds no value, every verification operation against that Digest raises `AbsentPepperError` naming that Pepper Identifier, returns no Verification Result, and invokes the algorithm implementation zero times.

**Validates: Requirements 16.8**

Property 86: A Digest produced by another Pepper is outdated

For every Digest whose Pepper Envelope records an identifier other than the one the selected Key Entry declares, and for every Digest carrying no Pepper Envelope while the selected Key Entry declares a Pepper Identifier, the Hashing Surface reports that Digest as an Outdated Digest.

**Validates: Requirements 16.9**

Property 87: With no Pepper configured, the Plaintext alone drives the derivation

For every Plaintext, the bytes the algorithm implementation receives during a hashing operation through a Hasher Instance configured with no Pepper Identifier equal that Plaintext's UTF-8 bytes, and the Secret Source is asked for no Pepper.

**Validates: Requirements 16.10**

Property 88: No diagnostic carries credential material

For every error the Hashing Package raises, across every hashing, verification, inspection, outdatedness and configuration operation over every input the other properties generate, neither the error's message nor any own enumerable property of the error contains any four-or-more-byte substring of the submitted Plaintext, the supplied Digest, the recorded Salt, any derived value, or any value the Secret Source holds.

**Validates: Requirements 17.1**

Property 89: Seven failures carry seven codes

For every error the Hashing Package raises for one of the seven failures criterion 17.2 names, that error carries a `code` from a set of seven distinct `STACKRA_HASHING_*` values, none equal to the Shared Core's `STACKRA_CRYPTO_SECRET_SOURCE_FAILED`, one for each of an unavailable Hasher, an unknown Key, a malformed Digest, a rejected Driver Configuration, a rejected Plaintext, an absent Pepper value and an implementation failure; and for each of those seven failures, every input the other properties generate that provokes it yields the same code.

**Validates: Requirements 17.2**

Property 90: An implementation failure names the Hasher

For every Hasher the Hashing Package ships and every failure its algorithm implementation raises, the `ImplementationFailureError` the Hashing Package reports names that Hasher and carries the implementation-failure code, and its message does not contain the raised value's own message text.

**Validates: Requirements 17.3**

Property 91: Nothing is written to a process output stream

For every operation the Hashing Surface performs over every input the other properties generate, the process's standard output and standard error streams receive zero bytes from any module of the Hashing Package.

**Validates: Requirements 17.4**

Property 92: No published operation returns a Pepper value

For every operation the Hashing Package's published type declarations expose, no return type of that operation is a byte sequence or a string whose value the Hashing Package sources from a Pepper.

**Validates: Requirements 17.5**

Property 93: No published operation compares without deriving

For every operation the Hashing Package's published type declarations expose that takes both a Plaintext-typed and a Digest-typed parameter, that operation invokes the algorithm implementation's derivation at least once before returning, for every pair of arguments.

**Validates: Requirements 17.6**

Property 94: Every published example verifies through the verification operation

For every fenced code example in the Hashing Package's `README.md` and in every TSDoc block of every module of the Hashing Package, an example that checks a credential calls the verification operation of the Hashing Port Type and calls no comparison function directly.

**Validates: Requirements 17.7**

Property 95: No file of the member records credential material

For every file under the Hashing Package's directory that is not a build artefact, that file contains no string literal matching the grammar of any algorithm encoding this design defines, no literal named as a password, plaintext, secret, salt or pepper, and no base64 literal of 16 or more bytes.

**Validates: Requirements 17.8**

Property 96: The root entry point registers nothing

For every symbol the Hashing Package's root entry point (`./hashing`) exports, that symbol is a type, the Keyed Token or an error class, and is not a Provider Definition, a Keyed Provider Definition, a module or an instance of the Hashing Port Type.

**Validates: Requirements 18.8**

Property 97: A contributed Key Entry is the Hasher that Key selects

For every Key Entry a second module contributes for the Hashing Package's Keyed Token under a Key the Hashing Package's own Key Table does not record, a request for that Key resolves to the Hasher that contributed Key Entry names, and every Key the Hashing Package's own Key Table records continues to resolve to the Hasher it names.

**Validates: Requirements 18.9**

Property 98: Nothing in the member touches `@nestjs`

For every module of the Hashing Package, no import specifier of that module begins with `@nestjs/`; and no dependency, peer dependency, optional dependency or development dependency the Hashing Package's manifest declares has a name beginning with `@nestjs/`.

**Validates: Requirements 18.10, 21.5**

Property 99: No exported class is a Hasher base class

For every class the Hashing Package exports from any of its entry points, that class is either a subclass of `CryptoError` or one of the three shipped Hashers, and no Hasher the Hashing Package ships extends any class; and every Hasher the Hashing Package ships reaches the constant-time comparison by calling the Shared Core's `constantTimeEqual` on its own verification path.

**Validates: Requirements 18.11**

Property 100: An absent implementation fails construction, not the first credential

For every Key Entry naming a Hasher whose algorithm implementation cannot be resolved, Host construction reports a failure naming that Hasher, that Key and the absent implementation, invokes no startup lifecycle hook, and performs zero hashing and zero verification operations.

**Validates: Requirements 19.3**

Property 101: A Digest is verified by the Hasher that reads its algorithm

For every Digest whose recorded algorithm a Key Entry of the Key Table names, and for every selected Key, the verification operation invokes the derivation of the Hasher that Key Entry names and of no other Hasher, and returns a Verification Result reporting a match exactly when the submitted Plaintext produced that Digest.

**Validates: Requirements 19.5**

Property 102: An algorithm no Key Entry names is a rejection naming the Key List

For every Digest whose recorded algorithm no Key Entry of the Key Table names, every verification operation against that Digest raises `UnknownAlgorithmError` naming that algorithm and every Key of the Key List in ascending order, and invokes zero derivations.

**Validates: Requirements 19.6**

Property 103: The Argon2 Hasher writes argon2id

For every Plaintext and every set of Cost Parameters the Argon2 Hasher's Cost Parameter Bounds admit, the Digest Description of the Digest the Argon2 Hasher produces reports the algorithm `argon2id`.

**Validates: Requirements 19.8**

Property 104: A description is a function of the Digest alone

For every Digest and every Hasher Instance, the Digest Description that Hasher Instance returns names the algorithm the Digest records and one entry for each Cost Parameter field the Digest records, and is equal to the Digest Description every other Hasher Instance of the Hashing Package returns for that same Digest regardless of Configured Cost Parameters, Pepper Identifier or selected Key.

**Validates: Requirements 20.1, 20.2, 20.3**

Property 105: Distinct algorithms and distinct variants get distinct names

For every pair of Digests produced by two different Hashers the Hashing Package ships, and for every pair of Digests recording two different variants of one algorithm family, the two Digest Descriptions report algorithm names that are not equal.

**Validates: Requirements 20.4, 20.5**

Property 106: An unrecognised value is described, not rejected

For every string that records no algorithm the Hashing Package recognises, the inspection operation returns a Digest Description reporting the algorithm as unrecognised and raises nothing.

**Validates: Requirements 20.6**

Property 107: A description carries no credential material

For every Digest, the Digest Description returned for it has own enumerable property names drawn only from the algorithm name and the Cost Parameter names of that algorithm, and no property value contains any four-or-more-byte substring of that Digest's Salt, its derived value or any Pepper value.

**Validates: Requirements 20.7**

Property 108: Every test runs at the least admitted cost

For every test of the Hashing Package that constructs a Hasher Instance, every Cost Parameter that test supplies equals the least value that Cost Parameter's Cost Parameter Bounds admit.

**Validates: Requirements 22.2**

Property 109: Every test Plaintext is produced within the run

For every test of the Hashing Package that submits a Plaintext, that Plaintext's bytes derive from a value the test run generated, and no test file contains a Plaintext literal.

**Validates: Requirements 22.4**

Property 110: An absent implementation skips its Hasher and no more

For every subset of the Hashers the Hashing Package ships whose algorithm implementations cannot be resolved, a run of the Hashing Package's test task reports every test of each Hasher in that subset as skipped and every remaining test as passing.

**Validates: Requirements 22.5**

Property 111: Every Data Key and every Pepper arrives through the one Secret Source

For every Data Key the encryption admission imports and every Pepper the hashing chain combines, over every Key Ring and every Hasher Key Entry the generators produce, the value was obtained by a call to `get` on the instance bound to `CRYPTO_SECRET_SOURCE` (Token Identity `"CryptoSecretSource"`) made from `core/secret/resolve-secret.ts`, and for every module of the Crypto Package other than that one, the module contains no call to a `SecretSource` operation and declares no second Token whose type is `SecretSource`.

**Validates: Requirements 23.1**

Property 112: Every comparison of secret-derived bytes is the Shared Core's

For every comparison the Crypto Package performs between two secret-derived byte sequences — a derived value against a recorded derived value, or an authenticator against an authenticator — the comparison is a call to the Shared Core's `constantTimeEqual`; and for every module of the Crypto Package outside `core/bytes/constant-time-equal.ts`, no expression compares two byte sequences by `===`, by an indexed loop with an early exit, by `Buffer.compare`, by `.equals(` or by `timingSafeEqual`.

**Validates: Requirements 23.2**

Property 113: Every Salt and every Nonce is drawn from the one Random Source

For every Digest any shipped Hasher produces and every Ciphertext Envelope the AES-GCM Driver produces, with a recorded Random Source injected under `CRYPTO_RANDOM_SOURCE`, the Salt the Parsed Digest reports and the Nonce the Envelope Header's body records each equal the next value that Random Source yielded; and for every module of the Crypto Package other than `core/random/system-random-source.ts`, the module calls neither `getRandomValues`, `randomBytes`, `randomFillSync` nor any random generator of a third-party package.

**Validates: Requirements 23.3**

Property 114: Importing one capability loads nothing that belongs only to the other

For every Entry Source File of the encryption capability (`src/encryption.ts`, `src/encryption-keyed.ts`), the set of modules its static import closure reaches in `src/`, and the set of `dist/` files the runtime loads when that entry is imported in a fresh module registry, contain zero modules under `src/hashing/**` and zero `dist/` files built from them; and for every Entry Source File of the hashing capability (`src/hashing.ts`, `src/hashing-argon2.ts`, `src/hashing-scrypt.ts`, `src/hashing-bcrypt.ts`, `src/hashing-keyed.ts`), the same two sets contain zero modules under `src/encryption/**` and zero `dist/` files built from them.

**Validates: Requirements 23.4, 23.5**

Property 115: An absent optional peer leaves `./encryption` unchanged

For every state of the optional peer `bcryptjs` — installed, or not resolvable — importing `./encryption` and `./encryption/keyed` succeeds, the set of `dist/` files loaded is the same in both states, and every Encryption Instance built through them returns, for every Plaintext and every Key Ring the Property 1 generator produces, the same outcomes in both states.

**Validates: Requirements 23.6**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                      |
| ----------- | --------- | -------------- | --------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                      |
| 1           | 1.2       | Example        | Testing Strategy, case `zero-length-plaintext`                  |
| 1           | 1.3       | Universal      | Property 2                                                      |
| 1           | 1.4       | Universal      | Property 3                                                      |
| 1           | 1.5       | Universal      | Property 4                                                      |
| 1           | 1.6       | Universal      | Property 5                                                      |
| 1           | 1.7       | Universal      | Property 6                                                      |
| 1           | 1.8       | Universal      | Property 7                                                      |
| 2           | 2.1       | Universal      | Property 8                                                      |
| 2           | 2.2       | Universal      | Property 8                                                      |
| 2           | 2.3       | Universal      | Property 9                                                      |
| 2           | 2.4       | Universal      | Property 9                                                      |
| 2           | 2.5       | Universal      | Property 10                                                     |
| 2           | 2.6       | Universal      | Property 10                                                     |
| 2           | 2.7       | Universal      | Property 11                                                     |
| 2           | 2.8       | Universal      | Property 12                                                     |
| 2           | 2.9       | Universal      | Property 13                                                     |
| 2           | 2.10      | Example        | Testing Strategy, case `random-source-is-injected`              |
| 3           | 3.1       | Universal      | Property 14                                                     |
| 3           | 3.2       | Universal      | Property 15                                                     |
| 3           | 3.3       | Universal      | Property 16                                                     |
| 3           | 3.4       | Universal      | Property 15                                                     |
| 3           | 3.5       | Universal      | Property 17                                                     |
| 3           | 3.6       | Universal      | Property 18                                                     |
| 3           | 3.7       | Universal      | Property 19                                                     |
| 3           | 3.8       | Universal      | Property 20                                                     |
| 3           | 3.9       | Universal      | Property 21                                                     |
| 4           | 4.1       | Universal      | Property 22                                                     |
| 4           | 4.2       | Universal      | Property 23                                                     |
| 4           | 4.3       | Universal      | Property 23                                                     |
| 4           | 4.4       | Universal      | Property 23                                                     |
| 4           | 4.5       | Universal      | Property 24                                                     |
| 5           | 5.1       | Universal      | Property 25                                                     |
| 5           | 5.2       | Universal      | Property 26                                                     |
| 5           | 5.3       | Universal      | Property 27                                                     |
| 5           | 5.4       | Universal      | Property 28                                                     |
| 5           | 5.5       | Universal      | Property 29                                                     |
| 5           | 5.6       | Universal      | Property 29                                                     |
| 5           | 5.7       | Universal      | Property 30                                                     |
| 5           | 5.8       | Universal      | Property 31                                                     |
| 6           | 6.1       | Example        | Testing Strategy, case `key-ring-from-driver-config`            |
| 6           | 6.2       | Universal      | Property 32                                                     |
| 6           | 6.3       | Universal      | Property 33                                                     |
| 6           | 6.4       | Universal      | Property 34                                                     |
| 6           | 6.5       | Universal      | Property 35                                                     |
| 6           | 6.6       | Universal      | Property 35                                                     |
| 6           | 6.7       | Universal      | Property 36                                                     |
| 6           | 6.8       | Universal      | Property 37                                                     |
| 6           | 6.9       | Universal      | Property 38                                                     |
| 6           | 6.10      | Universal      | Property 38                                                     |
| 6           | 6.11      | Universal      | Property 39                                                     |
| 7           | 7.1       | Example        | Testing Strategy, case `port-returns-only-published-types`      |
| 7           | 7.2       | Example        | Testing Strategy, case `no-published-key-material`              |
| 7           | 7.3       | Universal      | Property 40                                                     |
| 7           | 7.4       | Example        | Testing Strategy, case `no-ambient-read`                        |
| 7           | 7.5       | Example        | Testing Strategy, case `no-recorded-secret`                     |
| 7           | 7.6       | Example        | Testing Strategy, case `no-key-producing-operation`             |
| 7           | 7.7       | Universal      | Property 40                                                     |
| 7           | 7.8       | Example        | Testing Strategy, case `agents-md-declared-secret`              |
| 8           | 8.1       | Universal      | Property 41                                                     |
| 8           | 8.2       | Universal      | Property 42                                                     |
| 8           | 8.3       | Universal      | Property 42                                                     |
| 8           | 8.4       | Universal      | Property 7                                                      |
| 8           | 8.5       | Universal      | Property 43                                                     |
| 8           | 8.6       | Universal      | Property 29                                                     |
| 9           | 9.1       | Example        | Testing Strategy, case `encryption-one-keyed-definition`        |
| 9           | 9.2       | Example        | Testing Strategy, case `key-table-holds-aes-gcm`                |
| 9           | 9.3       | Example        | Testing Strategy, case `encryption-port-declared-in-member`     |
| 9           | 9.4       | Example        | Testing Strategy, case `port-named-for-capability`              |
| 9           | 9.5       | Example        | Testing Strategy, case `aes-gcm-is-default-key`                 |
| 9           | 9.6       | Example        | Testing Strategy, case `encryption-drivers-directory`           |
| 9           | 9.7       | Example        | Testing Strategy, case `encryption-root-publishes-surface`      |
| 9           | 9.8       | Universal      | Property 44                                                     |
| 9           | 9.9       | Universal      | Property 45                                                     |
| 9           | 9.10      | Universal      | Property 46                                                     |
| 9           | 9.11      | Universal      | Property 47                                                     |
| 10          | 10.1      | Example        | Testing Strategy, case `task-names`                             |
| 10          | 10.2      | Example        | Testing Strategy, case `encryption-catalog-references`          |
| 10          | 10.3      | Example        | Testing Strategy, case `archetype-declared`                     |
| 10          | 10.4      | Example        | Testing Strategy, case `tier-tag`                               |
| 10          | 10.5      | Example        | Testing Strategy, case `root-entry-point`                       |
| 10          | 10.6      | Example        | Testing Strategy, case `no-literal-version`                     |
| 10          | 10.7      | Example        | Testing Strategy, case `no-product-literal`                     |
| 10          | 10.8      | Example        | Testing Strategy, case `no-nestjs-import`                       |
| 10          | 10.9      | Example        | Testing Strategy, case `agents-md-envelope-version`             |
| 11          | 11.1      | Example        | Testing Strategy, case `encryption-verify-green`                |
| 11          | 11.2      | Universal      | Property 48                                                     |
| 11          | 11.3      | Example        | Testing Strategy, case `encryption-no-process-but-the-runner`   |
| 11          | 11.4      | Example        | Testing Strategy, case `no-external-dependency`                 |
| 11          | 11.5      | Example        | Testing Strategy, case `tests-read-no-ambient-value`            |
| 11          | 11.6      | Example        | Testing Strategy, case `authenticator-comparison-is-reviewed`   |
| 11          | 11.7      | Example        | Testing Strategy, case `failure-carries-no-plaintext`           |
| 11          | 11.8      | Universal      | Property 2                                                      |
| 12          | 12.1      | Universal      | Property 49                                                     |
| 12          | 12.2      | Universal      | Property 50                                                     |
| 12          | 12.3      | Universal      | Property 51                                                     |
| 12          | 12.4      | Universal      | Property 52                                                     |
| 12          | 12.5      | Universal      | Property 53                                                     |
| 12          | 12.6      | Universal      | Property 54                                                     |
| 12          | 12.7      | Universal      | Property 55                                                     |
| 12          | 12.8      | Universal      | Property 56                                                     |
| 13          | 13.1      | Universal      | Property 49                                                     |
| 13          | 13.2      | Universal      | Property 57                                                     |
| 13          | 13.3      | Universal      | Property 58                                                     |
| 13          | 13.4      | Universal      | Property 59                                                     |
| 13          | 13.5      | Universal      | Property 60                                                     |
| 13          | 13.6      | Universal      | Property 61                                                     |
| 13          | 13.7      | Universal      | Property 62                                                     |
| 13          | 13.8      | Universal      | Property 63                                                     |
| 14          | 14.1      | Universal      | Property 64                                                     |
| 14          | 14.2      | Universal      | Property 64                                                     |
| 14          | 14.3      | Universal      | Property 64                                                     |
| 14          | 14.4      | Universal      | Property 65                                                     |
| 14          | 14.5      | Universal      | Property 66                                                     |
| 14          | 14.6      | Universal      | Property 67                                                     |
| 14          | 14.7      | Universal      | Property 68                                                     |
| 14          | 14.8      | Universal      | Property 69                                                     |
| 15          | 15.1      | Universal      | Property 70                                                     |
| 15          | 15.2      | Universal      | Property 71                                                     |
| 15          | 15.3      | Example        | Testing Strategy, case `bounds-table-complete`                  |
| 15          | 15.4      | Universal      | Property 72                                                     |
| 15          | 15.5      | Universal      | Property 73                                                     |
| 15          | 15.6      | Universal      | Property 74                                                     |
| 15          | 15.7      | Universal      | Property 75                                                     |
| 15          | 15.8      | Universal      | Property 76                                                     |
| 15          | 15.9      | Universal      | Property 77                                                     |
| 15          | 15.10     | Example        | Testing Strategy, case `readme-records-bounds`                  |
| 16          | 16.1      | Universal      | Property 78                                                     |
| 16          | 16.2      | Universal      | Property 79                                                     |
| 16          | 16.3      | Universal      | Property 80                                                     |
| 16          | 16.4      | Universal      | Property 81                                                     |
| 16          | 16.5      | Universal      | Property 82                                                     |
| 16          | 16.6      | Universal      | Property 83                                                     |
| 16          | 16.7      | Universal      | Property 84                                                     |
| 16          | 16.8      | Universal      | Property 85                                                     |
| 16          | 16.9      | Universal      | Property 86                                                     |
| 16          | 16.10     | Universal      | Property 87                                                     |
| 17          | 17.1      | Universal      | Property 88                                                     |
| 17          | 17.2      | Universal      | Property 89                                                     |
| 17          | 17.3      | Universal      | Property 90                                                     |
| 17          | 17.4      | Universal      | Property 91                                                     |
| 17          | 17.5      | Universal      | Property 92                                                     |
| 17          | 17.6      | Universal      | Property 93                                                     |
| 17          | 17.7      | Universal      | Property 94                                                     |
| 17          | 17.8      | Universal      | Property 95                                                     |
| 18          | 18.1      | Example        | Testing Strategy, case `hashing-one-keyed-definition`           |
| 18          | 18.2      | Example        | Testing Strategy, case `key-table-holds-three-hashers`          |
| 18          | 18.3      | Example        | Testing Strategy, case `hashing-port-declared-in-member`        |
| 18          | 18.4      | Example        | Testing Strategy, case `port-named-hasher`                      |
| 18          | 18.5      | Example        | Testing Strategy, case `hashing-drivers-directory`              |
| 18          | 18.6      | Example        | Testing Strategy, case `argon2-is-default-key`                  |
| 18          | 18.7      | Example        | Testing Strategy, case `hashing-root-publishes-surface`         |
| 18          | 18.8      | Universal      | Property 96                                                     |
| 18          | 18.9      | Universal      | Property 97                                                     |
| 18          | 18.10     | Universal      | Property 98                                                     |
| 18          | 18.11     | Universal      | Property 99                                                     |
| 19          | 19.1      | Example        | Testing Strategy, case `three-hashers-ship`                     |
| 19          | 19.2      | Example        | Testing Strategy, case `scrypt-needs-no-package`                |
| 19          | 19.3      | Universal      | Property 100                                                    |
| 19          | 19.4      | Example        | Testing Strategy, case `bcrypt-maximum-is-72`                   |
| 19          | 19.5      | Universal      | Property 101                                                    |
| 19          | 19.6      | Universal      | Property 102                                                    |
| 19          | 19.7      | Example        | Testing Strategy, case `agents-records-default-reason`          |
| 19          | 19.8      | Universal      | Property 103                                                    |
| 20          | 20.1      | Universal      | Property 104                                                    |
| 20          | 20.2      | Universal      | Property 104                                                    |
| 20          | 20.3      | Universal      | Property 104                                                    |
| 20          | 20.4      | Universal      | Property 105                                                    |
| 20          | 20.5      | Universal      | Property 105                                                    |
| 20          | 20.6      | Universal      | Property 106                                                    |
| 20          | 20.7      | Universal      | Property 107                                                    |
| 21          | 21.1      | Example        | Testing Strategy, case `workspace-conformance`                  |
| 21          | 21.2      | Example        | Testing Strategy, case `hashing-catalog-references`             |
| 21          | 21.3      | Example        | Testing Strategy, case `agents-records-install-script-question` |
| 21          | 21.4      | Example        | Testing Strategy, case `agents-records-credential-material`     |
| 21          | 21.5      | Universal      | Property 98                                                     |
| 22          | 22.1      | Example        | Testing Strategy, case `hashing-verify-green`                   |
| 22          | 22.2      | Universal      | Property 108                                                    |
| 22          | 22.3      | Example        | Testing Strategy, case `hashing-no-process-but-the-runner`      |
| 22          | 22.4      | Universal      | Property 109                                                    |
| 22          | 22.5      | Universal      | Property 110                                                    |
| 22          | 22.6      | Example        | Testing Strategy, case `hash-admits-no-cost-parameter`          |
| 22          | 22.7      | Example        | Testing Strategy, case `mismatch-carries-no-description`        |
| 22          | 22.8      | Example        | Testing Strategy, case `secret-source-is-injected`              |
| 23          | 23.1      | Universal      | Property 111                                                    |
| 23          | 23.2      | Universal      | Property 112                                                    |
| 23          | 23.3      | Universal      | Property 113                                                    |
| 23          | 23.4      | Universal      | Property 114                                                    |
| 23          | 23.5      | Universal      | Property 114                                                    |
| 23          | 23.6      | Universal      | Property 115                                                    |

190 criteria, 190 rows: 137 universal, 53 example. 115 Properties, contiguous from 1.

## Error Handling

### Error hierarchy

One root, `CryptoError`, lives in the Shared Core, so a caller can catch every rejection of the member in one place. Under it sit three families, each carrying its own code prefix:

```mermaid
graph TD
    E[Error] --> CE["CryptoError (abstract, core)<br/>code: STACKRA_CRYPTO_*, STACKRA_ENCRYPTION_* or STACKRA_HASHING_*"]
    CE --> SSF["SecretSourceFailedError<br/>STACKRA_CRYPTO_SECRET_SOURCE_FAILED"]
    CE --> EE["EncryptionError (abstract)<br/>STACKRA_ENCRYPTION_*"]
    EE --> DF["DecryptionFailure (abstract)"]
    DF --> UE["UndecryptableEnvelopeError<br/>STACKRA_ENCRYPTION_UNDECRYPTABLE — zero-arity"]
    DF --> UKI["UnknownKeyIdentifierError<br/>STACKRA_ENCRYPTION_UNKNOWN_KEY_IDENTIFIER"]
    DF --> UEV["UnknownEnvelopeVersionError<br/>STACKRA_ENCRYPTION_UNKNOWN_ENVELOPE_VERSION"]
    EE --> DSF["DeserializationFailedError<br/>STACKRA_ENCRYPTION_DESERIALIZATION_FAILED"]
    EE --> UPL["UnserializablePlaintextError<br/>STACKRA_ENCRYPTION_UNSERIALIZABLE_PLAINTEXT"]
    EE --> BUD["EncryptionBudgetExhaustedError<br/>STACKRA_ENCRYPTION_BUDGET_EXHAUSTED"]
    EE --> KRR["KeyRingRejectedError<br/>STACKRA_ENCRYPTION_KEY_RING_REJECTED — closed reason"]
    CE --> HE["HashingError (abstract)<br/>STACKRA_HASHING_*"]
    HE --> MD["MalformedDigestError<br/>STACKRA_HASHING_MALFORMED_DIGEST"]
    HE --> IF["ImplementationFailureError<br/>STACKRA_HASHING_IMPLEMENTATION_FAILURE"]
    HE --> UH["UnavailableHasherError<br/>STACKRA_HASHING_UNAVAILABLE_HASHER"]
    HE --> UA["UnknownAlgorithmError<br/>STACKRA_HASHING_UNKNOWN_ALGORITHM"]
    HE --> IP["InvalidPlaintextError<br/>STACKRA_HASHING_INVALID_PLAINTEXT"]
    HE --> IDC["InvalidDriverConfigError<br/>STACKRA_HASHING_INVALID_DRIVER_CONFIG"]
    HE --> AP["AbsentPepperError<br/>STACKRA_HASHING_ABSENT_PEPPER"]
    S13["spec 013 UnknownKeyError / DriverNotDeclaredError"] -.->|"unknown Key — criteria 9.11, 17.2's seventh distinction"| CE
```

```typescript
/** The root of every rejection the Crypto Package raises. Lives in src/core/errors/; exported from ".". */
export abstract class CryptoError extends Error {
  abstract readonly code: `STACKRA_${"CRYPTO" | "ENCRYPTION" | "HASHING"}_${string}`;
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

/** The Secret Source port itself raised. Names the Secret Name and the thrown value's constructor name — never its message. */
export class SecretSourceFailedError extends CryptoError {
  readonly code = "STACKRA_CRYPTO_SECRET_SOURCE_FAILED";
  constructor(
    readonly secretName: string,
    readonly causeKind: string,
  ) {
    super(/* built from both */ "");
  }
}

/** No subclass declares a `cause` (criteria 7.3, 17.1): a runtime's message is not bounded by this member. */
export abstract class EncryptionError extends CryptoError {
  abstract override readonly code: `STACKRA_ENCRYPTION_${string}`;
}
export abstract class HashingError extends CryptoError {
  abstract override readonly code: `STACKRA_HASHING_${string}`;
}

const UNDECRYPTABLE_MESSAGE = "decrypt: the Ciphertext Envelope was not recovered." as const;
/** The Constant Failure. The constructor takes no parameters: Requirement 8 is a property of its arity. */
export class UndecryptableEnvelopeError extends DecryptionFailure {
  readonly code = "STACKRA_ENCRYPTION_UNDECRYPTABLE";
  constructor() {
    super(UNDECRYPTABLE_MESSAGE);
  }
}

export type KeyRingRejectionReason =
  | "encoding"
  | "length"
  | "blank-identifier"
  | "duplicate-identifier"
  | "no-primary"
  | "many-primaries"
  | "budget"
  | "secret-name"
  | "secret-absent"; // the two the consolidation adds

export type MalformedDigestReason =
  | "unknown-algorithm-tag"
  | "field-count"
  | "undecodable-salt"
  | "undecodable-derived-value"
  | "salt-too-short"
  | "derived-length-contradicts-recorded-length"
  | "unparseable-parameter-block"
  | "envelope-identifier-invalid";
```

**Codes: per-capability prefixes under one root, decided.** The alternative was a single `STACKRA_CRYPTO_*` prefix for every code, which follows the precedent of one prefix per member (`STACKRA_CACHE_*`). This design keeps `STACKRA_ENCRYPTION_*` and `STACKRA_HASHING_*` for capability errors and uses `STACKRA_CRYPTO_*` only for the Shared Core, for four reasons:

1. The first thing a caller or an alert rule branches on is _which capability failed_, and the prefix answers that without a lookup table.
2. Each prefix matches the entry point the class is imported from, so Entry Isolation shows in the name. No `STACKRA_HASHING_*` class is reachable from `./encryption`.
3. Both source designs' codes, error tables and property wording carry over unchanged, and nothing has shipped that would make a rename cheap later.
4. `CryptoError`'s template-literal `code` type still gives one exhaustive union for a caller that wants to catch everything.

The cost is a departure from the one-prefix-per-member pattern. Open Question 19 asks `package-steward` to confirm.

**No error constructor in the member accepts a free-form string.** Each takes a closed reason, a Glossary term, a bounded identifier (a Key, a Key Identifier, a Secret Name, an algorithm name), or integers. That makes criteria 7.3, 7.7 and 17.1 properties of the constructor signatures. `ImplementationFailureError` and `SecretSourceFailedError` record only the thrown value's constructor name (Open Question 9).

| Failure                                                                                                               | Detected                                     | Response                                                                             | Caller sees                                                | Retryable                                                         |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Secret Source raises (either capability)                                                                              | `resolveSecret`                              | Wrap; at construction, fail construction                                             | `SecretSourceFailedError` naming the Secret Name           | Caller's choice — a transient vault outage may be worth one retry |
| Secret Name malformed in a Key Ring Entry                                                                             | `admitKeyRing`, per entry                    | Throw; admit nothing                                                                 | `KeyRingRejectedError` `"secret-name"` + Key Identifier    | No — the application does not start                               |
| Data Key secret absent                                                                                                | `importSecretKey` → `absent`                 | Throw                                                                                | `KeyRingRejectedError` `"secret-absent"` + Key Identifier  | No                                                                |
| Data Key outside the Key Encoding                                                                                     | `decodeKeyEncoding` steps 1–2                | Throw                                                                                | `KeyRingRejectedError` `"encoding"` + Key Identifier       | No                                                                |
| Data Key of the wrong length                                                                                          | `importSecretKey` step 3                     | Throw; **no padding, no hash, no derivation**                                        | `KeyRingRejectedError` `"length"` + recorded and declared  | No                                                                |
| Blank Key Identifier                                                                                                  | `admitKeyRing`, per entry, first             | Throw naming the position                                                            | `KeyRingRejectedError` `"blank-identifier"` + position     | No                                                                |
| Duplicate Key Identifier                                                                                              | `admitKeyRing`, cross-entry                  | Throw                                                                                | `KeyRingRejectedError` `"duplicate-identifier"`            | No                                                                |
| No Primary Data Key, or empty Key Ring                                                                                | `admitKeyRing`, cross-entry                  | Throw naming the Encryption Instance's Key                                           | `KeyRingRejectedError` `"no-primary"`                      | No                                                                |
| More than one Primary Data Key                                                                                        | `admitKeyRing`, cross-entry                  | Throw naming each                                                                    | `KeyRingRejectedError` `"many-primaries"`                  | No                                                                |
| Encryption Budget not a positive integer                                                                              | `admitKeyRing`, per entry                    | Throw                                                                                | `KeyRingRejectedError` `"budget"`                          | No                                                                |
| Any Key Ring Rejection reaching the Host                                                                              | spec 004's Startup Sequence                  | Stop startup; construct no Encryption Instance                                       | `StartupFailedError` naming the module, wrapping the above | No                                                                |
| Plaintext with no Serializable Representation                                                                         | `toPlaintextBytes`, first                    | Throw; draw no Nonce; advance no counter                                             | `UnserializablePlaintextError` + field path                | No — a program defect                                             |
| Primary Data Key at its Encryption Budget                                                                             | `encrypt`, before the nonce draw             | Throw; decryption unaffected                                                         | `EncryptionBudgetExhaustedError` + Key Identifier and N    | No — rotation is the remedy                                       |
| Malformed envelope (segments, base64url, empty id, unpublished algorithm, short body)                                 | `codec.parse`, Pre-Key Phase                 | Throw the Constant Failure; use no key                                               | `UndecryptableEnvelopeError`                               | No                                                                |
| Unpublished Envelope Version                                                                                          | registry lookup, first                       | Throw naming the version                                                             | `UnknownEnvelopeVersionError`                              | No                                                                |
| Key Identifier no Key Ring Entry records                                                                              | `ring.entryFor`, Pre-Key Phase               | Throw naming it and the ring's identifiers                                           | `UnknownKeyIdentifierError`                                | No — a Key Ring change is the remedy                              |
| Algorithm Identifier disagrees                                                                                        | comparison, Pre-Key Phase                    | Throw the Constant Failure; invoke no construction                                   | `UndecryptableEnvelopeError`                               | No                                                                |
| Wrong Data Key, modified or truncated envelope, any other open rejection                                              | `subtle.decrypt` rejects; the single `catch` | Rethrow the Constant Failure; drop the raised message                                | `UndecryptableEnvelopeError` — byte-identical              | No                                                                |
| Payload not a form the deserialization accepts                                                                        | `fromPlaintextBytes`, after `open`           | Throw                                                                                | `DeserializationFailedError`                               | No                                                                |
| Plaintext of zero bytes / over maximum, hashing                                                                       | `checkPlaintext` at `hash`                   | Throw; no Digest                                                                     | `InvalidPlaintextError`                                    | No                                                                |
| Plaintext of zero bytes / over maximum, verification                                                                  | `checkPlaintext` at the dispatched Hasher    | Return a mismatch; no derivation                                                     | `{ matched: false, outdated }`                             | No                                                                |
| Digest unreadable                                                                                                     | parse, first statement of `verify`           | Throw before any derivation                                                          | `MalformedDigestError` + closed reason                     | No                                                                |
| Unequal operand lengths at the comparison                                                                             | `constantTimeEqual`                          | Throw `RangeError`, caught and re-raised as `MalformedDigestError`                   | `MalformedDigestError`                                     | No — unreachable by construction; asserted                        |
| Algorithm implementation raises                                                                                       | `try` around the derivation only             | Throw, naming the Hasher and the cause's constructor name                            | `ImplementationFailureError`                               | Caller's choice                                                   |
| Digest's algorithm no Key Entry names                                                                                 | `withAlgorithmDispatch`                      | Throw naming the algorithm and the Key List                                          | `UnknownAlgorithmError`                                    | No                                                                |
| Digest names a Pepper with no value                                                                                   | `withPepper` → pepper cache                  | Throw naming the identifier; no derivation                                           | `AbsentPepperError`                                        | No until a human supplies the Pepper                              |
| Algorithm implementation unresolvable                                                                                 | Availability Probe, Host construction        | Refuse construction naming the Hasher, the Key, the implementation                   | `UnavailableHasherError`                                   | No — a failed deployment                                          |
| Cost Parameter out of bounds, non-integer, scrypt cost not a power of two, Pepper-value field, bad `pepperIdentifier` | `resolveCostParameters`, Host construction   | Refuse, naming the parameter, value and bounds — or the Key only, for a Pepper value | `InvalidDriverConfigError`                                 | No                                                                |
| Declared Pepper Identifier with no value, or not in the Key Encoding                                                  | startup, pepper cache                        | Refuse, naming the Pepper Identifier                                                 | `AbsentPepperError` / `InvalidDriverConfigError`           | No                                                                |
| Requested Key names no Key Entry                                                                                      | spec 013's keyed binding                     | Spec 013's diagnostic naming the Key and the Key List                                | spec 013's error                                           | No                                                                |

**Partial-failure ordering.** There is no store, no distributed transaction and no network call except through the Secret Source, so the orderings that matter are the ones where a prefix would be observable.

- **`encrypt`**: serialize, then check the budget, then draw the Nonce, then seal, then record the count. A rejection at step 1 or 2 consumes no Nonce and no budget. A failing seal consumes no budget.
- **`decrypt`**: the Pre-Key Phase uses no key and produces no side effect. The Post-Key Phase's only failure paths are the single `catch` and the deserialization, and neither mutates anything.
- **Admission (both capabilities)**: every per-entry check for every entry, then every cross-entry check, then the result is returned. A rejection returns no ring and no Hasher, so a partially admitted configuration is not a value that exists. Decoded secret bytes are zeroed in a `finally` whatever the outcome.
- **Host construction for hashing**: resolve every Cost Parameter, then probe every implementation, then admit every declared Pepper, then allow the startup hook. Every refusal is reported together (criteria 15.6, 16.5, 19.3).
- **Verification**: parse, then guard, then derive, then compare, then zero. Every rejection is to the left of the derivation, so none can be observed as a mismatch.
- **Upgrade on login** is the caller's ordering: `verify` returns `outdated`, the caller hashes, then writes. The stored Digest stays valid until the write succeeds (criterion 14.8).
- **Rotations**: a Data Key rotation adds the new entry as primary and keeps the old one as retired. `UnknownKeyIdentifierError` is what diagnoses a ring that dropped a key too early. A Pepper rotation keeps the old Pepper until the corpus turns over, and `AbsentPepperError` is the symptom of removing it early.

## Testing Strategy

Every generator draws its inputs at run time from a seeded pseudo-random generator (`createSeededRandomSource`). **No Data Key, Pepper, Nonce, Salt, Plaintext, Digest, Ciphertext or Ciphertext Envelope value is written into any file** (criteria 7.5, 17.8, 22.4). Secrets reach the code under test through `createMemorySecretSource`, filled with run-generated values. Every hashing test runs at the **least** admitted Cost Parameters (criterion 22.2): argon2 `m=8192, t=2, p=1`; scrypt `N=16384, r=1, p=1, l=32`; bcrypt `rounds=10`. Type-level assertions (`*.test-d.ts`) are checked by the `typecheck` task. The algorithm implementation and the AEAD primitive are reached through **recording doubles** in every property that asserts what an implementation received (Properties 26, 61, 70, 78, 87, 101). They are reached through the real implementation in every property that asserts a round trip.

### Property-based tests

| Property | Generator / domain                                                                                                                                                                                                                                          | Assertion                                                                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Plaintexts from a recursive `Plaintext` grammar to depth 5 (strings including empty, numbers including `0` and negatives, booleans, `null`, arrays, objects with generated key names) | the decryption is deep-equal to the input |
| 2 | one generated envelope per round; for each, **every** byte position of the Encoded Form's four segments, each flipped in turn to a different character of that segment's alphabet | every position reports a `DecryptionFailure` and returns no Plaintext; the count of positions exercised equals the Encoded Form's length |
| 3 | one generated envelope per round; every proper prefix of its body, and every suffix removal of 1…k characters of the Encoded Form | every truncation reports a `DecryptionFailure`; and the message equals the Constant Failure's for every truncation the framing catches |
| 4 | generated envelopes, half of them tampered, against an instrumented `fromPlaintextBytes` and an instrumented `AeadPrimitive` recording call order | the deserializer is invoked exactly on the untampered half, and never before `open` resolved; the recorded order is `open` then deserialize |
| 5 | values holding a function, a symbol, a `bigint`, a `Date`, a host object and a cycle at a random depth, plus valid controls | each raises naming the field path; the Random Source is not drawn from; the counter does not advance; controls succeed |
| 6 | strings with 0–8 `.` separators, segments carrying characters outside base64url, non-canonical base64url spellings, an empty second segment, unpublished Algorithm Identifier tokens | every one reports the Constant Failure with a message byte-identical to the wrong-key case |
| 7 | envelopes whose Payload Bytes are generated to be valid JSON, invalid JSON, or valid JSON failing a supplied guard; each in tampered and untampered form | `DeserializationFailedError` exactly for the untampered non-conforming ones; `DecryptionFailure` for every tampered one |
| 8, 48 | a Random Source configured to yield a generated sequence of byte strings; random Plaintexts | the recorded Nonce equals the configured value byte-for-byte; its length equals the declared Nonce Length |
| 9 | one Plaintext, N encryptions, against a Random Source that yields distinct values by construction | all N Nonces pairwise distinct; all N Ciphertexts pairwise distinct |
| 10, 13 | Key Ring Entries with budgets drawn from `{omitted, 1, 2, random positive integer}` ∪ `{0, negative, 1.5, NaN, ±Infinity}` | the enforced budget equals the recorded one, or the construction's default where omitted; the second set each raise naming the identifier |
| 11, 12 | budgets of 1, 2 and random small N; N + 3 encryptions, interleaved with decryptions of already-produced envelopes | encryptions N+1 onward raise naming the Key Identifier and N; every decryption throughout returns its recorded Plaintext |
| 14, 19, 46 | random Plaintexts × random Key Identifiers of 1–64 characters including `.`, spaces and non-ASCII | the header parses without a Data Key to the six recorded parts; the Encoded Form's character set is the declared one; declared lengths agree |
| 15 | envelopes with segment 2 replaced by each other published Algorithm Identifier and by generated tokens, against an instrumented primitive | the Constant Failure is reported and the primitive's `open` was never invoked |
| 16 | envelopes with a change to segment 0, 1 or 2 that keeps every Pre-Key Phase check passing (a valid alternative Key Identifier present in the ring; a valid published version) | every such change reports a `DecryptionFailure` |
| 17, 21 | first segments drawn from generated non-version tokens, plus each published version as a control; and an enumeration of `Object.keys(ENVELOPE_REGISTRY)` | the diagnostic contains the recorded token; no Data Key is read (instrumented ring); each version maps to exactly one codec |
| 18 | for each published Envelope Version, envelopes built by **that version's own serializer** over random Plaintexts | the current dispatching parser recovers the Plaintext for every version |
| 20 | pairs of Encryption Instances built from independently generated configurations holding one equal Key Ring Entry | each instance decrypts the other's envelopes for the shared Key Identifier, and neither for an unshared one |
| 22, 23 | random Plaintexts × Associated Data drawn from `{absent, zero-length, random bytes, random string}`, taken as all ordered pairs | the diagonal round-trips; every off-diagonal pair reports a `DecryptionFailure`, including `{absent, zero-length}` in both orders |
| 24 | random Plaintexts of fixed length × Associated Data of varying length and content | the Encoded Form's length is invariant in the Associated Data; no Associated Data encoding occurs as a substring of the Encoded Form |
| 25, 28, 30 | Key Rings of 1–5 entries; random rotations promoting a new entry and retiring the previous; re-encryption of recovered Plaintexts | every produced envelope records the current Primary Data Key's Key Identifier, before and after every rotation |
| 26 | Key Rings of 2–5 entries, against an instrumented primitive recording the identity of every `CryptoKey` it received | exactly one distinct `CryptoKey` reached the primitive per decryption, and it is the named entry's — for successes **and** failures alike |
| 27 | random Key Rings; envelopes produced under each entry; then the ring extended with a new Primary Data Key | every earlier envelope still returns its recorded Plaintext |
| 29 | envelopes whose Key Identifier is replaced by a generated identifier absent from the ring; and rings with an entry removed; plus wrong-key controls | the diagnostic contains the recorded identifier and every ring identifier; the control's diagnostic contains no identifier |
| 31 | random envelopes, against an instrumented ring that raises if any `dataKey` is read | the reported Key Identifier equals the recorded one; nothing raised; the call returned without awaiting |
| 32, 33, 34 | secret values generated at decoded lengths 0–64 bytes and held in a memory Secret Source, in-alphabet and out-of-alphabet, canonical and non-canonical, padded and unpadded — with the declared length as the only control | exactly the declared-length canonical in-alphabet values admit; every other raises naming the identifier; **no admitted key is ever padded** |
| 35, 36, 37 | Key Rings generated with 0 or 2–4 primaries, with duplicated identifiers, with blank and whitespace-only identifiers at random positions, and the empty ring | each raises with the expected reason; the blank-identifier case names the position and is raised before any identifier-naming check |
| 38, 39 | rejected Key Rings composed into a Host, then a resolution attempted | the Host failure names the Key; no Encryption Instance is obtainable; the rejection preceded every operation (instrumented primitive unused) |
| 40 | every failure the member can raise, constructed over generated inputs including Key Identifiers that are substrings of Data Key encodings | no diagnostic contains any 4-character substring of any secret value, nor its length; every diagnostic's tokens are in the safe list |
| 41, 42, 43 | for one Plaintext: a wrong Data Key of the declared length, every byte-flip, every truncation, and a primitive stubbed to raise each of `Error`, `TypeError`, a string and `undefined` | all produce one class, one code, one message, compared byte-for-byte across the whole generated set |
| 44 | the root entry point's export list, read as source | every exported symbol is a type, a Token, a pure function or an error class; none has a `structure` field |
| 45, 47 | generated Key Contributions for the Keyed Token, and Key Entries naming Drivers nothing declares | a contributed Key resolves to its Driver with its configuration; an unrecorded Key raises naming the Key and the Key List |
| 49 | random Plaintexts from a byte-length grammar (1, 2, 71, 72, 73, random ≤ 1024) × each Hasher × random in-bounds parameter sets | the Digest verifies as a match |
| 50 | random Plaintexts × one Hasher Instance, hashed twice | the two Digests differ as strings and both match |
| 51, 52 | the Property 49 generator | the Parsed Digest reports the algorithm, every Work Vector component numerically, and a Salt of ≥16 bytes |
| 53 | random Plaintext pairs differing at a random byte position inside the Maximum Plaintext Length | the second reports a mismatch against the first's Digest |
| 54, 55 | zero-byte, and byte lengths of `max+1` and `max+k` for random k, per Hasher, with a recording implementation double | raises naming the bound and the Hasher; the double records zero derivations |
| 56 | the Property 49 generator, then a deep own-property walk of the Hasher Instance and an inspection of every buffer the double captured | no property equals a Plaintext or a Digest; every captured buffer reads as zero |
| 57, 62 | random distinct Plaintext pairs; and zero-byte Plaintexts against real Digests | a mismatch is returned and nothing is raised; the double records zero derivations for the zero-byte case |
| 58 | **not generated.** A source-reading assertion over the three verification paths plus a unit test of `equalInConstantTime` on equal-length pairs differing at position 0, at the last position, and nowhere, and on unequal-length pairs | exactly one call site per Hasher; the unequal-length case raises rather than returning `false`. See "Out of scope" — the timing claim itself is the construction argument, not this test |
| 59 | the mutation set over a valid Digest: drop a `$`, corrupt the tag, truncate the base64, replace the parameter block, shorten the derived value, empty the envelope identifier | raises `MalformedDigestError` with the expected closed reason; never returns a Verification Result |
| 60, 90 | an implementation double raising at `hash`, at `verify`, and after N successful calls | raises `ImplementationFailureError` naming the Hasher; the message contains none of the raised value's own text |
| 61 | random Digests produced at parameter set A, verified by an Instance configured at parameter set B ≠ A, against a recording double | the double received A's parameters and A's salt, never B's |
| 63 | the Property 49 and Property 57 generators | the result's own property names are exactly `matched` and `outdated` |
| 64 | the cross product, per Hasher, of a random configured Work Vector × a random recorded Work Vector drawn from below, equal to, above, and mixed against it, plus `null` in each position | outdated exactly when some recorded component is `null` or strictly less — compared against an independently written componentwise model, not against `compareWork` |
| 65, 101, 102 | random Digests from each shipped Hasher × each selected Key × an Algorithm Map holding all three, then one holding two | the dispatched Hasher is the one that reads the algorithm; outdated is true for a foreign algorithm; the absent case raises naming the algorithm and the Key List in ascending order |
| 66 | Digests with one Work Vector field deleted from the parameter block, per Hasher, per field | outdated is true and the description reports `null` for that field — never a configured value |
| 67 | every Digest the other generators produce × both match outcomes | `isOutdated(digest)` equals `verify(...).outdated` |
| 68 | random Digests × random supplied parameter sets, against an Instance configured differently | the answer tracks the supplied set |
| 69 | every outdated verdict the other generators produce, against a recording double | at most one derivation; no second Digest returned |
| 70, 71 | random subsets of each Hasher's Cost Parameters recorded in a Key Entry, against a recording double | the double received the recorded value where present and the table's default where absent |
| 72, 73, 77 | per Cost Parameter: `least-1`, `greatest+1`, random out-of-range, then `1.5`, `"12"`, `null`, `true`, `NaN`, `±Infinity`; for scrypt cost, in-bounds non-powers of two; in-bounds integers as the control | each raises naming the parameter, the value and both Bounds, and constructs nothing; the control constructs |
| 74, 82, 100 | random Key Entry sets seeded with 1–3 refusable entries of each of the three kinds, and an implementation double that fails to resolve | Host construction reports every offence and the startup hook runs zero times — **blocked with Requirement 18**, Open Question 1 |
| 75 | random Key Entries × random Plaintexts | the freshly produced Digest is reported not outdated by its own Instance |
| 76, 92, 93, 96, 99 | the generated `.d.ts` of both entry points, read as text and as a type | no parameter admits a Cost Parameter; no return type is Pepper-sourced; every Plaintext-and-Digest operation derives; the root exports only types, tokens and errors; no exported class is a Hasher base |
| 78, 79, 87 | random Plaintexts × a memory Secret Source holding a run-generated value × configured and unconfigured Instances | the HMAC under that value reaches the derivation; no 4-byte window of the Pepper appears in the Digest; the unconfigured case asks the Secret Source for nothing |
| 80 | every operation the other generators perform, with `process.env`, `fs` and `process.argv` access instrumented | zero reads outside the injected port |
| 81 | Key Entries recording `pepper`, `pepperValue`, `PEPPER_SECRET` and a non-string `pepperIdentifier`, each with a run-generated value | raises naming the Key; no 4-byte window of the value appears in the message |
| 83, 84, 86 | random Plaintexts × configured identifier A × Digests recording A, recording B, and recording none | the envelope is written only where a Pepper contributed; verification requests the identifier the Digest records; B and none are outdated |
| 85 | Digests recording an identifier the memory Secret Source does not hold, against a recording implementation double | raises `AbsentPepperError` naming the identifier; zero derivations |
| 88 | every error every other generator provokes × the inputs that provoked it | no 4-byte window of any Plaintext, Digest, Salt, derived value or Pepper appears in the message or any own property |
| 89 | the seven provoking input classes | seven distinct `code` values, stable across every input of a class |
| 91 | every operation the other generators perform, with both streams captured | zero bytes written |
| 94, 95 | every fenced block of `README.md` and every TSDoc `@example` in the member; every non-artefact file of the member | a credential check calls `verify`; no file matches any encoding grammar, any credential-named literal, or a ≥16-byte base64 literal |
| 97 | a second module contributing 1–3 Key Entries under new Keys | each contributed Key resolves to its Hasher and every own Key still resolves — **blocked with Requirement 18** |
| 98 | every module's import list and the manifest's four dependency maps | nothing begins with `@nestjs/` |
| 103 | the Property 49 generator over the Argon2 Hasher | every description reports `argon2id` |
| 104, 105, 106, 107 | every Digest the other generators produce, plus argon2i and argon2d encodings, plus random non-Digest strings | the description is equal across Instances; distinct algorithms and variants get distinct names; an unrecognised string is described not raised; no property carries credential material |
| 108, 109 | the member's own test sources, read as text | every constructed Instance's parameters equal the least admitted values; no test file contains a Plaintext literal |
| 110 | a run with each implementation double forced unresolvable, and with both | that Hasher's tests report skipped and every other test passes |
| 111      | every admission and every Pepper use the other generators perform, against a memory Secret Source that records each `get`; plus the member's source read as text                                                                                            | every value used came from a recorded `get` on the `CRYPTO_SECRET_SOURCE` instance; the only `SecretSource`-typed Token is `CRYPTO_SECRET_SOURCE`; the only call site is `resolve-secret.ts` |
| 112      | the member's source read as text, plus a spy on `constantTimeEqual` during every verification the other generators perform                                                                                                                                  | every derived-value comparison went through the spy; no other module contains `===`/`.equals(`/`Buffer.compare`/`timingSafeEqual` over byte sequences, or an indexed early-exit loop         |
| 113      | random Plaintexts × each Hasher × the AES-GCM Driver, with a recorded Random Source; plus the member's source read as text                                                                                                                                  | each Salt and each Nonce equals the next recorded value; `getRandomValues` appears only in `system-random-source.ts`; no other random call exists                                            |
| 114      | each of the seven capability Entry Source Files: (a) the static import closure over `src/`; (b) a fresh `node:worker_threads` Worker that registers a `module.registerHooks` resolve hook, imports the entry's `dist/` file, and reports every resolved URL | (a) no encryption closure contains `src/hashing/**` and vice versa; (b) no loaded `dist/` file contains a module id from the other capability, using the build's module-to-chunk map         |
| 115      | the Property 114(b) harness run twice for `./encryption` and `./encryption/keyed`: once normally, once with a resolve hook that makes `bcryptjs` unresolvable; plus the Property 1 generator in both                                                        | imports succeed in both; the loaded file sets are equal; every encryption outcome is equal                                                                                                   |

**Four properties must be right, and each is written so it cannot agree with the code by construction.**

- **Property 2** enumerates every byte position of the Encoded Form rather than sampling, and asserts the count.
- **Property 26** records the `CryptoKey` identity the primitive was handed. It does not trust the implementation's own choice, which is the only way to falsify trial decryption (defect 8).
- **Property 64** compares against an independently written componentwise model, not against `compareWork`, which is what catches `!==` where `<` belongs.
- **Property 114** checks `dist/` and not only `src/`, because the isolation criteria are about what a consumer loads, and the bundler decides chunking.

The worker in Property 114 is a thread inside the test runner, not a second process (criteria 11.3, 22.3).

**Blocked tests.** Properties 38, 39, 45, 47 (encryption) and 74, 82, 97, 100 (hashing) need `defineKeyed`, `defineDriver`, `contributeKeys` or the Host's startup hook, and are blocked with Requirements 9 and 18 (Open Question 1). Every other property runs against the plain factories and is green before spec 013 lands.

### Example-level test cases

| Case                                     | Derived from | Setup                                                                                                  | Expected                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zero-length-plaintext`                  | 1.2          | encrypt `""`, then decrypt                                                                             | a string of length zero                                                                                                                                                                                                                                                    |
| `random-source-is-injected`              | 2.10         | read the AES-GCM Driver's Injection List; grep the member for `getRandomValues`                        | the list names `CRYPTO_RANDOM_SOURCE`; `getRandomValues` appears only in `core/random/system-random-source.ts`                                                                                                                                                             |
| `key-ring-from-driver-config`            | 6.1          | read `KeyRingEntryConfig` and the factory signature                                                    | every Data Key is named by `config.keyRing[].secret` and resolved only through `CRYPTO_SECRET_SOURCE`; no parameter carries key material                                                                                                                                   |
| `port-returns-only-published-types`      | 7.1          | `.test-d.ts` over each `Encryption` return type                                                        | `Promise<string>`, `Promise<T>` or `string`; never `Uint8Array`, `CryptoKey` or `Buffer`                                                                                                                                                                                   |
| `no-published-key-material`              | 7.2          | read every export of `./encryption` and `./encryption/keyed` with its declared return type             | no signature returns `Uint8Array`, `Buffer`, `CryptoKey` or the Admitted Key Ring type                                                                                                                                                                                     |
| `no-ambient-read`                        | 7.4          | grep `src/` for `process.env`, `node:fs`, `node:process`, `process.argv`                               | no occurrence                                                                                                                                                                                                                                                              |
| `no-recorded-secret`                     | 7.5          | read every file under the member for a string literal of ≥16 base64 or hex characters                  | no occurrence (Open Question 2)                                                                                                                                                                                                                                            |
| `no-key-producing-operation`             | 7.6          | read the encryption export lists for `generate*`, `create*Key`, `deriveKey`                            | no such symbol                                                                                                                                                                                                                                                             |
| `agents-md-declared-secret`              | 7.8          | read `AGENTS.md`                                                                                       | a Data Key arrives as a Declared Secret through `CRYPTO_SECRET_SOURCE`; setting one is a human's task                                                                                                                                                                      |
| `encryption-one-keyed-definition`        | 9.1          | read `./encryption/keyed` exports                                                                      | exactly one Keyed Provider Definition, Keyed Token `ENCRYPTION`                                                                                                                                                                                                            |
| `key-table-holds-aes-gcm`                | 9.2          | read the Key Table                                                                                     | Key `aes-gcm` names the AES-GCM Driver                                                                                                                                                                                                                                     |
| `encryption-port-declared-in-member`     | 9.3          | resolve `Encryption`'s declaration site                                                                | a file under `packages/os/crypto/src/encryption/`                                                                                                                                                                                                                          |
| `port-named-for-capability`              | 9.4          | read the Port Type's name                                                                              | `Encryption`                                                                                                                                                                                                                                                               |
| `aes-gcm-is-default-key`                 | 9.5          | read the Default Key                                                                                   | `"aes-gcm"`                                                                                                                                                                                                                                                                |
| `encryption-drivers-directory`           | 9.6          | list `src/encryption/`                                                                                 | `drivers/aes-gcm/`                                                                                                                                                                                                                                                         |
| `encryption-root-publishes-surface`      | 9.7          | read `src/encryption.ts`'s export list                                                                 | `Encryption`, `ENCRYPTION`, the published types and every encryption error class                                                                                                                                                                                           |
| `task-names`                             | 10.1         | read `package.json` scripts                                                                            | the seven names                                                                                                                                                                                                                                                            |
| `encryption-catalog-references`          | 10.2         | read every dependency and peer version                                                                 | each is `catalog:`, `catalog:<name>` or `workspace:*`                                                                                                                                                                                                                      |
| `archetype-declared`                     | 10.3         | read `manifest.json`                                                                                   | `archetype` is `"platform"`                                                                                                                                                                                                                                                |
| `tier-tag`                               | 10.4         | read `turbo.jsonc`                                                                                     | `tags` contains `tier:lib`                                                                                                                                                                                                                                                 |
| `root-entry-point`                       | 10.5         | read `package.json` `exports`                                                                          | `./encryption` resolves to `dist/encryption.mjs`/`.d.mts` and publishes the capability; `"."` resolves to `dist/index.*` (Open Question 14's reading)                                                                                                                      |
| `no-literal-version`                     | 10.6         | `pnpm validate`                                                                                        | no `CATALOG_ENTRY_MISSING`/`LITERAL_VERSION` for this member                                                                                                                                                                                                               |
| `no-product-literal`                     | 10.7         | grep `src/` for a product, brand or project literal                                                    | no occurrence (Open Question 2)                                                                                                                                                                                                                                            |
| `no-nestjs-import`                       | 10.8         | grep `src/` and the manifest for `@nestjs/`                                                            | no occurrence                                                                                                                                                                                                                                                              |
| `agents-md-envelope-version`             | 10.9         | read `AGENTS.md`                                                                                       | it records `SE1` and its four-segment arrangement                                                                                                                                                                                                                          |
| `encryption-verify-green`                | 11.1         | run the repository's verify command                                                                    | the member's `format:check`, `lint`, `typecheck`, `test`, `build` pass                                                                                                                                                                                                     |
| `encryption-no-process-but-the-runner`   | 11.3         | run the member's test task                                                                             | no server, container, database, network listener or child process                                                                                                                                                                                                          |
| `no-external-dependency`                 | 11.4         | read the manifest; read the static import closure of `src/encryption.ts` and `src/encryption-keyed.ts` | `dependencies` holds workspace members only; `bcryptjs` appears only under `peerDependencies`; the encryption closure imports no bare specifier outside `@stackra/*` and no `node:*` module                                                                                |
| `tests-read-no-ambient-value`            | 11.5         | grep every `__tests__` file for `process.env` and any secret-store client                              | no occurrence                                                                                                                                                                                                                                                              |
| `authenticator-comparison-is-reviewed`   | 11.6         | grep `src/encryption/` for any authenticator comparison                                                | none; the tag is compared inside WebCrypto's AES-GCM — a **review** case                                                                                                                                                                                                   |
| `failure-carries-no-plaintext`           | 11.7         | `.test-d.ts` over `keyof UndecryptableEnvelopeError`                                                   | exactly `code`, `message`, `name`, `stack`, `cause`-free                                                                                                                                                                                                                   |
| `bounds-table-complete`                  | 15.3         | read `cost-parameter-bounds.ts` against the three Hashers                                              | every Cost Parameter has least, greatest and default                                                                                                                                                                                                                       |
| `readme-records-bounds`                  | 15.10        | parse the table in `README.md`                                                                         | agrees row for row with `cost-parameter-bounds.ts`                                                                                                                                                                                                                         |
| `hashing-one-keyed-definition`           | 18.1         | read `./hashing/keyed` exports                                                                         | exactly one Keyed Provider Definition, Keyed Token `HASHING`                                                                                                                                                                                                               |
| `key-table-holds-three-hashers`          | 18.2         | read the Key Table                                                                                     | Keys `argon2`, `scrypt`, `bcrypt`                                                                                                                                                                                                                                          |
| `hashing-port-declared-in-member`        | 18.3         | resolve `Hasher`'s declaration site                                                                    | a file under `packages/os/crypto/src/hashing/`                                                                                                                                                                                                                             |
| `port-named-hasher`                      | 18.4         | read the Port Type's name                                                                              | `Hasher`                                                                                                                                                                                                                                                                   |
| `hashing-drivers-directory`              | 18.5         | list `src/hashing/`                                                                                    | `drivers/` holds `argon2/`, `scrypt/`, `bcrypt/`                                                                                                                                                                                                                           |
| `argon2-is-default-key`                  | 18.6         | read the Default Key                                                                                   | `"argon2"`                                                                                                                                                                                                                                                                 |
| `hashing-root-publishes-surface`         | 18.7         | read `src/hashing.ts`'s export list                                                                    | `Hasher`, `HASHING`, the published types and every hashing error class                                                                                                                                                                                                     |
| `three-hashers-ship`                     | 19.1         | read `src/hashing/drivers/` and the three hashing driver entries                                       | three Hashers, each `implements Hasher`                                                                                                                                                                                                                                    |
| `scrypt-needs-no-package`                | 19.2         | read the Scrypt Hasher's import closure                                                                | `node:crypto` and this member only                                                                                                                                                                                                                                         |
| `bcrypt-maximum-is-72`                   | 19.4         | read `BcryptHasher.maximumPlaintextLength`                                                             | `72`                                                                                                                                                                                                                                                                       |
| `agents-records-default-reason`          | 19.7         | read `AGENTS.md`                                                                                       | it states why the Argon2 Hasher's Key is the Default Key                                                                                                                                                                                                                   |
| `workspace-conformance`                  | 21.1         | spec 014 Requirement 10's criteria with the Hashing Package as subject (Open Question 14)              | seven task names; catalog references; `platform` archetype; `tier:lib`; `./hashing` publishes the capability; no literal version; no product literal                                                                                                                       |
| `hashing-catalog-references`             | 21.2         | read `peerDependencies.bcryptjs` and `pnpm-workspace.yaml`                                             | `bcryptjs` is `catalog:` and the catalog holds its entry                                                                                                                                                                                                                   |
| `agents-records-install-script-question` | 21.3         | read `AGENTS.md` and `pnpm-workspace.yaml` `allowBuilds`                                               | `AGENTS.md` states that no shipped Hasher's implementation runs an install script (argon2 and scrypt are built into Node; `bcryptjs` is pure JavaScript), and that adding one that does would need a human-granted approval; no `allowBuilds` entry exists for this member |
| `agents-records-credential-material`     | 21.4         | read `AGENTS.md`                                                                                       | it states the member handles credential material and that no test, fixture, log or example records a Plaintext, Digest, Salt or Pepper value                                                                                                                               |
| `hashing-verify-green`                   | 22.1         | run the repository's verify command                                                                    | as `encryption-verify-green`                                                                                                                                                                                                                                               |
| `hashing-no-process-but-the-runner`      | 22.3         | run the member's test task                                                                             | as `encryption-no-process-but-the-runner`                                                                                                                                                                                                                                  |
| `hash-admits-no-cost-parameter`          | 22.6         | `hasher-surface.test-d.ts` passing a Cost Parameter to `hash`                                          | the `@ts-expect-error` is satisfied under `typecheck`                                                                                                                                                                                                                      |
| `mismatch-carries-no-description`        | 22.7         | `verification-result.test-d.ts` reading `result.description`, `result.derived`                         | both `@ts-expect-error`s satisfied                                                                                                                                                                                                                                         |
| `secret-source-is-injected`              | 22.8         | read `hashingCoreModule`'s and the pepper cache's Injection Lists                                      | `CRYPTO_SECRET_SOURCE` is named; no module reads an environment variable, a file or a process argument                                                                                                                                                                     |

### Out of scope for automated testing

- **Criteria 11.6 and 13.3's timing claims.** A constant-time property cannot be measured stably on a garbage-collected JIT runtime, and a flaky timing test teaches people to rerun the suite. What is automated is the mechanical half. The shipped encryption Driver writes no comparison. Hashing has exactly one `constantTimeEqual` call site per Hasher, with equal operand lengths, and a raise on unequal lengths. The loop has no early exit. What is not automated is that a JIT never introduces a data-dependent path. That is a reviewer's reading of Shared Core 3's construction argument.
- **Twelve criteria as repository gates** (7.2, 7.4, 7.5, 9.8, 10.7, 10.8, 15.8, 17.6, 17.8, 18.8, 18.10, 18.11), and **Entry Isolation as a lint rule.** Member-local tests stand in. The gates are Open Question 2.
- **Criterion 7.5's and 17.8's hardest case**: key material split across concatenated literals or encoded as a number array. No practical test catches it; the control is `.agents/rules/secrets.md` plus review.
- **That a secret never reaches disk in a consumer's process.** This member guarantees its own boundary: no published operation of `./encryption` or `./hashing` returns a secret, and no diagnostic carries one. What a `SecretSource` implementation does is governed by `.agents/rules/secrets.md`.

## Open Questions

Merged from both source designs and deduplicated. Three questions are dropped as resolved by ADR-0055: membership (former 020 OQ1, former 018 OQ6), the Token Identity collision for the random source (former 020 OQ5), and shared-core ownership. Two more are dropped as resolved by the consolidation's design. Key material inside a JSON Driver Configuration (former 020 OQ3) is gone because the configuration now holds Secret Names. The choice of argon2 and bcrypt implementations and their `allowBuilds` approval (former 018 OQ3) is settled: `node:crypto.argon2` and `bcryptjs`, neither of which runs an install script.

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Blocking?                                                                                               | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Resolved by                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | **`defineKeyed`, `defineDriver` and `contributeKeys` do not exist** (`packages/os/container/src/` has no `keyed/`), so the eight `← BLOCKED` files cannot be written.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **Yes — for Requirements 9 and 18 and the Host-construction halves of 6.9–6.11, 15.6, 16.5, 19.3 only** | Everything else is built and green first against plain factories that take their dependencies as arguments. If spec 013's Key Entry shape moves, the config interfaces and the blocked files move with it, and nothing else does.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Spec 013's implementation                                        |
| 2   | **Twelve criteria name a Workspace Quality Gate that does not exist** (7.2, 7.4, 7.5, 9.8, 10.7, 10.8, 15.8, 17.6, 17.8, 18.8, 18.10, 18.11; plus 21.5), and Entry Isolation has no lint rule. `EXCLUDED_FRAMEWORKS` in `tools/scripts/validate-repository.mjs:801` is scoped to four members. `.gitleaks.toml`'s allowlist exempts `.*/tests?/.*fixtures?/.*`, the one directory a test vector would go in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                      | Member-local source-reading tests stand in. The checks that should exist: an oxlint `no-restricted-imports` override making `src/encryption/**` and `src/hashing/**` mutually unimportable and keeping `src/core/**` from importing either; `@nestjs/*`, `node:fs` and `process` bans over `packages/os/crypto/**`; `no-console` over `packages/**`; a `validate-repository.mjs` check that no capability root entry exports a Provider Definition; widening `STRUCT_SCOPE` or a repo-wide `@nestjs` manifest check; a gitleaks exemption narrowed to exclude `packages/os/*/src/**`; and a credential-literal scan over any member whose `AGENTS.md` declares credential material. | `release-operations` with `architecture-guardian`                |
| 3   | **"At Host construction" versus a lazily resolving Host.** Spec 003's engine resolves lazily. Spec 004 makes `Scope.DEFAULT` registrations eager at `start()`. So criteria 6.11, 15.6, 16.5 and 19.3 hold when the member is composed into an Application, not from a bare Host. Admission is also now **asynchronous**, because it resolves secrets, so the Driver factories must be async and spec 004's Startup Sequence must await them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                      | Drivers declare `Scope.DEFAULT` with async factories; admission runs in the Startup Sequence; a rejection is a `StartupFailedError`. If spec 013/004 do not await an async factory, admission moves to the module's startup hook, before any lifecycle hook.                                                                                                                                                                                                                                                                                                                                                                                                                        | `architecture-guardian`, against specs 004 and 013               |
| 4   | **Is `2 ** 32` the right default Encryption Budget, and is a per-process counter the right denominator?** The primary text for the AES-GCM random-nonce limit was not read. The counter resets on restart.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No                                                                                                      | `2 ** 32` per Key Ring Entry, per instance, per process. A lifetime bound is a smaller `encryptionBudget` plus scheduled rotation. The gate is tested with a budget of one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The repository owner, with `architecture-guardian`               |
| 5   | **Criterion 8.6 calls 5.5's the "one Decryption Failure that carries a cause", and criterion 3.5 requires a second** (the recorded Envelope Version).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | No                                                                                                      | Three outcomes: the Constant Failure, `UnknownKeyIdentifierError`, `UnknownEnvelopeVersionError`. Both exceptions are Pre-Key Phase facts the envelope already publishes in the clear.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `spec-author`, at the next `requirements.md` revision            |
| 6   | **`requirements.md` cites rules this repository does not have**: `.agents/rules/not-built-yet.md` and `.agents/rules/module-boundary.md` are in the user's global `~/.claude/rules/`, not in `.agents/rules/`. The hashing requirements' own Assumption 10 records the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                      | Criteria 10.7, 10.8, 18.10 and 21.5 are checkable without the files; this design's Applicable Standards cites neither.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `docs-governance`, or `spec-author` at the next revision         |
| 7   | **Does `SE1` ever need binary Plaintexts?** Payload Bytes are UTF-8 of JSON.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                      | JSON only; a Payload Kind byte is an `SE2` change, additive by the migration procedure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `package-steward`, at the first binary consumer                  |
| 8   | **`packages/os/cache` has no `manifest.json`**, so it does not satisfy spec 014 criterion 10.3, which criteria 10.3 and 21.1 inherit here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No                                                                                                      | This member ships `manifest.json`; the cache member's gap is reported, not copied.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `package-steward`                                                |
| 9   | **Should `ImplementationFailureError` and `SecretSourceFailedError` attach the raised value as `cause`?** A third party's message is not bounded by this member, and criteria 7.3 and 17.1 are absolute.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No                                                                                                      | No `cause`; the constructor name only. Attaching one would extend Properties 40 and 88 to the cause chain.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `code-reviewer` with `architecture-guardian`                     |
| 10  | **Is the Pepper Envelope the right place for the Pepper Identifier?** It adds a format this member owns and two Digest shapes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | No                                                                                                      | `$sh1$<Secret Name>$<algorithm encoding>`, written only where a Pepper contributed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | The repository owner, with `architecture-guardian`               |
| 11  | **Is argon2's `parallelism` part of the Work Vector?**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No                                                                                                      | Excluded; a `p`-only difference is not outdated. Including it is a one-line change to the Work Vector table and Property 64's model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `architecture-guardian`, or the repository owner                 |
| 12  | **Four readings of the hashing criteria** (carried from the former 018 design, renumbered).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | No                                                                                                      | (a) 18.11 read as "no exported Hasher base class", since `CryptoError` subclasses and the three Hasher classes are exported and no Hasher extends anything. (b) 13.4 (unparseable, which throws) is distinguished from 14.5 (parsed with a missing field, which is outdated). (c) An over-length Plaintext at verification returns a mismatch. (d) `outdated` is present on both arms of `VerificationResult`.                                                                                                                                                                                                                                                                      | The requirements owner                                           |
| 13  | **Does the shared `SecretSource` brush criterion 17.5?** The former 018 port returned an HMAC output, so a Pepper never crossed the boundary. Criterion 23.1 now requires one port for Data Keys and Peppers, and a Data Key must be importable, so the port returns the secret's text. `./testing`'s memory Secret Source is a published operation that returns a value it was given.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No                                                                                                      | 17.5 is read as governing `./hashing`'s published operations. The port is an inbound dependency the Composition Author implements; the Shared Core imports the value into a non-extractable `CryptoKey` and zeroes the bytes in the same call; no operation of `./hashing` returns a Pepper; `./testing` is outside the Hashing Package.                                                                                                                                                                                                                                                                                                                                            | `code-reviewer`                                                  |
| 14  | **Consolidation defects in `requirements.md`** (recorded, not edited). (a) 6.1 says a Data Key comes "from the Driver Configuration", and 23.1 says "through the Secret Source". (b) 9.7, 10.5 and 18.7 say "root entry point" / `"."`, but ADR-0055 makes `"."` the Shared Core. (c) 21.1 cites "spec 014 Requirement 21", and Requirement 18's preamble cites "spec 013 criteria 18.1–18.7" and "spec 014 Requirement 17". The former-018 text read "spec 014 Requirement 10", "spec 013 criteria 7.1–7.7" and "spec 014 Requirement 6", so the +11 renumbering was applied to external references it should not have touched. (d) The hashing Glossary's "Hashing Package … published as `@stackra/hashing`", the encryption Glossary's "directory name is Assumption 2's open question", and the encryption Introduction's "hashing is out of scope … revive as its own spec" are all superseded by the consolidation. (e) "Host" is defined twice, as spec 003's term and as spec 004's. (f) The hashing "Measurable success" list still uses old numbers (2.5, 3.2, 3.3, 6.1). (g) 11.4 "no external runtime dependency" sits beside the member's optional peer. | No                                                                                                      | (a) The Driver Configuration names the Data Key by Secret Name, and the value arrives through the Secret Source. (b) Each capability's root entry point is its own subpath. (c) The design is built against spec 014 Requirement 10, spec 013 criteria 7.1–7.7, and spec 014 Requirement 6. (d) The consolidation Glossary governs. (e) Spec 004's Host, since admission runs in its Startup Sequence. (f) The intended criteria are 13.5, 14.2 with 14.3, and 17.1. (g) 11.4 is satisfied by `./encryption`'s module closure: `bcryptjs` is a peer that encryption never imports.                                                                                                  | `spec-author`, at the next `requirements.md` revision            |
| 15  | **ADR-0055 lists no `./encryption/keyed` and no `./testing` entry.** Criterion 9.8 forbids the encryption root from registering an implementation, so the bindings need a subpath, and `./encryption/keyed` mirrors `./hashing/keyed`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No                                                                                                      | Both entries are added, each with its own flat key and Entry Source File per Decision 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `architecture-guardian` (an ADR-0055 amendment, or a note in it) |
| 16  | **The default Key Table records a bcrypt Key Entry (18.2), and 19.3 fails Host construction when its implementation is absent**, so `bcryptjs` is effectively required by any composition using `./hashing/keyed`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | No                                                                                                      | Accepted. `bcryptjs` stays optional for `"."`, `./encryption*`, `./hashing`, `./hashing/argon2`, `./hashing/scrypt` and non-keyed use. The alternative is to record bcrypt as a Key Contribution from `./hashing/bcrypt` rather than in the Key Table, which changes 18.2's reading.                                                                                                                                                                                                                                                                                                                                                                                                | The repository owner                                             |
| 17  | **`node:crypto.argon2` is documented as experimental and needs Node ≥ 24.7, and `mise.toml` pins only `node = "24"`.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No                                                                                                      | The Argon2 Hasher uses it; the Availability Probe turns an older Node into a Host-construction failure (19.3); `package.json` declares `engines.node` `>=24.7`. If the API changes shape before it stabilises, `argon2-derive.ts` is the one file that moves.                                                                                                                                                                                                                                                                                                                                                                                                                       | `dependency-steward`, with `mise.toml`'s owner                   |
| 18  | **`constantTimeEqual` is written in TypeScript rather than binding `timingSafeEqual`**, so that the Shared Core stays portable for `./encryption`. The former 018 design rejected a hand-written comparison.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                      | Portable XOR-OR accumulation with a length precondition. The alternative is a Node-only `constantTimeEqual` under `src/hashing/` over `timingSafeEqual`, which would move the one comparison out of the Shared Core and contradict 23.2's "one … that the Shared Core implements".                                                                                                                                                                                                                                                                                                                                                                                                  | `architecture-guardian`, with a security reviewer                |
| 19  | **Per-capability error-code prefixes under one `CryptoError` root**, versus a single `STACKRA_CRYPTO_*` prefix following the one-prefix-per-member pattern.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | No                                                                                                      | Per-capability prefixes (Error Handling states why).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `package-steward`                                                |
