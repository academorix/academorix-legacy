# Requirements Document — `@stackra/crypto` (spec 020)

> **Consolidated 2026-09-25 by the repository owner.** Spec 020 (encryption) and the former spec
> 018 (hashing) are one member, `packages/os/crypto` (`@stackra/crypto`), ADR-0007's existing
> `crypto` member. The roadmap's spec 020 row already said it "absorbs the reference's
> `encryption` and `hashing`"; ADR-0055 records the decision. Requirements 1–11 are the former
> spec 020, unchanged. Requirements 12–22 are the former spec 018, renumbered by +11 (018's
> `N.M` is now `(N+11).M`). Requirement 23 is new: the shared core. `018-hashing-capability`
> is deleted, and its history is in git. See Amendment 1 at the end.

## Intake

**Normalized problem statement.** This repository has no way to hold a value in a form that survives being read by whoever can read the store it sits in. Code that needs one has to reach for `node:crypto` at the call site, choose a mode, generate a nonce, decide where the key comes from and invent a way to keep old records readable after that key changes — five decisions a call site is the wrong place to make, and four of which the reference implementation got wrong in at least one of its two code paths.

**Risk class: critical.** Two of the class's triggers apply, and each independently:

- **Credentials.** The capability's input is key material. A defect that logs it, returns it from a published operation, or admits a weak value in place of it is not a bug that degrades a feature — it retroactively removes the protection from every record already written.
- **An externally visible contract.** Ciphertext outlives the process that wrote it. Once a Ciphertext Envelope is recorded in a database, an envelope-format change is a migration of every row, and a change that makes an old envelope unreadable is unrecoverable data loss with no error at write time. The format is therefore a published contract from the first record written, not an implementation detail.

Two further considerations that do **not** lower the class: the member ships no network driver, and it holds no personal data of its own. Neither bears on either trigger above.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run, and every claim under Current behaviour below carries a Sources row, per `spec-new` Step 3's depth table for the critical class. No step is skipped for size: the smallest diff in this member is a change to how a key is admitted.

## Discovery

### Current behaviour

**Nothing in this repository encrypts anything.** `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`. No member provides an encryption capability, no member consumes one, and no member declares a secret — `.agents/rules/secrets.md` records that every member's own header says `Secrets: None`.

**The member this spec describes does not exist under either of its two candidate names.** There is no `packages/os/encryption` and no `packages/os/crypto`. ADR-0007's Wave 3 table names a member `crypto`, owning "Cryptography"; it names neither `encryption` nor `hashing`. `apps/academorix/docs/src/plans/os-package-roadmap.mdx` records that mapping as the plan's inference rather than an ADR's ruling, and says spec 020 "should confirm it before building". Assumption 2 confirms it for the encryption half and leaves the member-name question to `spec-design`.

**`defineKeyed` does not exist.** `packages/os/container/src/` holds `decorators`, `deferred`, `definition`, `engine`, `errors`, `identity`, `interception` and `structure`. There is no `keyed/` directory, and `packages/os/container/src/index.ts` publishes `defineToken`, `Scope`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider` and the definition types, with no keying verb and no `contributeKeys`. Spec 013 owns both and is unimplemented. Assumption 1 records which requirements below depend on it.

**The reference implementation is a working package, and it was read in full for this document.** `/Users/akouta/Projects/old/!New Folder With Items/encryption` is a NestJS module publishing an `EncryptionService`, an `EncryptionFactory`, a `drivers/` directory with an abstract `BaseEncryptionDriver` and two concrete drivers, an `@Encrypted()` property decorator, three error classes and a `key:generate` console command.

**What its factory actually does, since ADR-0038 names it one of three packages that rebuilt the resolution by hand.** `EncryptionFactory` (`src/services/encryption-factory.service.ts`) holds a `Map<string, (key, cipher) => IEncryptionDriver>` populated at run time by a public `register(cipher, factory)` method, and resolves in three ordered steps inside `createDriverForCipher`: consult the mutable map; otherwise `cipher.includes('gcm')` → `new AesGcmDriver(key, cipher)`; otherwise `cipher.includes('cbc')` → `new AesCbcDriver(key, cipher)`; otherwise throw. So it is the manager base class's three properties reproduced without the base class — dispatch on an unvalidated string, construction with `new` and therefore no injected dependency, and an `extend`-shaped mutable registry that a later caller can overwrite after the Host is built. The one thing it does _not_ reproduce is `create{Name}Driver` string-concatenated method lookup; it substitutes substring matching, which is weaker still: `"aes-256-gcm-siv"`, `"gcmsomething"` and `"not-gcm"` each resolve to the GCM driver.

**Two independent implementations of the same capability ship in one package, and their outputs are not interchangeable.** `EncryptionService` (`src/services/encryption.service.ts`) calls `node:crypto` directly (lines 271–345) and never uses a Driver; the `drivers/` tree is reachable only through `EncryptionFactory`. Their envelope shapes differ — the service records `{ iv, value, tag?, cipher }` (lines 276–281), the drivers record `{ iv, value, mac, tag }` (`src/drivers/base.driver.ts:83–92`) — so a record written by one is unreadable by the other, and the two disagree about how a configured key becomes bytes (below).

### Fourteen defects found in the reference, each closed by a criterion below

Each was read in the source at the line cited, not inferred. This table is the reason this spec is a rewrite rather than a transcription.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                             | Where                                                                   | Closed by                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| 1   | **The service's CBC path is unauthenticated.** `encryptCbc`/`decryptCbc` compute no MAC, set no tag and verify nothing. Ciphertext is malleable, and `IEncryptedPayload.tag` is optional so the shape permits it.                                                                                                                                                                  | `encryption.service.ts:317–345`                                         | 1.3, 9.1                                     |
| 2   | **The payload chooses its own algorithm.** `tryDecrypt` reads `parsed.cipher ?? this.cipher` from the attacker-supplied envelope and dispatches on it. Combined with defect 1, a GCM envelope is downgraded to the unauthenticated CBC path by editing one JSON field.                                                                                                             | `encryption.service.ts:253–258`                                         | 3.2, 3.4                                     |
| 3   | **The algorithm and key-selection fields sit outside the authenticator.** Even on the GCM path, `cipher` and `iv` are JSON fields the auth tag does not cover.                                                                                                                                                                                                                     | `encryption.service.ts:276–281`                                         | 3.3                                          |
| 4   | **A short key is silently zero-padded to full length.** `resolveKey` allocates a buffer of the required length and copies whatever it was given; `validateKey` then compares that buffer's length to the requirement and can therefore never fail. A one-byte key becomes a 32-byte key.                                                                                           | `aes-gcm.driver.ts:202–232`, `aes-cbc.driver.ts:223–255`                | 6.2, 6.3                                     |
| 5   | **A key of the wrong length is silently replaced by a single unsalted SHA-256 of itself.** The service's `deriveKey` returns `sha256(rawKey)` for anything that is not exactly 32 base64 bytes — no salt, no iteration count, no length check on the input.                                                                                                                        | `encryption.service.ts:353–362`                                         | 6.2, 6.3, 6.4                                |
| 6   | **The two key paths disagree, so one configured string produces two different keys.** Defect 4 zero-pads; defect 5 hashes. A record written through `EncryptionService` is undecryptable through `AesGcmDriver` with the same configuration, and the failure is reported as a decryption failure.                                                                                  | `encryption.service.ts:353` vs `aes-gcm.driver.ts:202`                  | 6.2, 9.4                                     |
| 7   | **The empty string is a valid configured key.** `DEFAULT_ENCRYPTION_CONFIG.key = ''` and defect 5 turns it into `sha256("")` — a publicly known constant. `EncryptionService`'s constructor performs no emptiness check; only `EncryptionFactory.createDriver` does.                                                                                                               | `defaults.constant.ts:14–18`, `encryption.service.ts:81–85`             | 6.5                                          |
| 8   | **Key rotation is trial decryption with no key identity.** `decryptRaw` loops over every previous key calling `tryDecrypt`, which swallows the error and returns `null`. Under the unauthenticated CBC path a wrong key whose padding happens to validate returns silent garbage rather than an error.                                                                             | `encryption.service.ts:217–262`                                         | 5.1, 5.2, 5.4                                |
| 9   | **A mistyped rotation key is discarded silently.** `createPreviousKeyDrivers` wraps each previous key in `try { … } catch { /* Skip invalid previous keys silently */ }`, so a key that fails to construct a driver removes a generation of records from reach with no diagnostic.                                                                                                 | `encryption-factory.service.ts:76–84`                                   | 5.6, 6.3                                     |
| 10  | **The Port Type exposes key material.** `IEncryptionDriver.getKey(): string` is declared on the contract, so every implementation must publish the key, and `EncryptionService.generateKey()` returns a `Buffer` of fresh key material from a published method.                                                                                                                    | `encryption-driver.interface.ts:54–59`, `encryption.service.ts:182–186` | 7.1, 7.2, 7.6                                |
| 11  | **A decryption failure is distinguishable from a deserialization failure on an unauthenticated path.** `tryDecrypt` returning `null` for every key yields "unable to decrypt with any available key", while a decryption that succeeded but produced non-JSON yields "Failed to deserialize decrypted value" — two observable outcomes separated by whether the padding validated. | `encryption.service.ts:126–134`, `:241`                                 | 8.1, 8.2, 8.4                                |
| 12  | **A decryption error interpolates the underlying library's message.** `AES-CBC decryption failed: ${error.message}` forwards whatever OpenSSL reported into the diagnostic.                                                                                                                                                                                                        | `aes-cbc.driver.ts:181`                                                 | 8.5                                          |
| 13  | **The HMAC key is the encryption key.** `computeMac` calls `createHmac('sha256', this.key)` with the same buffer used for AES, and the MAC covers the IV and ciphertext but not the algorithm identifier.                                                                                                                                                                          | `aes-cbc.driver.ts:192–197`                                             | Out of scope — CBC is not shipped; see 9.1   |
| 14  | **The key-generation command prints key material and lies about what it did.** `key:generate` renders `APP_KEY=base64:${key}` into a box on stdout, tells the operator to paste it into `.env`, and under `--force` reports "Key written to .env file" beside a comment reading `// In production: write to .env file` — no write is performed.                                    | `key-generate.command.ts:48–74`                                         | Out of scope — see Out of scope, third entry |

Two observations worth stating beside the table, because neither is a single line of code.

**Nothing here was ever tested.** `__tests__/unit/example.test.ts` and `__tests__/feature/example.test.ts` are four lines each, asserting `expect(true).toBe(true)`. Fourteen defects in a cryptographic package with zero crypto tests is not a coincidence; Requirement 11 is written against it.

**Defect 4 is the ADR-0038 diagnosis in a second form.** `validateKey` exists, is called, and cannot fail, because the function that runs immediately before it guarantees the condition it checks. A gate that cannot fail reads in review exactly like a gate that works — the same property `.agents/rules/concurrent-sessions.md` records for a precondition written in prose above a command.

### Repository topology

- **`packages/os/encryption/`** (or `packages/os/crypto/` — Assumption 2) — this member, scope `@stackra/*`, tag `tier:lib`, archetype `platform`. Does not exist yet; `pnpm scaffold packages/ts-platform <name> --root=packages/os` is the creation path `.agents/rules/workspace-layout.md` names.
- `packages/os/container/` — publishes the definition verbs this member composes with, and will publish `defineKeyed`.
- `packages/os/contracts/` — subject-grouped: `container`, `di`, `diagnostics`, `discovery`, `lifecycle`, `token`. There is no cryptography subject, and criterion 9.3 keeps it that way per ADR-0035.
- `packages/os/cache/` — the worked sibling. Spec 014 is this member's structural precedent and this document cites it rather than restating it.
- `apps/academorix/docs/src/plans/driver-packages.mdx` — the structure this member is an instance of.
- `apps/academorix/docs/src/adr/` — ADR-0007's Wave 3 table is the line Assumption 2 concerns.

### Dependencies

