# Implementation Plan

## Overview

This plan builds `@stackra/crypto`, one workspace member with two capabilities and one shared core. **Encryption** (Requirements 1–11) turns a Plaintext into a Ciphertext Envelope authenticated and bound to an Associated Data context, turns it back, and reads which Data Key protects an envelope without holding any Data Key. **Hashing** (Requirements 12–22) turns a credential into a Digest, verifies a credential against a Digest **and reports in the same answer whether that Digest is behind the configuration**, and describes a Digest from the Digest alone. The **Shared Core** (Requirement 23) holds the Secret Source port under `CRYPTO_SECRET_SOURCE`, the Random Source port under `CRYPTO_RANDOM_SOURCE`, the one constant-time comparison, and the strict Base64 codecs with the secret-name rule.

**Ordering is dictated by two blocked seams and one ordering constraint.** `defineKeyed` and `defineDriver` (spec 013) do not exist: 8 files marked blocked in the design cannot be built until then. The design pins the Ciphertext Envelope's encoded form as a published contract that survives format changes, so criterion 5.8 reads the Key Identifier without decrypting. This makes the envelope reader and writer early-wave material. The single indistinguishable Decryption Failure (Requirement 8) is a property of the error class's arity, so it precedes any decrypt task. The Key Ring admission (Requirement 6) is a structural prerequisite of decrypt. So tasks 1–17 build both capabilities to green before `defineKeyed` lands. Tasks 18–19 add the blocked keyed wrappers, the two `*-keyed` entry source files and their tests.

**Amendment 1 order within each wave:** Shared Core first (because both capabilities import it), then hashing (because it uses WebCrypto through Shared Core), then encryption (because it uses the same infrastructure), then configuration.

**Entry source files follow the design's nine-entry table:** `src/index.ts` (Shared Core only), `src/encryption.ts`, `src/encryption-keyed.ts`, `src/hashing.ts`, `src/hashing-argon2.ts`, `src/hashing-scrypt.ts`, `src/hashing-bcrypt.ts`, `src/hashing-keyed.ts`, `src/testing.ts`. There are no per-directory `index.ts` barrels.

**Counts.** 89 leaf tasks, of which 15 are optional. 4 checkpoints. 10 waves, contiguous from 0. Waves 0–7 are buildable today; waves 8–9 hold the spec-013-blocked keyed material.

## Tasks

- [ ] 1. Shared Core — Errors, tokens and ports
  - [ ] 1.1 Write `src/core/errors/crypto.error.ts` as abstract `CryptoError` carrying a readonly `code` field naming `STACKRA_{CRYPTO|ENCRYPTION|HASHING}_*`, and `src/core/errors/secret-source-failed.error.ts` (`STACKRA_CRYPTO_SECRET_SOURCE_FAILED`) carrying the failed Secret Name only _Requirements: 7.3, 7.7, 7.8_
  - [ ] 1.2 Write `src/core/secret/secret-source.interface.ts` declaring `get(name): string | undefined`, `src/core/secret/crypto-secret-source.token.ts` exporting `CRYPTO_SECRET_SOURCE` with Token Identity `"CryptoSecretSource"`, and `src/core/random/random-source.interface.ts` declaring `bytes(length): Uint8Array` _Requirements: 23.1, 23.3, 7.4_
  - [ ] 1.3 Write `src/core/secret/secret-name.ts` exposing `SECRET_NAME_PATTERN` (ASCII letter start, then letters/digits/underscore, 1–128 chars) and `isSecretName(value): boolean` _Requirements: 6.1, 16.4_
  - [ ] 1.4 Write `src/core/random/crypto-random-source.token.ts` exporting `CRYPTO_RANDOM_SOURCE` with Token Identity `"CryptoRandomSource"` _Requirements: 2.10, 23.3_

- [ ] 2. Shared Core — Strictly typed byte codecs and the constant-time comparison
  - [ ] 2.1 Write `src/core/bytes/base64.ts` with strict RFC 4648 §4 encode/decode (reject non-alphabet, reject canonical-mismatch) and expose the one decoder with no Buffer—use `Uint8Array` and `TextEncoder`/`TextDecoder` only _Requirements: 6.4, 10.2, 23.2, 11.5_
  - [ ] 2.2 Write `src/core/bytes/base64url.ts` with strict RFC 4648 §5 unpadded encode/decode, rejecting padding and non-alphabet _Requirements: 3.9, 10.2_
  - [ ] 2.3 Write `src/core/bytes/utf8.ts` with `encodeUtf8`, `decodeUtf8` (fatal), `utf8ByteLength`, using only `TextEncoder`/`TextDecoder` _Requirements: 12.1, 12.6, 12.7, 13.7_
  - [ ] 2.4 Write `src/core/bytes/zero.ts` as `zero(buffer): void` overwriting a Uint8Array with zeros in a `finally` block _Requirements: 7.5, 12.8, 23.1_
  - [ ] 2.5 Write `src/core/bytes/constant-time-equal.ts` as `constantTimeEqual(a, b): boolean` with no early return on mismatch, no length-dependent allocation, throwing on unequal lengths before the loop — internal, exported from no entry point _Requirements: 13.3, 17.6, 23.2_
  - [ ] 2.6* Write `src/core/bytes/__tests__/constant-time-equal.test.ts`, `base64.test.ts`, `base64url.test.ts` and `utf8.test.ts` covering base64 round-trips with round-trip canonicality, base64url without padding, UTF-8 round-trips and fatal decoding, zero-fill, and constant-time comparison's length check _Requirements: 6.4, 10.2, 23.2, 2.1, 2.2, 13.3_