- **`@stackra/container`**, workspace member — publishes `defineToken`, `Scope`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider` and the definition types today. `defineKeyed` and `contributeKeys` are absent; Assumption 1 records the consequence.
- **`node:crypto`**, the Node standard library — supplies authenticated encryption and a cryptographic random source. It is not a package, carries no version and needs no catalog entry, which is why criterion 10.2's catalog rule has nothing to bind for this member.
- **No external runtime dependency is required.** `.agents/rules/versions.md` requires a catalog entry for any JavaScript dependency version, and requires that an entry not be invented for a single speculative consumer; criterion 11.4 keeps the dependency count at zero so neither question arises. A library would only become necessary for an algorithm Node does not ship, which Out of scope excludes.
- **No secret is declared by this member.** `.agents/rules/secrets.md` records that no service in this repository declares an application secret today and that `/services/<name>` in the Infisical layout has no consumer yet. Requirement 7 keeps it that way: the Data Key arrives as configuration from the Composition Author, and this member reads nothing.

### Ownership

- `package-steward` — the member's layout, manifest, barrels and export subpaths (Requirement 10).
- `architecture-guardian` — the ADR-0035 placement in criterion 9.3, the ADR-0037 Decision 5 root-export rule in criterion 9.7, and the ADR-0007 member-name question in Assumption 2.
- `test-engineer` — Requirement 11, and specifically the byte-flip and nonce-repetition suites that defect 4 and defect 8 show the reference never had.
- `code-reviewer` and `docs-governance` — the secrets discipline in Requirement 7, which is a review obligation as much as a gate.
- The repository owner — the scope decisions under Out of scope, and Assumptions 2, 4 and 7.

### Constraints

- **ADR-0038 and its Amendment 1** — driver resolution is a keyed binding, not a base class and not a hand-rolled factory; the Port Type is named for the capability rather than for the role one side plays.
- **Spec 013** — owns `defineKeyed`, the Key Table and the vocabulary criteria 7.1–7.7 fix. Criteria 9.1–9.6 below are this member's instance of it and restate none of it.
- **Spec 014** — the worked sibling for a driver package's shape. Its Requirements 6 and 10 are the pattern criteria 9.x and 10.x follow.
- **ADR-0036** — the `platform` archetype: `core/` plus ecosystem entry points, never `presentation/`.
- **ADR-0037 Decision 5** — the root export binds nothing; a runtime adapter imports core rather than repeating it.
- **ADR-0035** — a type belongs to the package that owns it; two packages importing one type is not a boundary.
- **ADR-0007** — the `packages/os/*` member list, and the `crypto` line Assumption 2 addresses.
- **`.agents/rules/secrets.md`** — the hardest constraint on this document. No key value is written into a file, test, fixture, log or message, and reading a value is not an agent's job. Every criterion below is stated over abstract key material for that reason, and Assumption 6 records the one place where that made a criterion weaker than it would otherwise be.
- **`.agents/rules/not-built-yet.md`** — no Nest.js layer. The reference's `nest-encryption.module.ts`, `@nestjs/common` peer dependency and `@IInjectable()`/`@Inject()` decorators are dropped; `@stackra/container` supplies the DI vocabulary.
- **`.agents/rules/module-boundary.md`** — a `@stackra/*` package that hard-codes a product or brand value is a finding. Criterion 10.7 gates it.
- **`.agents/rules/versions.md`**, **`.agents/rules/task-vocabulary.md`**, **`.agents/rules/workspace-layout.md`**.

### Sources

| Source                                                                       | Fact it established                                                                                                                                      |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                            | Ten members; neither `encryption` nor `crypto` among them                                                                                                |
| `ls packages/os/container/src/`                                              | No `keyed/` directory                                                                                                                                    |
| `packages/os/container/src/index.ts`                                         | The verbs published today; `defineKeyed` and `contributeKeys` absent                                                                                     |
| `ls packages/os/contracts/src/`                                              | Six subjects, none cryptographic                                                                                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md:98`                             | Wave 3 names `crypto`, owning "Cryptography"; `encryption` and `hashing` are not listed                                                                  |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md:21` | `encryption` is named as one of the three that hand-rolled the resolution, "the strongest evidence" for the decision                                     |
| `apps/academorix/docs/src/adr/0038-…​.md:238`                                           | Amendment 1: the Port Type is named for the capability — `Cache`, `Filesystem`, `RateLimiter`                                                            |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`, Decision 5        | The root export binds nothing; a runtime adapter imports core                                                                                            |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:205`                             | On disk, `encryption` "has `drivers/` and an `EncryptionFactory`; no manager class, no loader"                                                           |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:216`                             | The `encryption` → `crypto` mapping is the plan's inference, and spec 020 is asked to confirm it                                                         |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:235`                             | Spec 020 absorbs the reference's `encryption` and `hashing`; `encryption` is "a factory the keyed binding replaces"                                      |
| `.agents/specs/013-keyed-provider-resolution/requirements.md`, Requirement 7 | Criteria 7.1–7.7: the word `drivers`, and the Port Type naming rule with its gate                                                                        |
| `.agents/specs/014-cache-capability/requirements.md`                         | The driver-package requirement shape this document follows; Requirements 6 and 10                                                                        |
| `.agents/rules/secrets.md`                                                   | No member declares an application secret today; `/services/<name>` has no consumer; no in-repo secret-loading convention is to be invented speculatively |
| `.agents/rules/versions.md`                                                  | A catalog entry is not invented for a single speculative consumer                                                                                        |
| Reference `src/services/encryption-factory.service.ts:44,95–127`             | The mutable `Map` registry, `register()`, and substring dispatch on `gcm`/`cbc`                                                                          |
| Reference `src/services/encryption.service.ts:271–345`                       | A second, independent crypto implementation that never touches `drivers/`                                                                                |
| Reference `src/services/encryption.service.ts:317–345`                       | The CBC path computes and verifies no authenticator                                                                                                      |
| Reference `src/services/encryption.service.ts:253`                           | `parsed.cipher ?? this.cipher` — the envelope selects the algorithm                                                                                      |
| Reference `src/services/encryption.service.ts:276–281`                       | `cipher` and `iv` are envelope fields outside the auth tag                                                                                               |
| Reference `src/services/encryption.service.ts:353–362`                       | `deriveKey` falls back to a single unsalted `sha256`                                                                                                     |
| Reference `src/services/encryption.service.ts:217–262`                       | Rotation is trial decryption; `tryDecrypt` returns `null` on failure                                                                                     |
| Reference `src/services/encryption.service.ts:182–186`                       | `generateKey()` returns a `Buffer` of key material from a published method                                                                               |
| Reference `src/drivers/aes-gcm.driver.ts:144`                                | The nonce is 12 bytes from `randomBytes` per encryption — the one thing the reference gets right                                                         |
| Reference `src/drivers/aes-gcm.driver.ts:202–232`                            | `resolveKey` zero-pads; `validateKey` compares the padded length and cannot fail                                                                         |
| Reference `src/drivers/aes-cbc.driver.ts:181`                                | The underlying library's error message is interpolated into the diagnostic                                                                               |
| Reference `src/drivers/aes-cbc.driver.ts:192–197`                            | The HMAC key is the AES key; the MAC covers IV and ciphertext only                                                                                       |
| Reference `src/drivers/base.driver.ts:83–92`                                 | The drivers' envelope shape `{ iv, value, mac, tag }`, base64 of JSON                                                                                    |
| Reference `src/interfaces/encryption-driver.interface.ts:54–59`              | `getKey(): string` is on the Port Type                                                                                                                   |
| Reference `src/constants/defaults.constant.ts:14–18`                         | `key: ''` is the default configured key                                                                                                                  |
| Reference `config/encryption.config.ts:30`                                   | The key is read from `process.env.APP_KEY` inside the package                                                                                            |
| Reference `src/commands/key-generate.command.ts:48–74`                       | The command prints key material to stdout and reports a write it does not perform                                                                        |
| `wc -l __tests__/*/*.ts` in the reference                                    | Eight lines of tests in total, both `expect(true).toBe(true)`                                                                                            |

### Discovery — hashing (former spec 018)


Every claim under **Current behaviour** carries a Sources row, as the critical class requires.

### Current behaviour

**Nothing in this repository hashes a credential.** `packages/os/` contains `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`. There is no `hashing` member, no `crypto` member, and no member that consumes either.

**ADR-0007's authoritative member list names no `hashing` member.** Its Wave 3 table names `crypto` — "Cryptography" — among nine security and identity primitives, and the word "hashing" does not appear in the document. ADR-0038's own table, by contrast, names `hashing` as one of the seven packages that extend `Manager<T>`. Two governing documents therefore disagree about whether this capability is its own member or part of `crypto`, and nothing in the tree resolves it, because neither member exists. This is a finding, not a formatting difference: it decides where the code lands, and it is recorded here rather than assumed away. Assumption 2 records how this spec proceeds.

**The container publishes no keyed binding.** `packages/os/container/src/` contains `decorators`, `deferred`, `definition`, `engine`, `errors`, `identity`, `interception` and `structure`. There is no `keyed/` directory. `defineKeyed` appears in the tree only inside two doc comments that describe it as one of the definition verbs; no implementation and no `contributeKeys` exist. Spec 013 owns both and is unimplemented.

**The reference implementation is a complete, non-compiling Nest package.** `/Users/akouta/Projects/old/!New Folder With Items/hashing` was read in full for this document — every file under `src/`, plus its manifest, its package manifest and its two placeholder tests. Its shape: a `drivers/` directory holding an abstract `BaseHashingDriver` and three concrete hashers; a `HashManager extends Manager<IHasher>` resolving one active driver at a time through `create{Name}Driver()` string dispatch; a `HashingModule` with `forRoot`/`forRootAsync`; an `@InjectHashing()` decorator wrapping Nest's `Inject`; and two utilities, `timingSafeCompare` and `analyzeHash`, both published from the package root. Its only two tests assert `true`.

### Eighteen defects found in the reference, each of which a criterion below closes

Each was read in the source at the cited line, not inferred. They are grouped by the four questions this spec was asked to answer, then by everything else.

**Is verification constant-time, and is a mismatch distinguishable from a failure?**

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                 | Where                                                                                            | Closed by     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------- |
| 1   | **The three drivers disagree about what a malformed stored value means.** `BcryptHasher.check` throws `HashingError` on any failure; `Argon2Hasher.check` throws; `ScryptHasher.check` returns `false` both when the stored value fails to parse and when the derivation throws. Under scrypt, "this credential is wrong" and "this hasher is broken" are the same answer to a caller. | `bcrypt.driver.ts:72-78`, `argon2.driver.ts:87-95`, `scrypt.driver.ts:121-138`                   | 2.4, 2.5      |
| 2   | **No driver validates its inputs before handing them to the algorithm.** There is no guard on an empty stored value, an empty submitted value, or a non-string, at any of the three `check` entry points.                                                                                                                                                                              | `bcrypt.driver.ts:72`, `argon2.driver.ts:87`, `scrypt.driver.ts:121`                             | 1.7, 2.4      |
| 3   | **The package's one published constant-time comparison is documented with a credential-path example that can never be true.** Its `@example` reads `const isValid = timingSafeCompare(userInput, storedHash)` — a plaintext against a stored hash. It is exported from the package root, so the wrong pattern is the first one a reader finds.                                         | `timing-safe-compare.util.ts:27-28`, `index.ts:61`                                               | 6.6           |
| 4   | **That comparison's unequal-length branch allocates two buffers sized by the inputs, runs a comparison whose result it discards, and returns `false`.** The discarded comparison buys nothing the early return did not already leak, and the allocation is itself length-dependent.                                                                                                    | `timing-safe-compare.util.ts:35-47`                                                              | 2.3           |
| 5   | **No shipped driver uses the base class's constant-time helper, and no shipped driver extends the base class.** `BcryptHasher`, `Argon2Hasher` and `ScryptHasher` each `implements IHasher` directly. `BaseHashingDriver.timingSafeCompare`, `hashInfo` and `isHashed` are unreachable from every driver the package ships, while the base class is exported from the root.            | `base.driver.ts:41,104,123`, `bcrypt.driver.ts:36`, `argon2.driver.ts:33`, `scrypt.driver.ts:54` | Requirement 18 |

**Does a rehash-on-outdated-parameters path exist?**

| #   | Defect                                                                                                                                                                                                                                                                                                          | Where                                                       | Closed by |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------- |
| 6   | **No operation reports "verified, and the stored value is outdated".** `needsRehash` exists on each driver and on the manager, but nothing composes it with verification, so the upgrade-on-login pattern is two calls a caller must remember to write and nothing fails when the caller forgets.               | `hash-manager.service.ts:87-99`                             | 3.1–3.3   |
| 7   | **Bcrypt rehashes downward.** `needsRehash` returns `hashRounds !== desiredRounds`. Lowering the configured cost therefore reports every stronger existing hash as needing a rehash, and the rehash writes a weaker one.                                                                                        | `bcrypt.driver.ts:90-95`                                    | 3.3       |
| 8   | **Argon2 reports an unreadable stored value as up to date.** `needsRehash` compares against `this.info(hash)`, and `info` initialises each parameter from the **configured** value before parsing, so a stored value whose parameters cannot be read compares equal to the configuration and is never rehashed. | `argon2.driver.ts:107-119`, `argon2.driver.ts:138-148`      | 3.5, 9.5  |
| 9   | **Scrypt answers the same question the opposite way.** An unparseable stored value returns `true`. Two drivers, one method name, inverted failure directions.                                                                                                                                                   | `scrypt.driver.ts:155-158`                                  | 3.5       |
| 10  | **The manager drops the parameter the drivers accept.** `HashManager.needsRehash(hash)` takes one argument and forwards one; the driver signature takes `(hash, options?)`. The override path is unreachable through the published surface.                                                                     | `hash-manager.service.ts:97-99` against `base.driver.ts:71` | 3.6       |
| 11  | **Nothing rehashes across algorithms.** Each driver's `needsRehash` compares parameters within its own format. A stored bcrypt value verified by a configuration whose default is argon2 has no path to becoming an argon2 value.                                                                               | all three `needsRehash` implementations                     | 3.4, 8.6  |

**Are cost parameters configurable and validated?**

| #   | Defect                                                                                                                                                                                                                                                                                                                                                   | Where                                                                                                    | Closed by    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------ |
| 12  | **Every cost parameter is read with an unchecked cast and a nullish default.** A configuration supplying `"12"`, `0`, `-1` or `NaN` reaches the algorithm unexamined, and scrypt's `N` is not checked for being a power of two — a constraint the algorithm imposes and enforces only by throwing at hash time.                                          | `bcrypt.driver.ts:44`, `argon2.driver.ts:47-49`, `scrypt.driver.ts:71-74`                                | 4.4–4.6, 4.9 |
| 13  | **Every operation accepts a per-call cost override.** `make(value, options)` lets any call site pass a weaker cost than the configuration declares; because the cost is recorded in the produced value, `needsRehash` then reports that value as outdated forever and nothing corrects it.                                                               | `bcrypt.driver.ts:54-55`, `argon2.driver.ts:60-65`, `scrypt.driver.ts:87-91`                             | 4.7, 4.8     |
| 14  | **Four of the five default constants are exported by two barrels and defined by none, and the package does not compile.** `hashing.constant.ts` defines `DEFAULT_BCRYPT_ROUNDS` and stops; `constants/index.ts` re-exports four scrypt defaults from it; `scrypt.driver.ts` imports all four. Argon2's defaults are inline literals with no name at all. | `hashing.constant.ts:25`, `constants/index.ts:12-15`, `scrypt.driver.ts:14-19`, `argon2.driver.ts:47-49` | 4.2, 4.3     |
| 15  | **A second compile failure in the same package.** `types/index.ts` is the single line `// No exports`, while the root re-exports `IHashInfo` from `./types` and two modules import from `../types`. The interface itself lives in `interfaces/`.                                                                                                         | `types/index.ts:1`, `index.ts:38`, `base.driver.ts:11`, `hash-analyzer.util.ts:8`                        | 11.1         |

**Does anything log or return a plaintext, a hash, a salt or a pepper?**

| #   | Defect                                                                                                                                                                                                                                                                                                                                                               | Where                                                                                | Closed by     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------- |
| 16  | **No module writes to a log, and no operation returns a secret — but nothing constrains the diagnostics.** Three error messages are built by interpolating the underlying library's message, which the package neither produces nor bounds, and `HashingError` carries no code, so a caller distinguishing "argon2 absent" from "hashing failed" must match on text. | `bcrypt.driver.ts:61,76`, `argon2.driver.ts:75,93,169-172`, `hashing.error.ts:26-34` | 6.1–6.3       |
| 17  | **There is no Pepper.** Nothing in the reference combines a process-held secret with the submitted value, so a store compromise yields everything an offline attack needs.                                                                                                                                                                                           | absent from every driver's `make`                                                    | Requirement 16 |
| 18  | **The optional native dependency is resolved at the moment a credential is hashed.** `Argon2Hasher` dynamically imports `argon2` inside `make` and `check`; a missing native binding is therefore discovered on the first login of a deployment rather than at startup.                                                                                              | `argon2.driver.ts:61,88,165-174`                                                     | 8.3           |

Two further findings are structural rather than behavioural, and each is a decision this repository has already taken:

- **The Port Type lives in another package.** `import type { IHasher } from '@stackra/contracts'` appears in all four driver files. ADR-0035 answers this directly, and `IHasher` is one of the eleven spellings ADR-0038 Amendment 1 remedies. Closed by 7.3 and 7.4.
- **The package is a Nest module.** `hashing.module.ts` imports `@nestjs/common`; the decorator wraps Nest's `Inject`; the package manifest declares `@nestjs/common` and `@nestjs/core` as peers. Closed by 7.9, and by dropping the entry point outright — see **Out of scope**.

Defect 5 deserves naming twice. The reference invested an abstract base class in exactly the security-critical helper — a constant-time comparison — and then shipped three drivers that neither extend it nor call it. A safety mechanism that is present, exported, documented and unreachable is worse than an absent one, because a reviewer reading the package finds it and concludes the question was answered.

### Repository topology