- [ ] 3. Shared Core — Secret resolution and WebCrypto access
  - [ ] 3.1 Write `src/core/secret/resolve-secret.ts` as the ONE call site of `SecretSource.get(name)`, wrapping a raising port as `SecretSourceFailedError` _Requirements: 7.4, 23.1_
  - [ ] 3.2 Write `src/core/secret/key-encoding.ts` with `decodeKeyEncoding(text): Uint8Array` using strict padded base64, a three-step check (decode, length, re-encode), and one return path _Requirements: 6.4, 10.2_
  - [ ] 3.3 Write `src/core/secret/import-secret-key.ts` as `importSecretKey(name, algorithm, extractable, keyUsages)` calling resolve → decode → check → subtle.importKey(non-extractable) → zero(bytes) in finally — the constructor for both Data Keys and Peppers _Requirements: 7.5, 23.1, 16.6, 16.7_
  - [ ] 3.4 Write `src/core/webcrypto/subtle.ts` as ONE reference to `globalThis.crypto.subtle`, throwing at first use if absent; `src/core/webcrypto/webcrypto.types.ts` with `CryptoKey`, `AesGcmParams`, `HmacImportParams` aliases _Requirements: 11.5_
  - [ ] 3.5* Write `src/core/secret/__tests__/secret-name.test.ts`, `resolve-secret.test.ts`, `key-encoding.test.ts`, `import-secret-key.test.ts` and `src/core/errors/__tests__/crypto-errors.test.ts` for resolve-secret error wrapping, key-encoding three-step validation, import-secret-key zeroing in finally, and webcrypto availability _Requirements: 7.4, 7.5, 6.4, 11.5_

- [ ] 4. Encryption — The Ciphertext Envelope codec (Requirement 3, fully authenticated contract)
  - [ ] 4.1 Write `src/encryption/envelope/envelope-version.type.ts` as the literal `"SE1"` and `src/encryption/envelope/algorithm-identifier.type.ts` as the literal `"A256GCM"` _Requirements: 3.5, 3.9_
  - [ ] 4.2 Write `src/encryption/envelope/envelope-header.interface.ts` and `src/encryption/envelope/envelope-codec.interface.ts` with serialize/parse contract _Requirements: 3.1, 3.9_
  - [ ] 4.3 Write `src/encryption/envelope/envelope-se1.codec.ts` implementing SE1: `serialize({ version, keyIdentifier, algorithm, body }): string` returns `"SE1.⟨b64url(keyId)⟩.⟨algorithm⟩.⟨b64url(body)⟩"` and `parse(encoded): EnvelopeHeader | undefined` _Requirements: 3.1, 3.7, 3.9, 5.8_
  - [ ] 4.4 Write `src/encryption/envelope/envelope-registry.ts` as frozen `Map<EnvelopeVersion, EnvelopeCodec>` with one SE1 entry and no default branch _Requirements: 3.6, 3.9_
  - [ ] 4.5 Write `src/encryption/envelope/canonical-header.ts` as `canonicalBytes(version, keyId, algorithm, associatedData)`: the Envelope Header's canonical form (`0x00`-separated), then 32-bit big-endian length and Associated Data bytes _Requirements: 3.3, 4.1, 4.2, 4.3, 4.4_
  - [ ] 4.6 Write `src/encryption/envelope/read-envelope-header.ts` as `readEnvelopeHeader(encodedForm): { version, keyIdentifier } | UnknownEnvelopeVersionError` — pre-Key Phase output _Requirements: 5.8_
  - [ ] 4.7* Write `src/encryption/envelope/__tests__/envelope-se1.codec.test.ts`, `envelope-registry.test.ts`, `canonical-header.test.ts` and `read-envelope-header.test.ts` for SE1 codec round-trips with four segments, registry frozen mapping, canonical header construction, and reading the header without the body _Requirements: 3.1, 3.7, 3.9, 5.8, 4.1, 4.2, 4.3, 4.4_

- [ ] 5. Encryption — Plaintext serialization and the constant Decryption Failure (Requirement 8 foundation)
  - [ ] 5.1 Write `src/encryption/plaintext/to-plaintext-bytes.ts` as `toPlaintextBytes(plaintext): Uint8Array` with `JSON.stringify` + `TextEncoder`, throwing `UnserializablePlaintextError` with operation name on cycle or non-serializable value _Requirements: 1.1, 1.6, 7.6_
  - [ ] 5.2 Write `src/encryption/plaintext/from-plaintext-bytes.ts` as `fromPlaintextBytes(bytes, guard?)` with `JSON.parse` on UTF-8, catching `SyntaxError` as `DeserializationFailedError` _Requirements: 1.8, 8.4_
  - [ ] 5.3 Write `src/encryption/errors/encryption.error.ts` abstract carrying `code: STACKRA_ENCRYPTION_*`, `src/encryption/errors/decryption-failure.error.ts` abstract as the one outcome, and `src/encryption/errors/undecryptable-envelope.error.ts` as the Constant Failure with zero arguments and a module-level frozen message _Requirements: 8.1, 8.2, 8.3_
  - [ ] 5.4 Write error classes under `src/encryption/errors/`: `unknown-envelope-version.error.ts`, `unknown-key-identifier.error.ts`, `deserialization-failed.error.ts`, `unserializable-plaintext.error.ts`, `key-ring-rejected.error.ts`, `encryption-budget-exhausted.error.ts` — no barrel; `src/encryption.ts` re-exports each class _Requirements: 1.6, 3.5, 5.5, 5.6, 8.6, 2.7, 6.9_
  - [ ] 5.5* Write `src/encryption/plaintext/__tests__/to-plaintext-bytes.test.ts`, `from-plaintext-bytes.test.ts`, `src/encryption/errors/__tests__/encryption-errors.test.ts` and the type-level assertion `src/encryption/__tests__/decryption-failure.test-d.ts` (a Decryption Failure's keys are exactly `code`, `message`, `name`, `stack` — no Plaintext) exercising serialization failures, deserialization catches, Constant Failure's zero-argument shape _Requirements: 1.6, 1.8, 8.1, 8.2, 8.3, 8.5, 11.7_

- [ ] 6. Encryption — Key Ring admission and the one Encryption Budget counter (Requirement 6, 2.5–2.9)
  - [ ] 6.1 Write `src/encryption/encryption.interface.ts` declaring the Port Type with `encrypt(plaintext, options?)`, `decrypt(encoded, options?)` async, and `keyIdentifierOf(encoded): string` sync — no Data Key field — plus `src/encryption/encrypt-options.interface.ts`, `src/encryption/decrypt-options.interface.ts` and `src/encryption/plaintext.type.ts` _Requirements: 9.3, 9.4, 7.1, 7.2, 7.6_
  - [ ] 6.2 Write `src/encryption/key-ring/key-ring-entry-config.interface.ts` as `{ id, secret, primary?, encryptionBudget? }` where `secret` is a Secret Name _Requirements: 6.1, 23.1_
  - [ ] 6.3 Write `src/encryption/key-ring/key-ring.interface.ts` as internal (exported from no entry point), holding per-entry the Key Identifier, non-extractable `CryptoKey`, Encryption Budget and whether primary _Requirements: 6.1, 6.2_
  - [ ] 6.4 Write `src/encryption/key-ring/admit-key-ring.ts` in fixed order: for each entry check Secret Name valid, resolve secret, import as non-extractable CryptoKey, check Encryption Budget > 0, then check one primary entry, no duplicate Key Identifiers, no empty Key Identifiers — all in one pass, collecting every rejection and throwing `KeyRingRejectedError` or `SecretSourceFailedError` _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.11_
  - [ ] 6.5 Write `src/encryption/key-ring/create-encryption-counter.ts` returning `{ read(): number; increment(): void }` where increment throws `EncryptionBudgetExhaustedError` on overflow _Requirements: 2.5, 2.6, 2.7, 2.8, 2.9_
  - [ ] 6.6* Write `src/encryption/key-ring/__tests__/admit-key-ring.test.ts` and `create-encryption-counter.test.ts` covering admission validation order, rejection collection, one primary enforcement, Key Identifier checks, Encryption Budget incrementing and exhaustion _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 2.5, 2.6, 2.7, 2.8, 2.9_

- [ ] 7. Encryption — AES-GCM driver and the one Encryption instance
  - [ ] 7.1 Write `src/encryption/drivers/aes-gcm/aes-gcm-config.interface.ts` as `{ keyRing: KeyRingEntryConfig[] }` _Requirements: 2.5_
  - [ ] 7.2 Write `src/encryption/aead-primitive.interface.ts` declaring `importKey(config)`, `seal(input)`, `open(input)` async where Seal Input has `{ plaintext, nonce, additionalData?, key }` and Open Input has `{ ciphertext, nonce, authenticator, additionalData?, key }` _Requirements: 3.1_
  - [ ] 7.3 Write `src/encryption/drivers/aes-gcm/aes-gcm.primitive.ts` — the ONE `subtle.encrypt`/`subtle.decrypt` call site, AES-256-GCM with WebCrypto params `{ name, iv, additionalData, tagLength: 128 }`, declaring the Driver's Key Length (32), Nonce Length (12) and Algorithm Identifier (`"A256GCM"`); the Authenticator is compared only inside WebCrypto's AES-GCM open, never by a comparison in `src/encryption/` _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 3.2, 3.3, 4.1, 9.10, 11.6_
  - [ ] 7.4 Write `src/encryption/create-aead-encryption.ts` as `createAeadEncryption(config, secretSource, randomSource)` returning an `Encryption` instance: (Pre-Key Phase → Envelope parsing → Key lookup) → (Canonical Header) → (AEAD open) → (Deserialization); a value that is not a Ciphertext Envelope collapses to the Constant Failure, and decryption depends only on the Key Ring Entry, so a second instance with an equal entry reads the envelope _Requirements: 1.1, 1.5, 1.7, 3.1, 3.2, 3.3, 3.4, 3.8, 4.1, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.8, 8.4, 11.3_
  - [ ] 7.5 Write `src/encryption/drivers/aes-gcm/create-aes-gcm-encryption.ts` as a plain factory `(config, secretSource, randomSource): Promise<Encryption>` calling `admit-key-ring` and `createAeadEncryption` — a Key Ring Rejection throws before any instance exists — buildable today _Requirements: 2.5, 2.6, 2.10, 6.10, 9.6_
  - [ ] 7.6* Write `src/encryption/drivers/aes-gcm/__tests__/aes-gcm.primitive.test.ts`, `round-trip.test.ts`, `byte-flip.test.ts` (every byte position of the Authenticated Parts), `rotation.test.ts`, and `src/encryption/__tests__/create-aead-encryption.test.ts`, `ordering.test.ts`, `indistinguishability.test.ts` covering round-trip, zero-length plaintext, byte-flip detection, truncation detection, non-envelope input, authentication-before-deserialization ordering, rotation with old keys readable, second-instance decryption, Key Ring Rejection constructing no instance, declared Driver parameters, the reviewed absence of an authenticator comparison, Associated Data binding, Key Identifier reporting without decryption, and per-entry Encryption Budget independence _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.8, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 6.10, 9.10, 11.6, 11.8_

- [ ] 8. Checkpoint: Encryption capabilities 1–5, 7, 8, 11 pass, with Requirement 6 (Key Ring) complete

- [ ] 9. Hashing — Shared Core extension (runtime `node` for hashing) and the constant-time comparison caller
  - [ ] 9.1 Write `src/core/random/system-random-source.ts` as the production `RandomSource` calling `crypto.getRandomValues`, chunking requests above 65536 bytes — the ONE getRandomValues call site _Requirements: 11.3, 11.5, 23.3_
  - [ ] 9.2* Write `src/core/random/__tests__/system-random-source.test.ts` covering chunking above 65536 bytes, run in the runtime `node` test context with no process other than the test runner _Requirements: 11.3, 23.3_

- [ ] 10. Hashing — Cost parameters, validation and the three parsed digest shapes
  - [ ] 10.1 Write `src/hashing/cost-parameters.type.ts`, `src/hashing/resolved-cost-parameters.type.ts` (post-validation, no optional field), `src/hashing/parsed-digest.interface.ts` (internal), `src/hashing/algorithm-name.type.ts` and `src/hashing/hasher-driver-config.interface.ts` _Requirements: 14.7, 15.1_
  - [ ] 10.2 Write `src/hashing/work-vector.type.ts` as a tuple type for componentwise comparison _Requirements: 14.1, 14.2, 14.3, 14.5_
  - [ ] 10.3 Write `src/hashing/cost-parameter-bounds.ts` with bounds + defaults per algorithm (OWASP floors: argon2 m/t/p, scrypt N/r/p, bcrypt cost), and `src/hashing/resolve-cost-parameters.ts` validating each parameter against bounds _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.9_
  - [ ] 10.4 Write `src/hashing/compare-work.ts` as componentwise strict comparison over the Work Vector, returning outdated boolean _Requirements: 14.1, 14.2, 14.3, 14.5_
  - [ ] 10.5 Write `src/hashing/check-plaintext.ts` checking length (no maximum check here; that applies only at the two verify sites) and fatal UTF-8 decode _Requirements: 12.6, 12.7, 13.7, 19.1_
  - [ ] 10.6 Write parsers: `src/hashing/drivers/argon2/parse-argon2-digest.ts`, `src/hashing/drivers/scrypt/parse-scrypt-digest.ts`, `src/hashing/drivers/bcrypt/parse-bcrypt-digest.ts` each returning `ParsedDigest` over the three PHC formats, plus `argon2-parameters.interface.ts`, `scrypt-parameters.interface.ts` and `bcrypt-parameters.interface.ts` in the same directories _Requirements: 20.1, 20.2, 20.3_
  - [ ] 10.7* Write `src/hashing/__tests__/compare-work.test.ts`, `check-plaintext.test.ts`, `resolve-cost-parameters.test.ts` and `src/hashing/drivers/{argon2,scrypt,bcrypt}/__tests__/parse-*-digest.test.ts` covering cost parameter bounds validation, Work Vector componentwise comparison, digest parsing for each algorithm _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.9, 14.1, 14.2, 14.3, 14.5, 20.1, 20.2, 20.3_

- [ ] 11. Hashing — The three Hashers and the Availability Probe
  - [ ] 11.1 Write `src/hashing/drivers/argon2/argon2-hasher.ts` deriving with the argon2id variant through `argon2-derive.ts` using the Key Entry's Cost Parameters and a fresh Salt of at least 16 bytes recorded in the Digest with the algorithm and parameters; `verify` re-derives and calls `constantTimeEqual`, wraps an implementation error as `ImplementationFailureError`, reports outdatedness without producing a replacement Digest, `isOutdated` agrees with `verify`, and no copy of Plaintext or Digest is held after return; no per-call cost override _Requirements: 19.1, 12.2, 12.3, 12.4, 12.5, 12.8, 13.1, 13.2, 13.3, 13.5, 13.6, 14.6, 14.7, 14.8, 15.7, 19.8, 22.4_
  - [ ] 11.2 Write `src/hashing/drivers/scrypt/scrypt-hasher.ts` deriving through `scrypt-derive.ts` with the same contract as 11.1 (Key Entry Cost Parameters, fresh ≥16-byte Salt, self-describing Digest, re-derive and `constantTimeEqual`, implementation-failure wrapping, no replacement Digest, no retained copy) _Requirements: 19.1, 12.2, 12.3, 12.4, 12.5, 12.8, 13.1, 13.2, 13.3, 13.5, 13.6, 14.6, 14.7, 14.8, 15.7_
  - [ ] 11.3 Write `src/hashing/drivers/bcrypt/bcrypt-hasher.ts` calling bcryptjs via a `BcryptHasher` with the same contract as 11.1; `bcrypt-base64.ts` converts to bcrypt's "./A–Za–z0–9" salt string from `RandomSource` _Requirements: 19.1, 19.2, 12.2, 12.3, 12.4, 12.5, 12.8, 13.1, 13.2, 13.3, 13.5, 13.6, 14.6, 14.7, 14.8, 15.7_
  - [ ] 11.4 Write `src/hashing/drivers/argon2/argon2-availability.ts` (`typeof crypto.argon2 === "function"`) and `src/hashing/drivers/scrypt/scrypt-availability.ts` as probes running at Host construction _Requirements: 19.3_
  - [ ] 11.5 Write derivation files: `src/hashing/drivers/argon2/argon2-derive.ts` (importer 1 of `node:crypto`), `src/hashing/drivers/scrypt/scrypt-derive.ts` (importer 2 of `node:crypto`), both separate from hasher logic _Requirements: 11.3, 11.4_
  - [ ] 11.6 Write `src/hashing/drivers/bcrypt/bcrypt-availability.ts` with dynamic `import()` of bcryptjs, the ONLY reference to it, inside the Availability Probe only _Requirements: 23.6, 19.3_
  - [ ] 11.7* Write `src/hashing/drivers/argon2/__tests__/argon2-hasher.test.ts`, `src/hashing/drivers/scrypt/__tests__/scrypt-hasher.test.ts` and `src/hashing/drivers/bcrypt/__tests__/bcrypt-hasher.test.ts`, configured at the least Cost Parameters the bounds admit, covering hash round-trip for each algorithm, match/mismatch, two Digests of one Plaintext differing, recorded algorithm/parameters/Salt length, full-Plaintext derivation, argon2id, implementation-failure distinguishable from mismatch, outdated detection for cost changes with no replacement Digest, `isOutdated` agreeing with `verify`, and the bcrypt suite reported skipped when bcryptjs is absent _Requirements: 19.1, 19.2, 19.3, 12.2, 12.3, 12.4, 12.5, 12.8, 13.1, 13.2, 13.3, 13.5, 13.6, 14.6, 14.7, 14.8, 15.7, 19.8, 22.2, 22.4, 22.5_

- [ ] 12. Checkpoint: All three hashers pass with Availability Probe enforcement

- [ ] 13. Hashing — Verification with Pepper support and algorithm dispatch
  - [ ] 13.1 Write `src/hashing/pepper/pepper-envelope.ts` reading/writing `$sh1$⟨pepper-id⟩$⟨algorithm-encoding⟩` only when Pepper contributed _Requirements: 16.6, 16.7, 16.8, 16.9_
  - [ ] 13.2 Write `src/hashing/pepper/pepper-key-cache.ts` holding Secret Name → non-extractable HMAC-SHA-256 CryptoKey, filled at construction and on demand through `importSecretKey` over the injected `CRYPTO_SECRET_SOURCE` — no environment, file or argument read _Requirements: 16.5, 16.6, 16.7, 16.8, 22.8_
  - [ ] 13.3 Write `src/hashing/pepper/with-pepper.ts` wrapping the verification chain, extracting Pepper Envelope, resolving and caching Pepper key, applying HMAC on the submitted Plaintext (32 bytes), then calling the inner hasher; with no Pepper configured it passes the Plaintext through unchanged _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10_
  - [ ] 13.4 Write `src/hashing/describe-digest.ts` as `describeDigest(digest): DigestDescription` parsing through all three algorithm parsers and returning algorithm + recorded parameters _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6_
  - [ ] 13.5 Write `src/hashing/with-algorithm-dispatch.ts` building the Algorithm Map from Key Table at construction, dispatching `verify`, `isOutdated` and `describe` by parsed algorithm, ORing in outdated for a Digest whose algorithm is not the selected Hasher's, checking each algorithm exists at Host construction, and throwing `UnknownAlgorithmError` at verify time if missing _Requirements: 14.4, 19.4, 19.5, 19.6_
  - [ ] 13.6* Write `src/hashing/pepper/__tests__/pepper-envelope.test.ts`, `with-pepper.test.ts`, and `src/hashing/__tests__/with-algorithm-dispatch.test.ts`, `describe-digest.test.ts`, `cross-algorithm.test.ts` covering Pepper Envelope read/write, cache filling from the injected Secret Source, HMAC application, derivation from the Plaintext alone with no Pepper, algorithm dispatch over multiple hashers, cross-algorithm outdatedness, unknown algorithm rejection _Requirements: 14.4, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 19.4, 19.5, 19.6, 22.8_

- [ ] 14. Hashing — The Hasher port type and public surface
  - [ ] 14.1 Write `src/hashing/hasher.interface.ts` declaring the Port Type with `make(plaintext, options?)`, `verify(plaintext, digest)` async returning `{ matched, outdated }`, `isOutdated(digest, against?)` and `describe(digest): DigestDescription` sync — no Salt or Digest field _Requirements: 18.3, 18.4, 13.8, 14.6, 20.7_
  - [ ] 14.2 Write `src/hashing/verification-result.interface.ts` and `src/hashing/digest-description.interface.ts` (no Salt, derived value or Pepper field) _Requirements: 13.8, 20.7_
  - [ ] 14.3 Write `src/hashing/errors/` holding `hashing.error.ts` abstract, then `malformed-digest.error.ts`, `implementation-failure.error.ts` (names the selected Hasher and the implementation-failure identifier), `unavailable-hasher.error.ts`, `unknown-algorithm.error.ts`, `invalid-plaintext.error.ts`, `invalid-driver-config.error.ts`, `absent-pepper.error.ts` — no barrel; every error carries no free-form string _Requirements: 13.4, 13.5, 15.8, 16.8, 17.1, 17.2, 17.3, 19.6, 22.3_
  - [ ] 14.4 Write the plain factories `src/hashing/drivers/argon2/create-argon2-hasher.ts`, `src/hashing/drivers/scrypt/create-scrypt-hasher.ts`, `src/hashing/drivers/bcrypt/create-bcrypt-hasher.ts` and the entry source files `src/hashing-argon2.ts`, `src/hashing-scrypt.ts`, `src/hashing-bcrypt.ts` exporting each Hasher class and its `create*` factory (no static bcryptjs import) _Requirements: 18.5, 18.7_
  - [ ] 14.5* Write `src/hashing/errors/__tests__/hashing-errors.test.ts`, `src/hashing/__tests__/hasher-surface.test-d.ts` and `src/hashing/__tests__/verification-result.test-d.ts` for the Hasher surface, error codes, the implementation-failure diagnostic, and verify result type narrowing _Requirements: 18.3, 18.4, 13.5, 13.8, 20.7, 17.1, 17.2, 17.3, 22.6, 22.7_

- [ ] 15. Shared Core — Secret Source test doubles
  - [ ] 15.1 Write `src/testing/memory-secret-source.ts` as a `SecretSource` over a `Map` the test fills _Requirements: 11.3, 11.4_
  - [ ] 15.2 Write `src/testing/recorded-random-source.ts` yielding a recorded byte sequence and `src/testing/seeded-random-source.ts` for deterministic property testing _Requirements: 11.2_
  - [ ] 15.3 Write the `src/testing.ts` entry source file (the `./testing` entry point) exporting `createMemorySecretSource`, `createRecordedRandomSource`, `createSeededRandomSource` _Requirements: 11.2, 11.3, 11.4_

- [ ] 16. Workspace conformance and member surface
  - [ ] 16.1 Write `package.json` (description, seven task names, the nine-entry `exports` map, dependencies workspace-only, `bcryptjs` under `peerDependencies` as `catalog:` with `peerDependenciesMeta` optional, no `@nestjs/*`), the `bcryptjs` catalog entry in `pnpm-workspace.yaml`, `manifest.json` (`archetype: "platform"`), `turbo.jsonc` (`tags: ["tier:lib"]`), and metadata _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 11.1, 21.1, 21.2, 21.5, 22.1_
  - [ ] 16.2 Write `tsdown.config.ts` with one flat key per entry for the nine Entry Source Files (ADR-0055 Decision 3, `bcryptjs` external), `tsconfig.json` and `vitest.config.ts` _Requirements: 10.5, 11.1, 22.1_
  - [ ] 16.3 Write `src/encryption.ts` entry point re-exporting Encryption Port Type, `ENCRYPTION` Token, envelope types, errors, and `readEnvelopeHeader` — binds nothing (9.8) _Requirements: 9.7, 9.8, 10.7, 10.8_
  - [ ] 16.4 Write `src/hashing.ts` entry point re-exporting `Hasher`, `HASHING`, `VerificationResult`, `DigestDescription`, `CostParameters`, `AlgorithmName`, `HasherDriverConfig` and every hashing error class — binds nothing (18.8), publishes no operation returning a Pepper value _Requirements: 17.5, 18.7, 18.8, 10.7, 10.8_
  - [ ] 16.5 Write `src/index.ts` re-exporting only the Shared Core surface — `SecretSource`, `CRYPTO_SECRET_SOURCE`, `RandomSource`, `CRYPTO_RANDOM_SOURCE`, `systemRandomSource`, `isSecretName`, `CryptoError`, `SecretSourceFailedError`; no Encryption or Hashing bindings and no test doubles _Requirements: 10.7, 10.8, 10.9, 23.4, 23.5_
  - [ ] 16.6 Write `AGENTS.md` recording the Envelope Version and SE1 arrangement, the Declared Secret lifecycle, the default Encryption Budget, and why the Argon2 Hasher's Key is the Default Key; `README.md` with bounds table and criterion 17.7 examples _Requirements: 7.8, 10.9, 15.10, 17.7, 19.7, 21.3, 21.4_
  - [ ] 16.7* Write `src/__tests__/conformance.test.ts` checking seven task names, catalog references including `bcryptjs`, no literal versions, no product values, no `@nestjs/*` imports or dependencies, no `node:*` at root level, with both the Encryption and the Hashing Package as subject _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1, 11.4, 11.5, 18.10, 21.1, 21.2, 21.5, 22.1_
  - [ ] 16.8* Write `src/__tests__/hashing-surface.test.ts`, `src/__tests__/no-output-stream.test.ts` and `src/__tests__/no-recorded-secret.test.ts` asserting the `./hashing` surface publishes no Pepper-returning operation, no comparison that derives nothing and no class a shipped Hasher does not extend, the Hashers live under `src/hashing/drivers/`, no module writes to a process output stream, and no test, fixture or example records a literal Plaintext, Digest, Salt or Pepper _Requirements: 7.5, 15.8, 17.4, 17.5, 17.6, 17.8, 18.5, 18.7, 18.8, 18.11_

- [ ] 17. Checkpoint: Encryption (1–8, 10, 11), Hashing (12–17, 19–22), and Shared Core (23) requirements pass; only the keyed Requirements 9 and 18 remain; `pnpm verify` green

- [ ] 18. Encryption — The keyed binding (Requirement 9, blocked on spec 013)
  - [ ] 18.1 Write `src/encryption/encryption.token.ts` as the Keyed Token `ENCRYPTION` _Requirements: 9.2, 9.5_
  - [ ] 18.2 Write `src/encryption/keyed/encryption.keyed.ts` over `defineKeyed` — Key Entry for AES-GCM Driver, Default Key setting AES-GCM as primary _Requirements: 9.1, 9.2, 9.5_
  - [ ] 18.3 Write `src/encryption/keyed/encryption-core.module.ts` over `defineKeyed` + `defineModule` for composition registration, injecting `CRYPTO_SECRET_SOURCE` and `CRYPTO_RANDOM_SOURCE` _Requirements: 9.9, 9.11_
  - [ ] 18.4* Write `src/encryption/__tests__/keyed.test.ts` verifying contributed Keys resolve correctly and apply to new Encryptions _Requirements: 9.1, 9.2, 9.5, 9.9, 9.11_
  - [ ] 18.5 Write `src/encryption/drivers/aes-gcm/define-aes-gcm-encryption.ts` over `defineDriver` (blocked on spec 013), wrapping `createAesGcmEncryption` _Requirements: 9.2, 9.6_
  - [ ] 18.6 Write the `src/encryption-keyed.ts` entry source file (the `./encryption/keyed` entry point) exporting `createAesGcmEncryption`, `aesGcmEncryption`, `encryptionKeyed`, `encryptionCoreModule` _Requirements: 9.1, 9.8_

- [ ] 19. Hashing — The keyed binding (Requirement 18, blocked on spec 013)
  - [ ] 19.1 Write `src/hashing/hashing.token.ts` as the Keyed Token `HASHING` _Requirements: 18.2, 18.6_
  - [ ] 19.2 Write `src/hashing/keyed/hashing.keyed.ts` over `defineKeyed` — Key Entries for all three Hashers, Default Key setting Argon2 as primary _Requirements: 18.1, 18.2, 18.6_
  - [ ] 19.3 Write `src/hashing/keyed/create-hashing-chain.ts` as plain factory returning `withPepper(withAlgorithmDispatch(hasher))` — buildable today with Pepper test defaults; and its blocked spec-013 wrapper `src/hashing/keyed/hashing-core.module.ts` whose Injection List names `CRYPTO_SECRET_SOURCE` _Requirements: 15.6, 16.5, 18.9, 19.3, 22.8_
  - [ ] 19.4 Write `src/hashing/drivers/argon2/define-argon2-hasher.ts`, `src/hashing/drivers/scrypt/define-scrypt-hasher.ts`, and `src/hashing/drivers/bcrypt/define-bcrypt-hasher.ts` over `defineDriver` (blocked on spec 013), and add each `define*Hasher` export to `src/hashing-argon2.ts`, `src/hashing-scrypt.ts` and `src/hashing-bcrypt.ts` _Requirements: 18.1, 18.2_
  - [ ] 19.5* Write `src/hashing/__tests__/keyed.test.ts` verifying contributed Keys resolve correctly, the three algorithms are available in the Key Table, the Availability Probe enforces algorithm availability, and `hashingCoreModule` injects `CRYPTO_SECRET_SOURCE` _Requirements: 15.6, 16.5, 18.1, 18.2, 18.9, 19.3, 19.5, 19.6, 22.8_
  - [ ] 19.6 Write the `src/hashing-keyed.ts` entry source file (the `./hashing/keyed` entry point) exporting `createHashingChain`, `hashingKeyed`, `hashingCoreModule` _Requirements: 18.1, 18.8_

- [ ] 20. Checkpoint: Requirement 9 and 18 complete; all requirements complete for both encryption and hashing; `pnpm verify` green with keyed bindings

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4", "2.5", "3.1", "3.2", "3.3", "3.4"]
    },
    { "id": 1, "tasks": ["2.6", "3.5", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "9.1"] },
    {
      "id": 2,
      "tasks": ["4.7", "5.1", "5.2", "5.3", "5.4", "9.2", "10.1", "10.2", "10.3", "10.4", "10.5", "10.6"]
    },
    {
      "id": 3,
      "tasks": ["5.5", "6.1", "6.2", "6.3", "6.4", "6.5", "10.7", "13.1", "13.2", "13.4", "14.1", "14.2", "14.3"]
    },
    {
      "id": 4,
      "tasks": ["6.6", "7.1", "7.2", "7.3", "7.4", "7.5", "11.1", "11.2", "11.3", "11.4", "11.5", "11.6", "15.1", "15.2", "15.3"]
    },
    {
      "id": 5,
      "tasks": ["7.6", "11.7", "13.3", "13.5", "14.4", "14.5", "16.1", "16.2", "18.1", "19.1"]
    },
    { "id": 6, "tasks": ["13.6", "16.3", "16.4", "16.5", "16.6", "16.7"] },
    { "id": 7, "tasks": ["16.8"] },
    { "id": 8, "tasks": ["18.2", "18.3", "18.5", "19.2", "19.3", "19.4"] },
    { "id": 9, "tasks": ["18.4", "18.6", "19.5", "19.6"] }
  ]
}
```

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

### Checkbox states

| Marker | Meaning     | Who sets it                                    |
| ------ | ----------- | ---------------------------------------------- |
| `[ ]`  | Not started | initial state, written by `spec-tasks`         |
| `[~]`  | Queued      | the executing agent                            |
| `[-]`  | In progress | the executing agent, on starting the task      |
| `[x]`  | Completed   | the executing agent, after verification passes |

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Tests are real work and still carry a `_Requirements:_` trailer. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric refs only. Union of all trailers covers criteria from all 23 requirements. Requirement 9 (Encryption keyed binding) and Requirement 18 (Hasher keyed binding) complete only in the blocked waves 8–9, so green at checkpoint 17 leaves every requirement but 9 and 18 complete — an honest milestone.

### Checkpoints

**Checkpoint 8** gates Encryption 1–5, 7, 8, 11 before Hashing begins, because hashing's Pepper and constant-time comparison both use Shared Core and WebCrypto, and hashing's errors are the model for encryption's.

**Checkpoint 12** gates all three Hashers' Availability Probes before verification chains them, because an Availability Probe failure is a Host-construction failure that must be caught early.

**Checkpoint 17** is the honest milestone: both encryption and hashing build, typecheck, test and lint green **without `defineKeyed` or `defineDriver`**. Requirement 9's and Requirement 18's keyed wrappers form wave 8, and their tests and the two `*-keyed` entry source files form wave 9, both landing after spec 013.

### The two blocked seams, and what green before them means

| Blocked on                | Exists?                                    | Tasks      | Requirements |
| ------------------------- | ------------------------------------------ | ---------- | ------------ |
| `defineKeyed` (spec 013)  | No — no `packages/os/container/src/keyed/` | 18.2, 18.3, 19.2, 19.3 (`hashing-core.module.ts`) | 9, 18        |
| `defineDriver` (spec 013) | No — same                                  | 18.5, 19.4 | 9, 18        |

Tasks 1–17, 18.1 and 19.1 are not blocked. Waves 0–7 reach green with every requirement but 9 and 18 complete. Waves 8–9 add the keyed wrappers, the `./encryption/keyed` and `./hashing/keyed` entry source files and their tests, unreachable until spec 013 ships `defineKeyed` and `defineDriver`.

### Ordering constraints applied

1. **Shared Core before everything:** Encryption and Hashing both import `src/core/**` and never each other. Errors, ports and tokens are Wave 0 everywhere.
2. **Envelope codec is Wave 0–1 encryption material:** The Envelope Version and Key Identifier are readable without decryption, so they precede any operation. The envelope's authenticated form is the contract that survives format changes (Requirement 3).
3. **Constant Failure is pre-decrypt:** `UndecryptableEnvelopeError` with zero arguments makes indistinguishability a property of the class's arity, testable before any decrypt task (Requirement 8).
4. **Key Ring admission is a decrypt prerequisite:** `admit-key-ring` checks every entry, collects all rejections, and throws once. Decrypt depends on it (Requirement 6).
5. **Hashing Availability Probe at checkpoint 12:** All three hashers' probe logic must run at construction, before verification chains them. An absent algorithm must fail Host construction, not verify time.
6. **Test doubles before entry points:** `./testing` provides defaults for Secret and Random sources (Requirement 11).
7. **No product values in `@stackra/*`:** Requirement 10's criterion 10.7 bans hardcoded product/brand literals.

### Why waves separate encryption and hashing across most of the plan

The design lists `"."` entry importing only Shared Core. Encryption and Hashing each import Shared Core but not each other. Building hashing before encryption means the hashing tests run against a Shared Core that encryption tests will also exercise, so errors in the Shared Core surface during hashing and are fixed before encryption depends on them. Waves 0–5 order this way; wave 6 adds the public surfaces; wave 7 adds the member-level surface gates; waves 8–9 add the keyed wrappers together.

### Excluded by rule

No task is UAT, deployment, benchmark gathering, manual QA, training, documentation-as-a-task, or marketing. Task 16.6 writes `AGENTS.md` and `README.md`, which are part of the member's coding work, not documentation tasks. Task 7.6 and 11.7 assert properties (byte-flip detection, cost bounds, algorithm availability), not gather metrics.

### Deferred, and where it is recorded

`requirements.md` Out of scope (Encryption §Out of scope) defers: browser `storage` Driver, React entry point, Redis Driver, cache event emission, and CLI. None carry criteria. Hashing's native-dependency question is Open Question 3 in the design; criterion 21.3 records it. Nothing here corresponds to an uncovered criterion.