- `packages/os/hashing/` — this member, scope `@stackra/hashing`, tag `tier:lib`, archetype `platform`. Does not exist; its creation is subject to Assumption 2's ADR-0007 question.
- `packages/os/container/` — publishes the definition verbs this member composes with; does not yet publish `defineKeyed`.
- `packages/os/contracts/` — where the reference's `IHasher` lived. Criterion 18.3 keeps the Port Type out of it.
- `packages/os/cache/` — the worked instance of the same driver structure; spec 014 is this document's shape reference.
- `pnpm-workspace.yaml` — the `catalog:` block criterion 21.2 requires an entry in, and the `allowBuilds` block criterion 21.3 flags without touching.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope` and the decorators **today**. `defineKeyed` and `contributeKeys` **do not exist**; spec 013 owns both. Assumption 1 records which requirements depend on them.
- `@stackra/contracts` publishes `Token`, `defineToken` and `Scope`, which `@stackra/container` re-exports.
- **No argon2 or bcrypt catalog entry exists.** `pnpm-workspace.yaml`'s catalogs name `@types/node`, `@cloudflare/workers-types`, the two MikroORM packages, `typescript`, `reflect-metadata`, `@types/react`, `@testing-library/react-native`, `awilix` and `@clack/prompts` in the default catalog, and nothing matching `argon`, `bcrypt` or `scrypt` anywhere in the file. Criterion 21.2 requires the entry; this document names no version, per `.agents/rules/versions.md`.
- **`allowBuilds` records five decisions and none is a hashing library** — `lefthook`, `keytar`, `sharp` and `puppeteer` approved, `@scarf/scarf` refused, each with a written reason. `.agents/rules/versions.md` calls these security approvals rather than routine config. A native-binding argon2 implementation raises the question; criterion 21.3 requires the question to be recorded and leaves the answer to a human.
- The scrypt algorithm needs no package outside the runtime's own library — the reference's scrypt driver imports `randomBytes`, `scrypt` and `timingSafeEqual` from `node:crypto` and nothing else.

### Ownership

| Thing                                                              | Owner                                                                   |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| The member's layout, barrels, archetype and export subpaths        | `package-steward`                                                       |
| The ADR-0035 placement in 7.3, the tier boundary, the no-Nest gate | `architecture-guardian`                                                 |
| The catalog entry (21.2) and the `allowBuilds` question (21.3)     | `dependency-steward` proposes; a human approves the `allowBuilds` entry |
| Requirement 22                                                     | `test-engineer`                                                         |
| Setting any Pepper value                                           | a human, per `.agents/rules/secrets.md`. No agent, ever.                |
| Whether `hashing` is an ADR-0007 member or part of `crypto`        | the repository owner — Assumption 2                                     |

### Constraints

- ADR-0038 and its Amendment 1 — `Manager` is not ported; driver resolution is a keyed binding; the Port Type is named for the capability.
- Spec 013 — owns `defineKeyed`, `contributeKeys`, the Key Table and criteria 18.1–18.7's vocabulary, including the fixed word `drivers` and the Port Type naming gate.
- Spec 014 — the worked instance of this structure. Requirement 21 below cites its Requirement 21 rather than restating it.
- ADR-0036 — the `platform` archetype: `core/` plus ecosystem entry points.
- ADR-0037 Decision 5 — "The root export binds nothing"; a runtime adapter imports core rather than repeating it.
- ADR-0035 — a type belongs to the package that owns it; two packages importing one type is not a boundary.
- ADR-0007 — the `packages/os/*` member list, which names `crypto` and not `hashing`.
- `.agents/rules/secrets.md` — a secret value never enters a file, test, fixture, log, comment or chat message; reading one is not an agent's job.
- `.agents/rules/versions.md` — every JS version lives in a catalog; `allowBuilds` entries are security approvals.
- `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`.
- `~/.claude/rules/not-built-yet.md` — no Nest layer. `~/.claude/rules/module-boundary.md` — a `@stackra/*` package hard-coding a product or brand value is a finding. **Both are global rules, not repository rules**: `.agents/rules/` contains `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md`, and neither file is among them. Spec 014 cites `.agents/rules/module-boundary.md`, which does not resolve. Recorded as Assumption 10.

### Sources

| Source                                                                                             | What it established                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ls packages/os/`                                                                                  | Ten members; no `hashing`, no `crypto`                                                                                                                                   |
| `ls packages/os/container/src/`                                                                    | No `keyed/` directory                                                                                                                                                    |
| `grep -rn "defineKeyed\|contributeKeys" packages/os/container/src/`                                | Two doc-comment mentions, no implementation; `contributeKeys` absent entirely                                                                                            |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` Wave 3 table, and a case-insensitive grep for "hash" | `crypto` is the named cryptography member; "hashing" does not appear in the document                                                                                     |
| `apps/academorix/docs/src/adr/0038-…md` Context table and Amendment 1 (lines 225–256)                         | `hashing` is one of the seven `Manager<T>` packages; the Port Type is named for the capability, not `IHasher`                                                            |
| `apps/academorix/docs/src/adr/0037-…md` Decision 5                                                            | "The root export binds nothing"; framework integrations register nothing                                                                                                 |
| `apps/academorix/docs/src/adr/0035-contract-packages.md:38-46`                                                | A type belongs to the package that owns it unless another independently released component needs it to communicate                                                       |
| `.agents/specs/013-keyed-provider-resolution/requirements.md` Requirement 18 and Glossary           | Criteria 18.1–18.7; the terms Driver, Key Entry, Key Table, Default Key, Keyed Token, Port Type, Key Contribution                                                          |
| `.agents/specs/014-cache-capability/requirements.md`                                               | The worked shape; Requirement 21's workspace-conformance criteria, cited by criterion 21.1                                                                               |
| `pnpm-workspace.yaml` `catalog:` block                                                             | No argon2, bcrypt or scrypt entry exists                                                                                                                                 |
| `pnpm-workspace.yaml` `allowBuilds:` block                                                         | Five entries, each with a written reason; no hashing library among them                                                                                                  |
| Reference `src/drivers/bcrypt.driver.ts`                                                           | Defects 1, 2, 7, 12, 13, 16; `implements IHasher` rather than extending the base class                                                                                   |
| Reference `src/drivers/argon2.driver.ts`                                                           | Defects 1, 2, 8, 12, 13, 16, 18; the inline default literals                                                                                                             |
| Reference `src/drivers/scrypt.driver.ts`                                                           | Defects 1, 2, 9, 12, 13; the four undefined constant imports; `node:crypto` is the only import                                                                           |
| Reference `src/drivers/base.driver.ts`                                                             | Defect 5; the four abstract methods; the Port Type imported from `@stackra/contracts`                                                                                    |
| Reference `src/services/hash-manager.service.ts`                                                   | Defects 6, 10; `extends Manager<IHasher>`; `create{Bcrypt,Argon2,Scrypt}Driver`; `getDefaultDriver()` reads `config.default`                                             |
| Reference `src/utils/timing-safe-compare.util.ts`                                                  | Defects 3, 4                                                                                                                                                             |
| Reference `src/utils/hash-analyzer.util.ts`                                                        | Two unrelated notions of validity — a hard-coded `hash.length >= 59` for bcrypt, a part count for the other two; `argon2i` and `argon2d` collapse to one algorithm value |
| Reference `src/hashing.module.ts`, `src/decorators/inject-hashing.decorator.ts`, `package.json`    | The Nest dependency: `@nestjs/common` imported, `Inject` wrapped, both Nest packages declared as peers                                                                   |
| Reference `src/constants/index.ts`, `src/types/index.ts`                                           | Defects 14 and 15 — the package does not compile                                                                                                                         |
| Reference `__tests__/unit/example.test.ts`, `__tests__/feature/example.test.ts`                    | Both tests assert `true`; nothing about hashing is verified                                                                                                              |

## Introduction

The Encryption Package gives a caller one way to turn a value into a form that stays unreadable and unmodifiable to whoever can read the store it is written to, one way to turn it back, and one way to change the key that protects it without making already-written records unreadable. It is the security tier's first member, and its output — the Ciphertext Envelope — is the longest-lived contract any member in this repository publishes: a record written today is read by a process running a version of this package that has not been written yet.

The problem it solves is not "we need AES". Node ships AES. The problem is that the five decisions around AES — which construction, where the nonce comes from, how a key is admitted, what the envelope records, and what happens on the day the key changes — are each individually easy to get wrong in a way that produces working code, passing tests and no error message. The reference implementation is the evidence: fourteen defects, two of which (an unauthenticated path the envelope can select, and a key that is silently zero-padded) mean records it wrote are not protected at all, and neither is visible from a call site that round-trips correctly.

So this spec's centre of gravity is not the encrypt and decrypt operations, which are four criteria. It is the admission of key material, the shape of the envelope, and the behaviour on rotation and on failure — which are five requirements, because those are where the reference went wrong and where a wrong answer is unrecoverable rather than inconvenient.

**Users.**

- **Consumer Author** — writes the code that encrypts a value and decrypts it later.
- **Composition Author** — declares which Driver answers, supplies the Key Ring, and performs a rotation.
- **Driver Author** — writes a Driver for a construction or a key-custody model this spec does not ship.
- **Reviewer** — checks this member against the archetype and against `.agents/rules/secrets.md` before anything depends on it.

**Business outcome.** A value written to a store is unreadable to a party who obtains that store and not the Key Ring, and the day the key changes stops being a migration of every record.

**In scope.** Symmetric authenticated encryption and decryption of a Plaintext with a Serializable Representation; Associated Data binding an envelope to its context; a versioned, self-describing, fully authenticated Ciphertext Envelope; a Key Ring with a Primary Data Key and Retired Data Keys, and rotation across them; admission and rejection of key material at Host construction; one indistinguishable failure outcome for a failed decryption; the AES-GCM Driver; Driver selection through the keyed binding; the member's conformance to this repository's terms.

**Out of scope.**

- **Hashing — `argon2`, `bcrypt`, `scrypt`, and password verification.** A one-way digest is a different port with different operations, different parameters and a different failure model; `apps/academorix/docs/src/plans/os-package-roadmap.mdx:235` groups it with encryption under one member, and Assumption 3 records why this spec covers only the encryption half. Revive as its own spec against the same member.
- **A no-op or "null" Driver.** Spec 014 ships one because a cache that holds nothing is a legitimate test double. A cipher that returns its input is a switch that silently removes the protection from every record written while it is selected, and no configuration mistake should be able to reach it. Tests use the AES-GCM Driver with a Key Ring the test supplies.
- **A key-generation console command.** Defect 14 is what the reference's looked like: it printed key material to stdout and told the operator to paste it into `.env`. `.agents/rules/secrets.md` removed `.env` outright and puts every value in the Infisical vault, so the command's entire output path no longer exists, and generating a value is a human's job in any case. Revive if the vault gains a generate-and-store path this repository drives.
- **Deriving a Data Key from a passphrase.** Defect 5 is what the reference's derivation was — one unsalted SHA-256 of whatever it was handed. A real key-derivation function has a salt, a cost parameter and a memory parameter, all of which are choices with security consequences and none of which this port would be a sensible place to make. Revive with the hashing spec, which needs the same machinery.
- **Envelope encryption against an external key-management service.** It needs a network dependency, a credential and a running service, and criterion 11.5 requires the suite to need no process but the runner. It is a Driver this spec's Key Table is shaped to take later, which is the point of Requirement 9.
- **Asymmetric encryption, digital signatures and key agreement.** Different operations, different key shapes, different failure modes. A separate port, a separate spec.
- **Deterministic or order-preserving encryption for searchable fields.** Deterministic ciphertext leaks equality between records by construction, which is a property a caller must opt into explicitly against a port that says so in its name. Requirement 2 requires the opposite of every Driver this spec ships.
- **A property decorator marking a field for automatic encryption.** The reference has one (`@Encrypted()`); its only consumer is an ORM integration, and `orm` is spec 017's member and does not exist. Revive with it.
- **A framework or runtime entry point** — `react`, `encore`, `browser`. ADR-0037 Decision 5 admits them and none has a consumer here; a browser entry point in particular would need a different random source and a different key-custody model, which is a Driver question rather than an entry-point question.
- **Setting, rotating or reading a key value.** Requirement 5 specifies what the Encryption Package does when the Key Ring changes. Deciding what the new value is, and putting it in the vault, is a human's job under `.agents/rules/secrets.md` and this spec does not describe it.

**Measurable success.** Three criteria, and they are the same statements as the criteria they name rather than a second version of them.

1. **Criterion 1.3** — a Ciphertext Envelope one byte of which was changed produces a Decryption Failure and no Plaintext. This is what defect 1 fails, and a member that passes 1.1's round trip while failing 1.3 is providing obfuscation rather than encryption.
2. **Criterion 5.3** — a Ciphertext Envelope recorded before a rotation returns its Plaintext after that rotation. This is the property whose absence is unrecoverable: it cannot be detected at write time and cannot be repaired afterwards.
3. **Criterion 7.2** — no published operation of the Encryption Package returns a Data Key. This is defect 10, and it is checkable by reading the published surface rather than by running anything.

### Introduction — hashing (former spec 018)


The Hashing Package gives a caller one way to turn a credential into a value that can be stored, one way to check a credential against a stored value, and one way to learn that a stored value was produced with less work than today's configuration demands — in the same operation as the check, so the upgrade happens where the credential is momentarily available rather than in a migration nobody schedules.

It is the second member built on the driver structure ADR-0038 decided, and the first that is a credential path. That combination is what fixes its risk class and what makes three of its requirements unlike anything in spec 014: a verification whose duration must not depend on the stored value's content, a secret the package may use and must never record, and a set of cost parameters that must be rejected at startup rather than obeyed at a login.

**Users.**

- **Consumer Author** — writes the code that hashes a credential and checks one.
- **Composition Author** — declares which Hasher answers, its Cost Parameters, and whether a Pepper is required.
- **Driver Author** — writes a Hasher for an algorithm this spec does not ship.
- **Reviewer** — checks this member against the archetype and against the credential-path obligations before anything depends on it.

**Business outcome.** A stored credential survives disclosure of the store at the cost the configuration declares, and raising that cost upgrades the existing corpus as its owners log in rather than requiring a migration.

**In scope.** Hashing a Plaintext; verifying a Plaintext against a Digest; reporting an Outdated Digest in the same operation as verification; cross-algorithm verification and cross-algorithm outdating; Cost Parameter configuration, bounds and startup validation; Pepper support sourced from the Secret Source, with a Pepper identifier recorded in the Digest so rotation is expressible; Digest inspection; the Argon2 Hasher, the Scrypt Hasher and the Bcrypt Hasher; Hasher selection through the keyed binding; diagnostics that carry no credential material; the member's conformance to this repository's terms.

**Out of scope.**

- **A Null Hasher**, and any Hasher that accepts a verification without deriving a value. Spec 014 ships a Null Driver because a cache that holds nothing is a degraded cache; a hasher that verifies nothing is a credential bypass, and one reachable by configuration is a credential bypass one environment variable away. Requirement 22's test path uses the Scrypt Hasher at its lowest admitted Cost Parameters instead.
- **A Nest entry point, a `HashingModule`, and the `@InjectHashing` decorator.** `~/.claude/rules/not-built-yet.md` forbids a Nest layer, and ADR-0037 Decision 5 gives a framework integration no module in any case. The reference's entire DI surface is dropped, not ported.
- **General-purpose message digests, HMAC, and key derivation for encryption keys.** ADR-0007 gives `crypto` the cryptography mandate; this member covers credential hashing only. A member that hashes both a password and a cache key invites the first to be configured like the second.
- **A password-strength rule, a breach-list check, or a minimum length beyond Requirement 12's byte bounds.** Those are policy, they differ per product, and `~/.claude/rules/module-boundary.md` makes a product value inside a `@stackra/*` package a finding.
- **Setting, rotating or reading a Pepper value.** `.agents/rules/secrets.md` makes it a human's job; this spec requires only that the package take one from the Secret Source and record which one produced each Digest.
- **A batch re-hashing job that walks a stored corpus after a Pepper rotation.** Criterion 16.6 makes such a job expressible by recording the Pepper identifier; scheduling and running one is a console capability, and `packages/os/console` owns command registration. Revive as its own spec.
- **A browser or worker entry point.** ADR-0036 admits them; no consumer exists, and a credential hashed in a browser is a design question this member should not pre-answer.
- **Rate limiting a verification attempt.** ADR-0007 gives `rate-limit` that mandate.

**Measurable success.** Three criteria together are what "this worked" means, because the reference passes none of them and fails each silently:

- **2.5** — an implementation failure is reported as a failure rather than as a rejected credential.
- **3.2 with 3.3** — a Digest weaker than the configuration is reported as outdated, and a Digest stronger than the configuration is not.
- **6.1** — no diagnostic the package produces carries a Plaintext, a Digest, a Salt or a Pepper.

## Glossary

**A note this Glossary needs, because two vocabularies collide here.** Spec 013 uses **Key** for the name under which a Keyed Provider Definition selects a Driver. Cryptography uses "key" for secret bytes. In this document **Key**, unqualified, is always spec 013's term and never means key material; key material is always a **Data Key**, and its label is always a **Key Identifier**. Assumption 5 records the decision.

| Term                        | Definition                                                                                                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encryption Package          | The workspace member this spec describes, under `packages/os/`. Its directory name is Assumption 2's open question; its behaviour is this document's subject.                                                                     |
| Encryption Port Type        | The type the Encryption Package's Keyed Token resolves to — the contract every Driver satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability.                                            |
| Encryption Surface          | The part of the Encryption Package's published surface through which a Consumer Author encrypts and decrypts. The exact string used after `THE` for operation behaviour below.                                                    |
| Encryption Instance         | The instance one Key of the Encryption Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                                                          |
| Plaintext                   | The value a Consumer Author supplies to be encrypted, or receives from a decryption.                                                                                                                                              |
| Serializable Representation | Spec 014's term, reused unchanged: a form of a value composed only of data, carrying no function and no host object, from which an equal value is recoverable.                                                                    |
| Ciphertext Envelope         | The single value the Encryption Surface returns from an encryption and accepts for a decryption. It records the Envelope Version, the Key Identifier, the Algorithm Identifier, the Nonce, the Ciphertext and the Authenticator.  |
| Envelope Version            | An identifier the Encryption Package publishes, recorded in each Ciphertext Envelope, naming the arrangement of that Ciphertext Envelope's parts.                                                                                 |
| Algorithm Identifier        | An identifier recorded in a Ciphertext Envelope naming the construction that produced that Ciphertext Envelope's Ciphertext and Authenticator.                                                                                    |
| Ciphertext                  | The part of a Ciphertext Envelope from which the Plaintext is recovered, and from which the Plaintext is not recoverable without the Data Key the Key Identifier names.                                                           |
| Authenticator               | The part of a Ciphertext Envelope from which the Encryption Surface determines whether that Ciphertext Envelope's Authenticated Parts are the parts recorded at encryption time.                                                  |
| Authenticated Parts         | The parts of a Ciphertext Envelope the Authenticator covers: the Envelope Version, the Key Identifier, the Algorithm Identifier, the Nonce, the Ciphertext and the Associated Data where one was supplied.                        |
| Nonce                       | A byte sequence of the Nonce Length, drawn from the Random Source for one encryption and recorded in that encryption's Ciphertext Envelope.                                                                                       |
| Nonce Length                | The number of bytes in a Nonce, declared by the selected Driver.                                                                                                                                                                  |
| Associated Data             | A byte sequence a Consumer Author supplies at encryption and again at decryption, covered by the Authenticator and absent from the Ciphertext.                                                                                    |
| Random Source               | The source of unpredictable bytes an Encryption Instance draws a Nonce from, supplied to that Encryption Instance as a dependency.                                                                                                |
| Data Key                    | The secret byte sequence under which a Ciphertext is produced and recovered. Supplied by a Composition Author; produced, held and changed outside the Encryption Package.                                                         |
| Key Identifier              | The label a Composition Author records for one Data Key in one Key Ring Entry, recorded in each Ciphertext Envelope that Data Key produced, and carrying no part of that Data Key.                                                |
| Key Ring                    | The ordered collection of Key Ring Entries one Encryption Instance holds.                                                                                                                                                         |
| Key Ring Entry              | One Data Key, that Data Key's Key Identifier, and whether that Data Key is the Primary Data Key.                                                                                                                                  |
| Primary Data Key            | The one Data Key of a Key Ring under which that Encryption Instance produces a new Ciphertext Envelope.                                                                                                                           |
| Retired Data Key            | A Data Key of a Key Ring that is not the Primary Data Key, held so that a Ciphertext Envelope recording its Key Identifier stays readable.                                                                                        |
| Key Length                  | The number of bytes in a Data Key, declared by the selected Driver.                                                                                                                                                               |
| Key Encoding                | The one textual form in which a Composition Author records a Data Key in a Key Ring Entry.                                                                                                                                        |
| Declared Secret             | A value held in this repository's secret store and supplied into a Driver Configuration by a Composition Author outside the Encryption Package. `.agents/rules/secrets.md` governs where a Declared Secret lives and who sets it. |
| Encryption Budget           | The number of Ciphertext Envelopes one Encryption Instance produces under one Primary Data Key before that Encryption Instance stops producing them.                                                                              |
| Decryption Failure          | The one outcome the Encryption Surface reports when it does not recover a Plaintext from a Ciphertext Envelope, whatever prevented recovery.                                                                                      |
| Deserialization Failure     | The outcome the Encryption Surface reports when the Authenticator accepted a Ciphertext Envelope and the recovered Plaintext is not a form the requested deserialization accepts.                                                 |
| Key Ring Rejection          | The outcome the Encryption Package reports at Host construction when a Key Ring does not satisfy Requirement 6.                                                                                                                   |
| AES-GCM Driver              | The Driver the Encryption Package ships, producing and accepting a Ciphertext Envelope whose Algorithm Identifier names AES in Galois/Counter Mode.                                                                               |
| Driver                      | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                                                          |
| Driver Configuration        | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                                                              |
| Key                         | Spec 013's term: the name under which a Keyed Provider Definition selects a Driver. Never key material in this document — see the note above this table.                                                                          |
| Key Entry                   | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                              |
| Key Table                   | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                |
| Default Key                 | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                       |
| Keyed Token                 | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                       |
| Keyed Provider Definition   | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                   |
| Key Contribution            | Spec 013's term: a declaration, recorded among one module's providers, adding or replacing a Key Entry for a Keyed Token.                                                                                                         |
| Host                        | Spec 003's term, reused unchanged: the constructed container that resolves a Token to an instance.                                                                                                                                |
| Consumer Author             | The engineer or agent who encrypts and decrypts at a call site.                                                                                                                                                                   |
| Composition Author          | The engineer or agent who declares which Driver answers and supplies the Key Ring and the rest of the Driver Configuration.                                                                                                       |
| Driver Author               | The engineer or agent who writes a Driver the Encryption Package does not ship.                                                                                                                                                   |
| Reviewer                    | The engineer or agent who checks this member against the archetype and against this repository's rules before a dependant exists.                                                                                                 |
| Workspace Quality Gate      | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                     |
| Type Checker                | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                |

**Terms added by the consolidation:**

| Term | Definition |
| --- | --- |
| Crypto Package | The workspace member `packages/os/crypto`, published as `@stackra/crypto`. |
| Shared Core | The Crypto Package's `src/core/`, used by both entry points: the Secret Source port and its token `CRYPTO_SECRET_SOURCE`, the Random Source port, constant-time comparison, Base64 codecs, and the secret-name rule. |
| Encryption Package | In Requirements 1–11: the Crypto Package's `./encryption` entry point. |
| Hashing Package | In Requirements 12–22: the Crypto Package's `./hashing` entry points. |

### Glossary — hashing terms (former spec 018)


| Term                       | Definition                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hashing Package            | The workspace member published as `@stackra/hashing`, expected at `packages/os/hashing` subject to Assumption 2.                                                                                                                                       |
| Hashing Surface            | The part of the Hashing Package's published surface through which a Consumer Author hashes a Plaintext, verifies one, and inspects a Digest. The exact string used after `THE` for operation behaviour below.                                          |
| Hashing Port Type          | The type the Hashing Package's Keyed Token resolves to — the contract every Hasher satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability.                                                                    |
| Hasher                     | The Provider Definition that produces the implementation one Key selects — spec 013's Driver, for this capability. Also the name criterion 18.4 fixes for the Hashing Port Type.                                                                        |
| Hasher Instance            | The instance one Key of the Hashing Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                                                                                  |
| Plaintext                  | The value a Consumer Author submits for hashing or for verification. Credential material: no part of a Plaintext is recorded in this document, in a diagnostic, in a fixture or in a log.                                                              |
| Digest                     | The value a hashing operation returns, recording the algorithm that produced it, the Cost Parameters it was produced with, the Salt, the derived value, and the Pepper Identifier where a Pepper contributed. Credential material.                     |
| Salt                       | A value the Hashing Surface produces once per hashing operation and records in that operation's Digest.                                                                                                                                                |
| Pepper                     | A value the Hashing Surface combines with a Plaintext before deriving a Digest, held by the process rather than by the store, supplied from the Secret Source. Secret material.                                                                        |
| Pepper Identifier          | A name for one Pepper, recorded in a Digest so that a later verification can request the same Pepper from the Secret Source. Carries no part of a Pepper's value.                                                                                      |
| Secret Source              | The mechanism by which a value reaches the running process without being recorded in the repository, as `.agents/rules/secrets.md` fixes it. Its contents are supplied by a human.                                                                     |
| Cost Parameter             | One value that determines the work one hashing operation performs.                                                                                                                                                                                     |
| Cost Parameter Bounds      | The least and greatest value one Cost Parameter of one Hasher accepts, recorded by the Hashing Package.                                                                                                                                                |
| Configured Cost Parameters | The Cost Parameters the Key Entry of the selected Hasher records.                                                                                                                                                                                      |
| Recorded Cost Parameters   | The Cost Parameters read from one Digest.                                                                                                                                                                                                              |
| Work                       | The count of operations an algorithm performs for one derivation, as determined by that algorithm's Cost Parameters. Two sets of Cost Parameters for one algorithm are comparable by the Work each determines.                                         |
| Outdated Digest            | A Digest whose Recorded Cost Parameters determine less Work than the Configured Cost Parameters determine, or whose algorithm is not the selected Hasher's algorithm, or whose Recorded Cost Parameters the Hashing Surface cannot read.               |
| Verification Result        | What a verification operation returns: whether the submitted Plaintext matches the supplied Digest, and whether that Digest is an Outdated Digest. Reporting a match, reporting a mismatch and reporting a failure are three distinguishable outcomes. |
| Digest Description         | What an inspection operation returns for one Digest: the algorithm name and the Recorded Cost Parameters. Carries no Salt, no derived value and no Pepper Identifier value.                                                                            |
| Argon2 Hasher              | The Hasher the Hashing Package ships for the argon2id algorithm.                                                                                                                                                                                       |
| Scrypt Hasher              | The Hasher the Hashing Package ships for the scrypt algorithm.                                                                                                                                                                                         |
| Bcrypt Hasher              | The Hasher the Hashing Package ships for the bcrypt algorithm.                                                                                                                                                                                         |
| Maximum Plaintext Length   | The greatest byte length of a Plaintext one Hasher derives a Digest from without discarding part of that Plaintext.                                                                                                                                    |
| Driver Configuration       | Spec 013's term: the values one Key Entry records and supplies to that Key's Hasher.                                                                                                                                                                   |
| Key Entry                  | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Hasher, and that Key's Driver Configuration.                                                                                                                   |
| Key Table                  | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                                     |
| Key List                   | Spec 013's term: the Keys a Key Table records, named in ascending order, included in a diagnostic so a reader learns which Keys were available when one was refused.                                                                                   |
| Default Key                | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                                            |
| Keyed Token                | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                                            |
| Keyed Provider Definition  | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                                        |
| Host                       | Spec 004's term, reused unchanged: the running runtime constructed from an application declaration, which builds the module graph before invoking a startup lifecycle hook.                                                                            |
| Consumer Author            | The engineer or agent who hashes and verifies a Plaintext at a call site.                                                                                                                                                                              |
| Composition Author         | The engineer or agent who declares which Hasher answers and supplies its Driver Configuration.                                                                                                                                                         |
| Driver Author              | The engineer or agent who writes a Hasher the Hashing Package does not ship.                                                                                                                                                                           |
| Workspace Quality Gate     | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                                          |
| Type Checker               | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                                     |

## Requirements

### Requirement 1: A Plaintext round-trips, and a modified Ciphertext Envelope does not

**User Story:** As a Consumer Author, I want the value I encrypted back and a modified record refused, so that what I read is what I wrote rather than what someone with write access to the store substituted.

#### Acceptance Criteria

1. WHEN a Consumer Author encrypts a Plaintext with a Serializable Representation and decrypts the returned Ciphertext Envelope through an Encryption Instance whose Key Ring holds the Data Key that Ciphertext Envelope's Key Identifier names, THE Encryption Surface SHALL return a Plaintext equal to the Plaintext supplied.
2. WHEN a Consumer Author encrypts a Plaintext of zero length, THE Encryption Surface SHALL return a Ciphertext Envelope from which criterion 1.1's decryption returns a Plaintext of zero length.
3. WHEN a Consumer Author decrypts a Ciphertext Envelope one byte of whose Authenticated Parts differs from the byte recorded at encryption time, THE Encryption Surface SHALL report a Decryption Failure in place of a Plaintext.
4. WHEN a Consumer Author decrypts a Ciphertext Envelope from which one byte of the Ciphertext has been removed, THE Encryption Surface SHALL report a Decryption Failure in place of a Plaintext.
5. WHEN a Consumer Author decrypts a Ciphertext Envelope, THE Encryption Surface SHALL determine whether the Authenticator accepts that Ciphertext Envelope's Authenticated Parts before producing an outcome that depends on the recovered Plaintext.
6. IF a Consumer Author supplies a Plaintext with no Serializable Representation, THEN THE Encryption Surface SHALL reject the encryption with a diagnostic naming the operation.
7. IF a Consumer Author supplies a value the Encryption Package does not accept as a Ciphertext Envelope, THEN THE Encryption Surface SHALL report a Decryption Failure.
8. WHEN the Authenticator accepts a Ciphertext Envelope and the recovered Plaintext is not a form the requested deserialization accepts, THE Encryption Surface SHALL report a Deserialization Failure.

### Requirement 2: Each encryption draws a fresh Nonce, and a Primary Data Key's use is bounded

**User Story:** As a Composition Author, I want two encryptions of one Plaintext to be indistinguishable from two encryptions of two different Plaintexts, so that a store I do not control does not reveal which records hold equal values.

#### Acceptance Criteria

1. WHEN the Encryption Surface produces a Ciphertext Envelope, THE Encryption Surface SHALL draw that Ciphertext Envelope's Nonce from the Random Source.
2. WHEN the Encryption Surface produces a Ciphertext Envelope, THE Encryption Surface SHALL record a Nonce of the Nonce Length the selected Driver declares.
3. WHEN a Consumer Author encrypts one Plaintext twice under one Primary Data Key, THE Encryption Surface SHALL return two Ciphertext Envelopes whose Ciphertexts are not equal.
4. WHEN a Consumer Author encrypts one Plaintext twice under one Primary Data Key, THE Encryption Surface SHALL return two Ciphertext Envelopes whose Nonces are not equal.
5. THE Encryption Package SHALL take an Encryption Budget for each Key Ring Entry from that Encryption Instance's Driver Configuration.
6. WHERE a Key Ring Entry records no Encryption Budget, THE Encryption Package SHALL take the Encryption Budget the Encryption Package publishes as its default for the selected Driver's Algorithm Identifier.
7. WHILE an Encryption Instance has produced a number of Ciphertext Envelopes under its Primary Data Key equal to that Primary Data Key's Encryption Budget, WHEN a Consumer Author requests an encryption, THE Encryption Surface SHALL reject the encryption with a diagnostic naming that Primary Data Key's Key Identifier and that Encryption Budget.
8. WHILE an Encryption Instance has produced a number of Ciphertext Envelopes under its Primary Data Key equal to that Primary Data Key's Encryption Budget, WHEN a Consumer Author requests a decryption, THE Encryption Surface SHALL return the Plaintext criterion 1.1 requires.
9. IF a Key Ring Entry records an Encryption Budget that is not an integer greater than zero, THEN THE Encryption Package SHALL report a Key Ring Rejection naming that Key Identifier.
10. THE Encryption Package SHALL take the Random Source from an injected dependency.

### Requirement 3: The Ciphertext Envelope is a versioned, self-describing, fully authenticated contract

**User Story:** As a Composition Author reading a record written by a version of this package that no longer runs anywhere, I want the record to say which key, which construction and which envelope arrangement produced it, so that reading it is a lookup rather than a guess — and I want none of those three fields to be something an attacker can change.

#### Acceptance Criteria

1. WHEN the Encryption Surface produces a Ciphertext Envelope, THE Encryption Surface SHALL record in that Ciphertext Envelope the Envelope Version, the Key Identifier of the Primary Data Key, the Algorithm Identifier of the selected Driver, the Nonce, the Ciphertext and the Authenticator.
2. WHEN the Encryption Surface decrypts a Ciphertext Envelope, THE Encryption Surface SHALL compare the Algorithm Identifier of the construction recorded by the Key Ring Entry that Ciphertext Envelope's Key Identifier names against the Algorithm Identifier that Ciphertext Envelope records.
3. WHEN the Encryption Surface decrypts a Ciphertext Envelope, THE Encryption Surface SHALL cover that Ciphertext Envelope's Envelope Version, Key Identifier and Algorithm Identifier by the Authenticator alongside the Ciphertext.
4. IF a Ciphertext Envelope records an Algorithm Identifier that differs from the Algorithm Identifier of the construction its Key Ring Entry records, THEN THE Encryption Surface SHALL report a Decryption Failure.
5. IF a Ciphertext Envelope records an Envelope Version the Encryption Package does not publish, THEN THE Encryption Surface SHALL report a Decryption Failure naming the recorded Envelope Version.
6. WHEN the Encryption Package publishes a further Envelope Version, THE Encryption Surface SHALL return the recorded Plaintext for a Ciphertext Envelope recording an Envelope Version the Encryption Package published earlier.
7. THE Encryption Package SHALL represent each Ciphertext Envelope in one Encoded Form the Encryption Package publishes, composed of characters a Consumer Author records in a text column without further encoding.
8. WHEN one Encryption Instance produces a Ciphertext Envelope, THE Encryption Surface SHALL return the recorded Plaintext for that Ciphertext Envelope through a second Encryption Instance whose Key Ring holds an equal Key Ring Entry for that Ciphertext Envelope's Key Identifier.
9. THE Encryption Package SHALL publish one Ciphertext Envelope arrangement for each Envelope Version.

### Requirement 4: Associated Data binds a Ciphertext Envelope to the context it was recorded in

**User Story:** As a Consumer Author encrypting a field of a record, I want a Ciphertext Envelope moved to a different record to be refused, so that a party with write access cannot relocate a value they cannot read.

#### Acceptance Criteria

1. WHERE a Consumer Author supplies Associated Data at encryption, WHEN that Consumer Author decrypts the returned Ciphertext Envelope supplying Associated Data equal to the Associated Data supplied at encryption, THE Encryption Surface SHALL return the recorded Plaintext.
2. WHERE a Consumer Author supplies Associated Data at encryption, IF that Consumer Author decrypts the returned Ciphertext Envelope supplying Associated Data that is not equal to the Associated Data supplied at encryption, THEN THE Encryption Surface SHALL report a Decryption Failure.
3. WHERE a Consumer Author supplies Associated Data at encryption, IF that Consumer Author decrypts the returned Ciphertext Envelope supplying no Associated Data, THEN THE Encryption Surface SHALL report a Decryption Failure.
4. WHERE a Consumer Author supplies no Associated Data at encryption, IF that Consumer Author decrypts the returned Ciphertext Envelope supplying Associated Data, THEN THE Encryption Surface SHALL report a Decryption Failure.
5. WHERE a Consumer Author supplies Associated Data at encryption, THE Encryption Surface SHALL record a Ciphertext Envelope from which that Associated Data is not recoverable.

### Requirement 5: Rotation changes which Data Key protects new records and leaves recorded ones readable

**User Story:** As a Composition Author rotating a Data Key, I want every record written under the previous Data Key to keep returning its Plaintext, so that a rotation is a configuration change rather than a re-encryption of the whole store.

#### Acceptance Criteria

1. WHEN the Encryption Surface produces a Ciphertext Envelope, THE Encryption Surface SHALL use the Primary Data Key of that Encryption Instance's Key Ring.
2. WHEN the Encryption Surface decrypts a Ciphertext Envelope, THE Encryption Surface SHALL use the Data Key of the one Key Ring Entry whose Key Identifier equals the Key Identifier that Ciphertext Envelope records, and use no other Data Key.
3. WHEN a Composition Author records a further Key Ring Entry as the Primary Data Key and retains the preceding Key Ring Entry as a Retired Data Key, THE Encryption Surface SHALL return the recorded Plaintext for a Ciphertext Envelope recorded under that Retired Data Key.
4. WHEN a Composition Author records a further Key Ring Entry as the Primary Data Key, THE Encryption Surface SHALL record the further Key Ring Entry's Key Identifier in each Ciphertext Envelope produced after that change.
5. IF a Ciphertext Envelope records a Key Identifier no Key Ring Entry of the Encryption Instance records, THEN THE Encryption Surface SHALL report a Decryption Failure naming the recorded Key Identifier and the Key Identifiers that Key Ring records.
6. WHEN a Composition Author removes a Key Ring Entry from a Key Ring, THE Encryption Surface SHALL report the Decryption Failure criterion 5.5 requires for a Ciphertext Envelope recording that Key Ring Entry's Key Identifier.
7. WHEN a Consumer Author re-encrypts a Plaintext recovered from a Ciphertext Envelope recorded under a Retired Data Key, THE Encryption Surface SHALL return a Ciphertext Envelope recording the Primary Data Key's Key Identifier.
8. THE Encryption Surface SHALL report the Key Identifier a Ciphertext Envelope records without decrypting that Ciphertext Envelope.

### Requirement 6: A Key Ring is admitted or rejected at Host construction, and never repaired

**User Story:** As a Reviewer, I want a Data Key that does not meet the selected Driver's requirement to stop the Host from constructing, so that a configuration mistake is an error at startup rather than a store full of records protected by a key someone could guess.

#### Acceptance Criteria

1. THE Encryption Package SHALL take each Data Key from the Driver Configuration the Composition Author supplies.
2. WHEN the Encryption Package admits a Key Ring Entry, THE Encryption Package SHALL admit that Key Ring Entry's Data Key as a byte sequence whose length equals the Key Length the selected Driver declares.
3. IF a Key Ring Entry records a Data Key whose length differs from the Key Length the selected Driver declares, THEN THE Encryption Package SHALL report a Key Ring Rejection naming that Key Ring Entry's Key Identifier, the recorded length and the declared Key Length.
4. IF a Key Ring Entry records a Data Key the declared Key Encoding does not accept, THEN THE Encryption Package SHALL report a Key Ring Rejection naming that Key Ring Entry's Key Identifier.
5. IF a Key Ring records no Primary Data Key, THEN THE Encryption Package SHALL report a Key Ring Rejection naming the Encryption Instance's Key.
6. IF a Key Ring records more than one Key Ring Entry as the Primary Data Key, THEN THE Encryption Package SHALL report a Key Ring Rejection naming each such Key Ring Entry's Key Identifier.
7. IF two Key Ring Entries of one Key Ring record one Key Identifier, THEN THE Encryption Package SHALL report a Key Ring Rejection naming that Key Identifier.
8. IF a Key Ring Entry records a Key Identifier that is empty or consists only of whitespace, THEN THE Encryption Package SHALL report a Key Ring Rejection naming that Key Ring Entry's position in the Key Ring.
9. WHEN the Encryption Package reports a Key Ring Rejection, THE Host SHALL report a failure naming the Encryption Instance's Key.
10. WHEN the Encryption Package reports a Key Ring Rejection, THE Host SHALL construct no Encryption Instance for that Key.
11. THE Encryption Package SHALL report each Key Ring Rejection at Host construction.

### Requirement 7: Key material enters the Encryption Package and leaves it in no form

**User Story:** As a Reviewer, I want it to be checkable by reading the published surface that no operation, diagnostic or log line of this member can emit a Data Key, so that the secrets rule is enforced by the shape of the member rather than by the discipline of each caller.

#### Acceptance Criteria

1. THE Encryption Port Type SHALL declare only operations whose returned values are drawn from Ciphertext Envelopes, Plaintexts, Key Identifiers and the Encryption Package's published failures.
2. IF a published symbol of the Encryption Package returns a Data Key, THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.
3. WHEN the Encryption Package produces a diagnostic, THE Encryption Package SHALL compose that diagnostic from the operation name, the Key Identifiers the Key Ring records, the Envelope Version, the Algorithm Identifier and the declared lengths.
4. IF a module within the Encryption Package reads a value from the process environment or from a file, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
5. IF a module within the Encryption Package records a byte sequence presented as a Data Key, a Nonce, a Plaintext or a Ciphertext Envelope, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
6. THE Encryption Package SHALL publish no operation that produces a Data Key.
7. WHEN a Consumer Author converts a Decryption Failure, a Deserialization Failure or a Key Ring Rejection to a string, THE Encryption Package SHALL produce a string composed of the values criterion 7.3 names.
8. THE Encryption Package SHALL document in its `AGENTS.md` that a Data Key arrives as a Declared Secret supplied by a Composition Author, and that setting a Declared Secret's value is a human's task.

### Requirement 8: A failed decryption reports one outcome, whatever prevented it

**User Story:** As a Consumer Author exposing a decryption to an untrusted caller, I want a wrong Data Key, a modified Ciphertext Envelope and a truncated one to be indistinguishable in what the caller observes, so that repeated attempts teach that caller nothing about which of the three happened.

#### Acceptance Criteria

1. WHEN the Encryption Surface does not recover a Plaintext from a Ciphertext Envelope whose Key Identifier the Key Ring records, THE Encryption Surface SHALL report a Decryption Failure.
2. WHEN the Encryption Surface reports a Decryption Failure for a Ciphertext Envelope modified since it was recorded, THE Encryption Surface SHALL produce a diagnostic equal to the diagnostic it produces for a Ciphertext Envelope the recorded Data Key does not authenticate.
3. WHEN the Encryption Surface reports a Decryption Failure for a truncated Ciphertext Envelope, THE Encryption Surface SHALL produce a diagnostic equal to the diagnostic criterion 8.2 names.
4. THE Encryption Surface SHALL report a Deserialization Failure only for a Ciphertext Envelope whose Authenticator accepted that Ciphertext Envelope's Authenticated Parts.
5. WHEN a construction the selected Driver uses raises an error, THE Encryption Surface SHALL report a Decryption Failure composed only of the values criterion 7.3 names.
6. THE Encryption Surface SHALL report the Decryption Failure criterion 5.5 requires with a diagnostic naming a Key Identifier, which is the one Decryption Failure that carries a cause.

### Requirement 9: A Driver is selected by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose the construction and the key-custody model by naming a Key in configuration, so that moving from a Data Key held in configuration to one held by an external service changes no call site.

#### Acceptance Criteria

1. THE Encryption Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Encryption Port Type.
2. THE Encryption Package SHALL record one Key Entry for the AES-GCM Driver in that Keyed Provider Definition's Key Table.
3. THE Encryption Package SHALL declare the Encryption Port Type within the Encryption Package.
4. THE Encryption Package SHALL name the Encryption Port Type for the capability the Encryption Port Type describes.
5. THE Encryption Package SHALL record the AES-GCM Driver's Key as the Default Key.
6. THE Encryption Package SHALL place each Driver the Encryption Package ships in a directory named `drivers`.
7. THE Encryption Package's root entry point SHALL publish the Encryption Port Type, the Keyed Token, the published types and the published failures.
8. IF the Encryption Package's root entry point registers an implementation of the Encryption Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the Encryption Package's Keyed Token from a second module, THE Encryption Package SHALL select that Key Entry's Driver for that Key.
10. THE Encryption Package SHALL declare a Key Length, a Nonce Length and an Algorithm Identifier for each Driver the Encryption Package ships.
11. IF a Key Entry names a Driver the Encryption Package's Key Table does not record and no Key Contribution records, THEN THE Host SHALL report a failure naming that Key and the Keys the Key Table records.

### Requirement 10: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, so that the security-tier members that follow it inherit a conforming shape.

#### Acceptance Criteria

1. THE Encryption Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE Encryption Package SHALL reference each JavaScript dependency version through a catalog entry.
3. THE Encryption Package SHALL declare the `platform` archetype in its manifest.
4. THE Encryption Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE Encryption Package SHALL publish its capability from the `"."` entry point.
6. IF the Encryption Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF a module within the Encryption Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
8. IF a module within the Encryption Package imports from a package whose name begins with `@nestjs/`, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
9. THE Encryption Package SHALL record in its `AGENTS.md` the Envelope Version the Encryption Package publishes and the arrangement that Envelope Version names.

## Non-Functional Requirements

### Requirement 11: Verification, determinism, timing and dependency cost

**User Story:** As a Reviewer, I want the suite to prove authentication, rotation and nonce freshness without a network, a clock or a secret, so that a green run means the fourteen defects above are closed rather than untested.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Encryption Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. WHEN a test supplies a Random Source returning a recorded byte sequence, THE Encryption Surface SHALL record a Ciphertext Envelope whose Nonce equals that byte sequence.
3. WHEN a maintainer runs the Encryption Package's test task, THE Encryption Package's tests SHALL complete without a process other than the test runner.
4. THE Encryption Package SHALL declare no external runtime dependency.
5. WHEN a maintainer runs the Encryption Package's test task, THE Encryption Package's tests SHALL read no value from the process environment and no value from the secret store.
6. WHEN the Encryption Surface compares a recorded Authenticator against a computed Authenticator, THE Encryption Surface SHALL take a duration independent of the number of leading bytes the two share.
7. THE Encryption Package SHALL publish a type-level assertion that a Decryption Failure carries no Plaintext.
8. WHEN a maintainer runs the Encryption Package's test task, THE Encryption Package's tests SHALL exercise criterion 1.3 for each byte position of the Authenticated Parts of one Ciphertext Envelope.

**Part B — Hashing (former spec 018, renumbered +11)**


### Requirement 12: A hashed Plaintext yields a unique, self-describing Digest

**User Story:** As a Consumer Author, I want hashing one Plaintext twice to produce two different Digests that both verify, so that two accounts sharing a credential are not visible as such in the store.

#### Acceptance Criteria

1. WHEN a Consumer Author submits a Plaintext for hashing, THE Hashing Surface SHALL return a Digest that the verification operation reports as a match for that Plaintext.
2. WHEN a Consumer Author submits one Plaintext for hashing twice through one Hasher Instance, THE Hashing Surface SHALL return two Digests that are not equal.
3. THE Hashing Surface SHALL record in each Digest the algorithm, the Cost Parameters and the Salt that produced that Digest.
4. THE Hashing Surface SHALL record a Salt of at least 16 bytes in each Digest.
5. THE Hashing Surface SHALL derive each Digest from the Plaintext in full, up to the selected Hasher's Maximum Plaintext Length.
6. IF a Consumer Author submits a Plaintext whose byte length exceeds the selected Hasher's Maximum Plaintext Length, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming that Maximum Plaintext Length and the selected Hasher.
7. IF a Consumer Author submits a Plaintext of zero bytes, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming the operation.
8. WHEN the hashing operation returns a Digest, THE Hashing Surface SHALL hold no copy of that Digest and no copy of the submitted Plaintext.

### Requirement 13: Verification distinguishes a match, a mismatch and a failure, and reads the Digest's own parameters

**User Story:** As a Consumer Author, I want a failed verification to tell me whether the credential was wrong or the hasher was broken, so that an outage does not present itself as every user's password being incorrect.

#### Acceptance Criteria

1. WHEN a Consumer Author submits a Plaintext for verification against a Digest that Plaintext produced, THE Hashing Surface SHALL return a Verification Result reporting a match.
2. WHEN a Consumer Author submits a Plaintext for verification against a Digest that Plaintext did not produce, THE Hashing Surface SHALL return a Verification Result reporting a mismatch.
3. THE Hashing Surface SHALL compare a derived value against a Digest's recorded derived value by a comparison whose duration is independent of the position of the first byte at which the two differ.
4. IF a Consumer Author submits a Digest whose algorithm, Cost Parameters or Salt the Hashing Surface cannot read, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming the malformed-Digest identifier, distinguishable from a Verification Result reporting a mismatch.
5. IF the algorithm implementation a Hasher uses raises an error during a verification, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming the implementation-failure identifier, distinguishable from a Verification Result reporting a mismatch.
6. WHEN a Consumer Author submits a Plaintext for verification, THE Hashing Surface SHALL derive its comparison value using the Recorded Cost Parameters of the supplied Digest rather than the Configured Cost Parameters.
7. WHEN a Consumer Author submits a Plaintext of zero bytes for verification, THE Hashing Surface SHALL return a Verification Result reporting a mismatch.
8. THE Hashing Surface SHALL return a Verification Result reporting a mismatch that carries no Digest Description and no derived value.

### Requirement 14: A Digest weaker than the configuration is reported as outdated, in the same operation as the verification

**User Story:** As a Consumer Author raising the configured cost, I want each successful login to tell me that the stored Digest is behind, so that the corpus upgrades itself where the Plaintext is available rather than in a migration that cannot run.

#### Acceptance Criteria

1. WHEN a Consumer Author submits a Plaintext for verification against a Digest whose Recorded Cost Parameters determine the same Work as the Configured Cost Parameters, THE Hashing Surface SHALL return a Verification Result reporting that the Digest is not an Outdated Digest.
2. WHEN a Consumer Author submits a Plaintext for verification against a Digest whose Recorded Cost Parameters determine less Work than the Configured Cost Parameters, THE Hashing Surface SHALL return a Verification Result reporting that the Digest is an Outdated Digest.
3. WHEN a Consumer Author submits a Plaintext for verification against a Digest whose Recorded Cost Parameters determine more Work than the Configured Cost Parameters, THE Hashing Surface SHALL return a Verification Result reporting that the Digest is not an Outdated Digest.
4. WHEN a Consumer Author submits a Plaintext for verification against a Digest whose algorithm is not the selected Hasher's algorithm, THE Hashing Surface SHALL return a Verification Result reporting that the Digest is an Outdated Digest.
5. IF a Consumer Author submits a Digest whose Recorded Cost Parameters the Hashing Surface reads as absent, THEN THE Hashing Surface SHALL return a Verification Result reporting that the Digest is an Outdated Digest.
6. WHEN a Consumer Author asks whether a Digest is an Outdated Digest without submitting a Plaintext, THE Hashing Surface SHALL report the same outcome that criteria 14.1 through 14.5 require of a Verification Result for that Digest.
7. WHEN a Consumer Author asks whether a Digest is an Outdated Digest supplying a set of Cost Parameters, THE Hashing Surface SHALL compare the Recorded Cost Parameters against the supplied Cost Parameters rather than against the Configured Cost Parameters.
8. WHEN the Hashing Surface reports that a Digest is an Outdated Digest, THE Hashing Surface SHALL produce no replacement Digest within that operation.

### Requirement 15: Cost Parameters are configured once, bounded, and rejected at startup

**User Story:** As a Composition Author, I want a cost that is out of bounds to stop the Host from starting, so that a misconfiguration is a failed deployment rather than a corpus of weak Digests nobody notices.

#### Acceptance Criteria

1. THE Hashing Package SHALL take each Cost Parameter from a Driver Configuration.
2. WHERE a Key Entry records no value for a Cost Parameter, THE Hashing Package SHALL take the value the Hashing Package records as that Cost Parameter's default.
3. THE Hashing Package SHALL record Cost Parameter Bounds for each Cost Parameter of each Hasher the Hashing Package ships.
4. IF a Key Entry records a Cost Parameter outside that Cost Parameter's Cost Parameter Bounds, THEN THE Hashing Package SHALL reject that Driver Configuration with a diagnostic naming the Cost Parameter, the supplied value and the Cost Parameter Bounds.
5. IF a Key Entry records a Cost Parameter whose value is not an integer, THEN THE Hashing Package SHALL reject that Driver Configuration with a diagnostic naming the Cost Parameter and the supplied value.
6. WHEN a Composition Author constructs the Host, THE Host SHALL report each Driver Configuration rejection that criteria 15.4, 15.5 and 15.9 require before invoking a startup lifecycle hook.
7. WHEN the Hashing Surface derives a Digest, THE Hashing Surface SHALL use the Cost Parameters the selected Key Entry records.
8. IF the Hashing Package publishes a hashing operation whose parameter list admits a Cost Parameter, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
9. IF a Key Entry for the Scrypt Hasher records a cost parameter that is not a power of two, THEN THE Hashing Package SHALL reject that Driver Configuration with a diagnostic naming the supplied cost parameter.
10. THE Hashing Package SHALL record in its `README.md` the default value and the Cost Parameter Bounds of each Cost Parameter of each Hasher the Hashing Package ships.

### Requirement 16: A Pepper comes from the Secret Source, contributes to the Digest, and appears in no stored value

**User Story:** As a Composition Author, I want a process-held secret mixed into every Digest, so that disclosure of the store alone does not give an attacker what an offline attack needs.

#### Acceptance Criteria

1. WHERE a Pepper is configured for the selected Hasher, THE Hashing Surface SHALL combine that Pepper with the submitted Plaintext before deriving a Digest.
2. WHERE a Pepper is configured for the selected Hasher, THE Hashing Surface SHALL record no part of that Pepper's value in the produced Digest.
3. THE Hashing Package SHALL take each Pepper value from the Secret Source.
4. IF a Key Entry records a Pepper value, THEN THE Hashing Package SHALL reject that Driver Configuration with a diagnostic naming the Key and omitting the recorded value.
5. WHERE a Key Entry declares a Pepper Identifier and the Secret Source supplies no value for that Pepper Identifier, WHEN a Composition Author constructs the Host, THE Host SHALL report a failure naming that Pepper Identifier.
6. WHERE a Pepper contributed to a Digest, THE Hashing Surface SHALL record that Pepper's Pepper Identifier in that Digest.
7. WHEN a Consumer Author submits a Plaintext for verification against a Digest recording a Pepper Identifier, THE Hashing Surface SHALL request the value for that Pepper Identifier from the Secret Source and combine that value with the submitted Plaintext.
8. IF a Consumer Author submits a Digest recording a Pepper Identifier the Secret Source supplies no value for, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming that Pepper Identifier.
9. WHERE a Digest records a Pepper Identifier that is not the Pepper Identifier the selected Key Entry declares, THE Hashing Surface SHALL report that Digest as an Outdated Digest.
10. WHERE no Pepper is configured for the selected Hasher, THE Hashing Surface SHALL derive each Digest from the submitted Plaintext alone.

### Requirement 17: No diagnostic, return value or output stream carries credential material

**User Story:** As a Reviewer, I want it to be structurally impossible for this member to put a Plaintext, a Digest, a Salt or a Pepper somewhere a person can read it, so that a stack trace in an incident channel is not a credential disclosure.

#### Acceptance Criteria

1. THE Hashing Package SHALL construct each diagnostic from values other than a Plaintext, a Digest, a Salt, a Pepper and a Pepper value.
2. THE Hashing Package SHALL carry on each diagnostic a stable identifier that distinguishes an unavailable Hasher, an unknown Key, a malformed Digest, a rejected Driver Configuration, a rejected Plaintext, an absent Pepper value and an implementation failure.
3. WHEN the algorithm implementation a Hasher uses raises an error, THE Hashing Package SHALL report a diagnostic naming the selected Hasher and the implementation-failure identifier.
4. THE Hashing Package SHALL write no record to a process output stream.
5. THE Hashing Package SHALL publish no operation that returns a Pepper value.
6. IF the Hashing Package publishes an operation that compares a Plaintext against a Digest without deriving a value from that Plaintext, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
7. THE Hashing Package SHALL publish each code example that checks a credential through the verification operation.
8. IF a test, a fixture or a documentation example within the Hashing Package records a literal Plaintext, Digest, Salt or Pepper value, THEN THE Workspace Quality Gate SHALL report a failure naming that file.

### Requirement 18: A Hasher is selected by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose the algorithm by naming a Key in configuration, so that moving from bcrypt to argon2 changes no call site.

Spec 013 criteria 7.1–7.7 fix the vocabulary these criteria use; spec 014 Requirement 6 is the worked instance of the same structure. Neither is restated here.

#### Acceptance Criteria

1. THE Hashing Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Hashing Port Type.
2. THE Hashing Package SHALL record one Key Entry for each Hasher the Hashing Package ships in that Keyed Provider Definition's Key Table.
3. THE Hashing Package SHALL declare the Hashing Port Type within the Hashing Package.
4. THE Hashing Package SHALL name the Hashing Port Type `Hasher`.
5. THE Hashing Package SHALL place each Hasher the Hashing Package ships in a directory named `drivers`.
6. THE Hashing Package SHALL record the Argon2 Hasher's Key as the Default Key.
7. THE Hashing Package's root entry point SHALL publish the Hashing Port Type, the Keyed Token, the published types and the errors.
8. IF the Hashing Package's root entry point registers an implementation of the Hashing Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the Hashing Package's Keyed Token from a second module, THE Hashing Package SHALL select that Key Entry's Hasher for that Key.
10. IF a module within the Hashing Package imports from a package under the `@nestjs` scope, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
11. IF the Hashing Package publishes a class that a Hasher the Hashing Package ships does not extend, THEN THE Workspace Quality Gate SHALL report a failure naming that class.

### Requirement 19: Three Hashers ship, each available before the first credential reaches it

**User Story:** As a Composition Author, I want a missing native dependency to fail the deployment rather than the first login, so that an unavailable algorithm is an outage I can see rather than one my users report.

#### Acceptance Criteria

1. THE Hashing Package SHALL ship the Argon2 Hasher, the Scrypt Hasher and the Bcrypt Hasher.
2. THE Scrypt Hasher SHALL require no package outside the runtime's own library.
3. WHERE a Key Entry names a Hasher whose algorithm implementation is absent, WHEN a Composition Author constructs the Host, THE Host SHALL report a failure naming that Hasher, that Key and the absent implementation.
4. THE Bcrypt Hasher SHALL record 72 bytes as its Maximum Plaintext Length.
5. WHEN a Consumer Author submits a Plaintext for verification against a Digest whose algorithm a Key Entry of the Key Table names, THE Hashing Surface SHALL derive its comparison value using the Hasher that Key Entry names.
6. IF a Consumer Author submits a Digest whose algorithm no Key Entry of the Key Table names, THEN THE Hashing Surface SHALL reject the operation with a diagnostic naming that algorithm and the Key List.
7. THE Hashing Package SHALL record in its `AGENTS.md` the reason the Argon2 Hasher's Key is the Default Key.
8. THE Argon2 Hasher SHALL derive each Digest using the argon2id variant.

### Requirement 20: A Digest describes itself, from itself

**User Story:** As a Consumer Author auditing a stored corpus, I want each Digest to report the algorithm and cost it was produced with, so that I can count how much of the corpus is behind before I raise the cost.

#### Acceptance Criteria

1. WHEN a Consumer Author submits a Digest for inspection, THE Hashing Surface SHALL return a Digest Description naming the algorithm recorded in that Digest.
2. WHEN a Consumer Author submits a Digest for inspection, THE Hashing Surface SHALL return a Digest Description naming each Cost Parameter recorded in that Digest.
3. THE Hashing Surface SHALL derive each Digest Description from the submitted Digest alone.
4. THE Hashing Surface SHALL return two Digest Descriptions naming two algorithms that are not equal for two Digests produced by two Hashers that are not equal.
5. THE Hashing Surface SHALL return two Digest Descriptions naming two algorithms that are not equal for two Digests recording two algorithm variants that are not equal.
6. IF a Consumer Author submits a value recording no algorithm the Hashing Package recognises, THEN THE Hashing Surface SHALL return a Digest Description reporting the algorithm as unrecognised.
7. THE Hashing Surface SHALL return each Digest Description carrying no Salt, no derived value and no Pepper value.

### Requirement 21: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, and its dependency cost stated rather than granted, so that a security approval is a decision someone made rather than a line someone added.

#### Acceptance Criteria

1. THE Hashing Package SHALL satisfy each criterion of spec 014 Requirement 10, with the Hashing Package as the subject of each criterion.
2. THE Hashing Package SHALL reference each algorithm implementation's version through an entry in the workspace's version catalog.
3. WHERE a Hasher the Hashing Package ships requires an algorithm implementation that runs an install script, THE Hashing Package SHALL record in its `AGENTS.md` that the implementation requires an install-script approval and that granting one is a human decision.
4. THE Hashing Package SHALL record in its `AGENTS.md` that the Hashing Package handles credential material and that no test, fixture, log or example within the Hashing Package records a Plaintext, a Digest, a Salt or a Pepper value.
5. IF the Hashing Package's manifest declares a dependency under the `@nestjs` scope, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.


### Requirement 22: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove the credential-path behaviour without waiting for real cost parameters and without holding a real credential, so that a green run means what it says and leaves nothing behind.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Hashing Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Hashing Package's tests SHALL configure each Cost Parameter at the least value that Cost Parameter's Cost Parameter Bounds admit.
3. WHEN a maintainer runs the Hashing Package's test task, THE Hashing Package's tests SHALL complete without a process other than the test runner.
4. THE Hashing Package's tests SHALL derive each Plaintext those tests submit from a value produced within the test run.
5. WHERE the algorithm implementation a Hasher requires is absent, WHEN a maintainer runs the Hashing Package's test task, THE Hashing Package's tests SHALL report the tests for that Hasher as skipped and report the remaining tests as passing.
6. THE Hashing Package SHALL publish a type-level assertion that the hashing operation's parameter list admits no Cost Parameter.
7. THE Hashing Package SHALL publish a type-level assertion that a Verification Result reporting a mismatch carries no Digest Description.
8. THE Hashing Package SHALL take the Secret Source from an injected dependency.

**Part C — The shared core**

### Requirement 23: One shared core serves both entry points

**User Story:** As a Security Reviewer, I want the secret, randomness and comparison primitives
implemented once for hashing and encryption, so that one review covers the code both
credential paths depend on.

#### Acceptance Criteria

1. THE Crypto Package SHALL resolve Pepper values and Data Key material through the one Secret Source port that the Shared Core publishes under the token `CRYPTO_SECRET_SOURCE`.
2. THE Crypto Package SHALL compare secret-derived byte sequences through the one constant-time comparison that the Shared Core implements.
3. THE Crypto Package SHALL draw Salts and Nonces through the one Random Source port that the Shared Core publishes.
4. WHERE a consumer imports only the `./encryption` entry point, THE Crypto Package SHALL load 0 modules that belong only to the `./hashing` entry points.
5. WHERE a consumer imports only the `./hashing` entry points, THE Crypto Package SHALL load 0 modules that belong only to the `./encryption` entry point.
6. IF a Hasher's optional peer dependency is absent, THEN THE Crypto Package SHALL continue to provide the `./encryption` entry point unchanged.

## Assumptions

Recorded in place of questions, for correction in one pass.

1. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** `packages/os/container/src/index.ts` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope` and the decorators, and `packages/os/container/src/` has no `keyed/` directory. **Requirement 9 is the only requirement that depends on them**, together with criteria 6.9 and 6.10's Host behaviour and criteria 2.5, 6.1 and 6.3's reliance on a Driver Configuration reaching a Driver. Requirements 1 through 5, 7, 8, 10 and 11 constrain the Encryption Port Type, the envelope, the Key Ring and the AES-GCM Driver, all of which are ordinary TypeScript over `node:crypto` and buildable today. The practical consequence is that the task plan orders Requirement 9 last and the member reaches a green `typecheck` before Requirement 9 is implementable.

2. **The member is the encryption half of ADR-0007's `crypto`, and its directory name is left to `spec-design`.** ADR-0007's Wave 3 table names `crypto`; `apps/academorix/docs/src/plans/os-package-roadmap.mdx:216` says the `encryption` → `crypto` mapping is the plan's inference and asks spec 020 to confirm it. This spec confirms the capability belongs in the security tier and takes no position on whether it lands at `packages/os/crypto` beside the hashing capability or at `packages/os/encryption` beside a separate `packages/os/hashing`. Nothing in the criteria depends on the answer: every criterion's subject is "the Encryption Package", which is one directory either way. **Correct this in one word if the answer is already decided.**

3. **Hashing is out of scope even though the roadmap groups it with encryption under spec 020.** One-way digests have different operations, different parameters and a different verification model; folding them in would double this document and put a password-verification failure mode beside a ciphertext-authentication failure mode in one Port Type. If the member is `crypto`, hashing is a second Keyed Token in the same member with its own spec.

4. **The AES-GCM Driver is the one Driver shipped, and the reference's AES-CBC driver is not carried over.** CBC with a bolted-on HMAC is authenticated only if the HMAC is computed over the right bytes with a separate key, and the reference does neither (defect 13). Shipping it would mean shipping a second construction whose only advantage is compatibility with records this repository has never written. **The one thing this forecloses is reading an existing CBC record**, and this repository has none.

5. **"Key" means spec 013's key throughout, and key material is always a "Data Key".** The two vocabularies collide directly — this is a keyed binding whose Driver Configuration contains keys — and INCOSE rule 4 admits one name per concept. The alternative, renaming spec 013's term locally, would break the shared vocabulary fourteen members read. The Glossary states the rule above its own table so a reader meets it before the first `Key`.

6. **Criterion 1.3 is stated over "one byte of the Authenticated Parts" rather than over a named test vector, and this is a deliberate weakening.** A test vector for an authenticated cipher is a key, a nonce, a plaintext and a ciphertext written down together, and `.agents/rules/secrets.md` forbids writing any of the four into a fixture. So the suite generates its inputs at run time from a seeded Random Source and asserts a property (criterion 11.8: every byte position flipped produces a Decryption Failure) rather than comparing against a recorded constant. **The cost is that this spec cannot require interoperability with an externally published vector**, which would be the strongest available check that the construction is the construction it claims to be. If that check is wanted, it needs a decision about where a published NIST vector may live in this repository, and that decision is not this spec's to make.

7. **The Encryption Budget's default value is deferred to design.** Criterion 2.6 requires a default to exist and names no number. The right number is a property of the construction and of the nonce length, not of this member's convenience, and the reference offers no precedent because it has no budget at all. Criterion 2.7's fail-closed behaviour is the part that is decided here.

8. **Failing closed at the Encryption Budget is deliberate and is the most disruptive criterion in this document.** Criterion 2.7 stops an Encryption Instance encrypting once its Primary Data Key has been used its budgeted number of times; criterion 2.8 keeps decryption working, so the failure is a write outage and not a read outage. The alternative — logging a warning and continuing — makes the budget advisory, and an advisory bound on nonce reuse is the same shape of gate as defect 4's `validateKey`: present, called, and unable to fail.

9. **The Key Identifier is a label a Composition Author chooses, not a value derived from the Data Key.** Deriving it would put a function of key material into every record, which is a property that needs an argument this spec would rather not have to make. A chosen label also makes criterion 5.5's diagnostic safe to print, which is what lets a rotation mistake be diagnosable at all — defect 9's silent `catch` is what the alternative looks like.

10. **A Decryption Failure carries no cause, with one stated exception.** Criteria 8.1 through 8.3 collapse wrong-key, modified and truncated into one observable outcome. Criterion 8.6 exempts the "no Key Ring Entry for this Key Identifier" case, because that is a configuration error in the reader rather than a property of the ciphertext, an attacker learns nothing from it that the envelope did not already tell them, and without it a rotation performed with the wrong Key Ring is indistinguishable from data corruption — which is exactly the position defect 8 leaves an operator in.

11. **A Deserialization Failure remains distinguishable, and this is safe only because of criterion 1.5.** After the Authenticator has accepted a Ciphertext Envelope, its Plaintext is one this Key Ring produced, so telling the caller that it did not parse reveals nothing an attacker could have caused. On an unauthenticated path the same distinction is an oracle, which is defect 11. The dependency runs one way and criterion 1.5 is what holds it: if a Driver ever authenticated after deserializing, criterion 8.4 would become false without any criterion's wording changing.

12. **The Ciphertext Envelope's Encoded Form is a single text form, and which one is design's choice.** Criterion 3.7 requires one form recordable in a text column; it names no alphabet. The reference used base64 of JSON, which is roughly a 2.4× expansion over the ciphertext and puts the Key Identifier behind a decode step — criterion 5.8 requires reading the Key Identifier without decrypting, and a design that satisfies it cheaply is worth more than matching the reference's shape.

13. **`contributeKeys` is how an external-service Driver arrives later, and this spec does not reserve a Key name for it.** Criterion 9.9 admits a contributed Key Entry, and that is the whole extension mechanism; the reference's `EncryptionFactory.register()` — a mutable map on a constructed object — is what criterion 9.9 replaces, and ADR-0038 Decision 3 is the decision that replaces it.

14. **Re-encryption is a call-site loop, not an operation of the Encryption Surface.** Criterion 5.7 states what happens when a Consumer Author re-encrypts a recovered Plaintext; it does not require a bulk re-encryption operation, because iterating a store is the caller's job and the shape of that iteration is entirely the caller's schema. Criterion 5.8 is what makes the loop writable: a caller can find the records still recording a Retired Data Key's Key Identifier without decrypting any of them.

15. **Requirement 11's criterion 11.6 states a timing property that no unit test fully verifies.** A constant-time comparison is observable in principle and unstably measurable in a JIT-compiled runtime in practice. The criterion is written so that a reviewer can check it by reading which comparison is used, and design owes a named, documented comparison rather than a benchmark. Stating it and admitting the limit is better than omitting it — the reference's `timingSafeEqual` call in `aes-cbc.driver.ts:214` shows the author knew, and its `verifyMac` still leaked the length through an early return on mismatched buffer lengths.

### Assumptions — hashing (former spec 018)


Recorded in place of questions, for correction in one pass.

1. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** Requirement 18 in full, criteria 15.1, 15.2, 15.4, 15.6, 16.3, 16.5, 19.3 and 19.6 depend on them, because each names a Key Entry, a Key Table, a Key List or Host-construction validation. Requirements 1, 2, 3, 6 and 9, and criteria 15.7 through 15.10, constrain the Hashing Port Type and the three Hashers, which are ordinary TypeScript and buildable today. The practical consequence is the same as spec 014's: the task plan orders the keyed work last, and the member reaches a green `typecheck` before it. If spec 013's Key Entry shape moves, the criteria named above move with it and nothing else does.

2. **This capability is its own member at `packages/os/hashing`, and ADR-0007 needs an amendment to say so.** ADR-0007's Wave 3 table names `crypto` and no `hashing`; ADR-0038 names `hashing` as one of the seven `Manager<T>` packages. The two cannot both be right. This spec takes the separate member because the **Out of scope** reason stands on its own — a member that hashes a password and a cache key invites the first to be configured like the second — and because ADR-0038's remedy is addressed to `hashing` by name. **This is the one decision in this document that a reader should challenge first**, and the correction is cheap while `design.md` is unwritten and expensive afterwards. If the answer is `crypto`, every `THE Hashing Package` criterion survives unchanged with a different member path and a different scope name.

3. **The Hashing Port Type is `Hasher`.** ADR-0038 Amendment 1 requires the capability word and gives `Cache`, `Filesystem`, `RateLimiter` as the pattern — two nouns and one agent noun, the agent noun being the one whose capability is a gerund. "Hashing" is a gerund, so `Hasher` is the analogue of `RateLimiter`, and it is `IHasher` with the prefix the Amendment rejects removed rather than a new invention. Criterion 18.4 records the resulting name so a reviewer has one checkable answer rather than a rule to re-derive. `Hashing` was the alternative and reads as an activity rather than a thing a variable holds.

4. **"Less Work" in Requirement 14 is comparable only within one algorithm, and a cross-algorithm Digest is outdated by criterion 14.4 rather than by comparison.** Comparing argon2's memory cost against bcrypt's round count has no defensible answer, so the spec does not ask for one: a Digest from a different algorithm than the selected Hasher's is outdated because the configuration named a different algorithm, which is a decision the Composition Author already made. Within one algorithm, "more Work" is the ordering the algorithm's own parameters define, which the design must state per Hasher.

5. **Verification is an operation that returns both a match outcome and an outdated outcome, rather than two operations.** Criterion 14.6 keeps the standalone query available for auditing a corpus, and criterion 14.6 binds the two to the same answer. The single operation is what makes the upgrade-on-login pattern hard to forget, which defect 6 shows is the failure mode: the reference has every part of the mechanism and no operation that composes them.

6. **Criterion 13.3's constant-time obligation is stated as a property and deliberately names no mechanism.** A test cannot prove the absence of a timing channel, so `design.md` owes a Correctness Property and a construction argument — which comparison primitive, applied to which two values of equal, parameter-determined length — rather than a test that measures. This is the criterion most likely to be satisfied in letter and violated in fact, which is why the lifecycle path above refuses to skip the design gate.

7. **A Pepper Identifier is recorded in the Digest, in plain form.** This is a deliberate trade: it discloses which of several Peppers produced a Digest, which is negligible, and it is what makes rotation expressible at all — criterion 16.7 can request the right value and criterion 16.9 can mark the corpus outdated as it rotates. The alternative, an anonymous Pepper, makes a rotation an irreversible mass lockout. If the repository owner prefers no Pepper support in this member at all, criteria 16.1 through 16.10 and Requirement 17's Pepper clauses come out together and nothing else moves.

8. **No Pepper value, and no example of one, appears anywhere in this document, and none will appear in a fixture.** Criterion 17.8 makes that a gate rather than a habit. `.agents/rules/secrets.md` makes setting a value a human's job; this spec requires only that the package take one from the Secret Source.

9. **The Bcrypt Hasher ships for verification of an existing corpus and for new Digests both, with the Argon2 Hasher as the Default Key.** Dropping bcrypt entirely would be cleaner and would make criterion 19.5's cross-algorithm verification unreachable by any real migration, which is the case that path exists for. The Maximum Plaintext Length of 72 bytes in criterion 19.4 is bcrypt's own constraint, made an explicit rejection by criterion 12.6 rather than a silent truncation.

10. **Two rules this task named as `.agents/rules/*` do not exist there.** `not-built-yet.md` and `module-boundary.md` are in the user's global `~/.claude/rules/`, not in this repository's `.agents/rules/`, which holds `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md`. Spec 014 cites `.agents/rules/module-boundary.md`, and that citation does not resolve. This document cites both at their real paths. CLAUDE.md's "a rule with a wrong claim is worse than no rule" is why this is recorded rather than silently corrected: either the two rules should be copied into `.agents/rules/` so the repository is self-contained, or spec 014's citation should be fixed. That is a repository decision, not this spec's to take.

11. **No catalog version is proposed for any algorithm implementation, and no `allowBuilds` entry is proposed.** `.agents/rules/versions.md` requires the catalog entry and calls `allowBuilds` a security approval; criterion 21.2 requires the entry to exist and criterion 21.3 requires the approval question to be written down. A native argon2 binding runs an install script; whether this repository accepts that cost is a decision with a written reason beside the other five in `pnpm-workspace.yaml`, taken by a human. A pure-JavaScript argon2 implementation would avoid the question at a cost in derivation speed — that comparison is `design.md`'s research summary, not this document's.

12. **The reference's `analyzeHash` becomes Requirement 20 and loses its two notions of validity.** The reference reports a bcrypt Digest valid by a hard-coded string length and an argon2 Digest valid by a part count, neither documented. Criterion 20.6 replaces "valid" with "unrecognised", which is the only question an inspection operation can answer from a string; whether a Digest verifies is Requirement 13's question and needs a Plaintext.

13. **Criterion 18.11 forbids an exported base class no shipped Hasher extends, rather than forbidding a base class.** Defect 5 is not that the reference had a base class; it is that it had an unreachable one carrying the security-critical helper. A base class every Hasher extends is a design choice this spec leaves to `design.md`; an exported one nothing extends is a false signal to a reviewer, and that is what the gate catches.

## Amendments

### Amendment 1 — consolidation into `@stackra/crypto` (2026-09-25)

**Decided by:** the repository owner, in session. It is recorded in
`apps/academorix/docs/src/adr/0055-crypto-and-events-consolidation.md`.

- **Placement.** The member is `packages/os/crypto` (`@stackra/crypto`). Encryption is `./encryption`.
  Hashing is `./hashing` plus `./hashing/argon2`, `./hashing/scrypt`, `./hashing/bcrypt` and
  `./hashing/keyed`. `bcryptjs` is an optional peer dependency.
- **Build rule.** Each tsdown entry has a flat key and its own source file with a distinct name, for
  example `src/encryption.ts` and `src/hashing.ts`, never two `index.ts` files. Exports point at
  `.mjs` and `.d.mts`.
- **Superseded assumptions.** Any former-018 or former-020 assumption that the member is
  `packages/os/hashing`, `packages/os/encryption` or undecided is superseded, and so is any
  assumption that a membership ADR is needed.
- **Build order.** The Shared Core and the hashing entry points come first, and encryption follows.

## Quality Rules Applied To This Document

| Rule                        | How it was applied                                                                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active voice                | Every criterion's subject is a Glossary term that acts.                                                                                                    |
| No vague terms              | No banned adjective appears; every bound is a count, a declared length, or a named outcome.                                                                |
| No pronouns                 | Nouns are repeated rather than referenced.                                                                                                                 |
| Consistent terminology      | One name per concept, matching the Glossary, every time — including the `Key` / `Data Key` separation the Glossary's note fixes.                           |
| Explicit conditions         | Triggers and states are stated, never implied by a requirement's title.                                                                                    |
| Measurable criteria         | Each criterion names an outcome a test can assert without asking a question. Criterion 11.6 is the stated exception; Assumption 15 records why it is kept. |
| One thought per requirement | No criterion joins two independently testable behaviours.                                                                                                  |
| No escape clauses           | None appears.                                                                                                                                              |
| No absolutes                | Bounded statements throughout; "each" quantifies over a named finite set.                                                                                  |
| Solution-free               | See the stated exceptions below.                                                                                                                           |
| Prefer positive statements  | Prohibitions are written as rejection behaviours with a named subject and a named report.                                                                  |

Three rules carry a stated exception, so a reviewer does not read an exception as a miss.

**Solution-free.** Four kinds of name appear in criteria because in each case the name _is_ the externally fixed contract, which is the exemption INCOSE rule 10 states and which spec 014's Quality Rules section sets the precedent for in this repository.

1. **`drivers`** in criterion 9.6 — spec 013 criterion 7.5 fixes the word for fourteen members and gates it.
2. **The task names and the `"."` entry point** in criteria 10.1 and 10.5 — `.agents/rules/task-vocabulary.md` fixes the names Turborepo schedules by, and ADR-0022 fixes the entry point.
3. **`@nestjs/`** in criterion 10.8 — `.agents/rules/not-built-yet.md` names the package scope, and a criterion that gated "a Nest.js layer" without naming what is imported would not be checkable.
4. **AES in Galois/Counter Mode**, in the AES-GCM Driver's Glossary entry and criterion 9.2. This is the load-bearing exception and it is the reason the risk class is critical: a Ciphertext Envelope's Algorithm Identifier is read by a process that will run years after this document, so the construction is not an implementation choice a later design may revise — it is the contract. Every criterion _about_ the construction (1.3, 1.5, 3.3, 8.2) is stated over behaviour rather than over the algorithm, so a second Driver satisfies them without reopening any of them.

**One thought per requirement.** Criterion 1.5 states the ordering of authentication and plaintext-derived outcomes separately from criterion 1.3's refusal, although one decryption performs both. They are separated because a Driver that reports the Decryption Failure _after_ deserializing passes 1.3 and is an oracle, which is defect 11 in a smaller form — and because criterion 8.4's safety depends on 1.5 rather than on 1.3, as Assumption 11 records.

**Measurable criteria.** Criterion 11.6 asks for a timing property that a unit test cannot decide. It is kept because the alternative is silence on the one property whose absence the reference demonstrates is easy to miss, and Assumption 15 states what a reviewer checks instead.
