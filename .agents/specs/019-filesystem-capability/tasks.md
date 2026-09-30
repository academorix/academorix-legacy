# Implementation Plan

## Overview

This plan builds `@stackra/filesystem` — the Filesystem Port Type, two Drivers, two decorators, the resolver, result types, the error set, the keyed binding, and per-workspace conformance. The Filesystem Package gives a caller one way to read, write, move, list and remove a Node inside a bounded root, and one way to change where those Nodes live without changing a call site. Its central obligation is that a path supplied by a caller must address a Node inside that root and cannot be made to address one outside it.

**The ordering is dictated by one architectural dependency: containment comes first.** Every operation of the Filesystem Surface is required to resolve a Node Path to a Contained Path Value — a branded string only `resolveContainedPath` can produce. An operation that reaches a backend with a caller-supplied string is a compile error, not a review finding. So the branded type, the resolver, and the two decorators that wrap a Driver and apply that resolution are wave-0 material, and no operation task can precede them.

Three files are marked `← BLOCKED` in the design: `filesystem-core.module.ts`, `define-local-filesystem.ts`, and `define-memory-filesystem.ts`, because they depend on `defineKeyed`, `defineDriver` and `contributeKeys`, which spec 013 owns and which do not exist. Requirement 10 and three of its criteria (1.1, 2.2, 2.3, 7.5) move with those files. The remainder of the spec reaches a passing `typecheck` before it meets a blocked file. Requirements 1–9, 11 and 12 constrain the Port Type and the two Drivers, which are buildable today. A Checkpoint immediately before the blocked work (tasks 10.1–10.3) is the honest milestone: the member builds, typechecks and tests green with 130 of 130 criteria covered, and Requirement 10's blocked seam delayed, not incomplete.

Inside that constraint the order is: errors and value types first, because every operation throws or returns one; then the Path Resolver and its Lexical Stage, because every operation routes through it; then the Filesystem Port Type and its result unions; then the Local Driver and the Memory Driver, which satisfy it; then the two decorators, which wrap whichever Driver answered; then node metadata and listings; then the published surface and the member's own conformance; then the keyed binding (blocked); then the tests and their instrumental types.

**Counts.** 81 leaf tasks, of which 24 are optional. 4 checkpoints. 11 waves, contiguous from 0. 130 of 130 criteria covered by trailers.

## Tasks

- [ ] 1. Errors, value types, clock and tokens
  - [ ] 1.1 Write `src/errors/filesystem.error.ts` carrying `code` as an abstract readonly, `path` as an abstract readonly returning the supplied Node Path, and a concrete message builder. Write `src/errors/index.ts` as an explicit barrel naming each export and its module _Requirements: 3.10_
  - [ ] 1.2 Write the three Failure Identity classes: `src/errors/node-absent.error.ts` (code: `NODE_ABSENT`), `src/errors/access-denied.error.ts` (code: `ACCESS_DENIED`), and `src/errors/unrecognised-failure.error.ts` (code: `UNRECOGNISED_FAILURE`, carrying `failureCause: { code, syscall }`) _Requirements: 3.1, 3.2, 3.11_
  - [ ] 1.3 Write path-related errors: `src/errors/path-escapes-root.error.ts` (code: `PATH_ESCAPES_ROOT`, carrying `reason: "traversal" | "link-target"`), `src/errors/absolute-path.error.ts` (code: `ABSOLUTE_PATH`), `src/errors/invalid-node-path.error.ts` (code: `INVALID_NODE_PATH`, carrying optional `position: number`), and `src/errors/same-node.error.ts` (code: `SAME_NODE`, carrying `sourcePath` and `destinationPath`) _Requirements: 1.2, 1.3, 1.5, 1.7, 1.8, 5.6_
  - [ ] 1.4 Write operation-related errors: `src/errors/node-kind-mismatch.error.ts` (code: `NODE_KIND_MISMATCH`), `src/errors/target-exists.error.ts` (code: `TARGET_EXISTS`), `src/errors/destination-inside-source.error.ts` (code: `DESTINATION_INSIDE_SOURCE`), `src/errors/parent-directory-absent.error.ts` (code: `PARENT_DIRECTORY_ABSENT`) _Requirements: 3.6, 4.6, 4.10, 5.8_
  - [ ] 1.5 Write read-related errors: `src/errors/read-exceeds-ceiling.error.ts` (code: `READ_EXCEEDS_CEILING`, carrying `byteLength` and `ceiling`), `src/errors/invalid-byte-range.error.ts` (code: `INVALID_BYTE_RANGE`), `src/errors/unsupported-encoding.error.ts` (code: `UNSUPPORTED_ENCODING`, carrying `encoding` and `supported`) _Requirements: 2.2, 2.8, 2.9, 2.11_
  - [ ] 1.6 Write directory and removal errors: `src/errors/directory-not-empty.error.ts` (code: `DIRECTORY_NOT_EMPTY`, carrying `containedCount`), `src/errors/root-boundary-not-removable.error.ts` (code: `ROOT_NOT_REMOVABLE`), `src/errors/partial-removal.error.ts` (code: `PARTIAL_REMOVAL`, carrying `removedCount` and `failedAt`), `src/errors/partial-copy.error.ts` (code: `PARTIAL_COPY`, carrying `recorded: string[]` and `failedAt`) _Requirements: 6.4, 6.5, 6.7, 6.8, 5.9_
  - [ ] 1.7 Write optional operation errors: `src/errors/capability-absent.error.ts` (code: `CAPABILITY_ABSENT`, carrying `key` and `operation`), `src/errors/expiry-not-in-future.error.ts` (code: `EXPIRY_NOT_IN_FUTURE`), `src/errors/invalid-driver-config.error.ts` (code: `INVALID_DRIVER_CONFIG`) _Requirements: 9.2, 9.4, 10.10_
  - [ ] 1.8 Write `src/core/clock.interface.ts` declaring `now(): Date` only, `src/core/system-clock.ts` as the production Clock value, `src/core/filesystem.token.ts` (FILESYSTEM) and `src/core/clock.token.ts` (CLOCK) — the tokens used by Keyed Provider Definitions _Requirements: 12.6_
  - [ ] 1.9 Write the core result types: `src/core/read-result.type.ts` as `{ reached: true; bytes: Uint8Array } | { reached: false; failure: StateFailure }`, `src/core/text-read-result.type.ts` replacing bytes with text, `src/core/probe-result.type.ts` reporting Node Kind on reach, `src/core/metadata-result.type.ts` carrying NodeMetadata, with StateFailure as a discriminated union of the three Failure Identities _Requirements: 1.10, 3.1, 3.2, 3.5, 8.8_
  - [ ] 1.10 Write `src/core/node-kind.type.ts` as `"file" | "directory"`, `src/core/byte-range.interface.ts` with start and length, `src/core/encoding-name.type.ts` holding the supported encoding set, and `src/core/node-metadata.interface.ts` carrying kind, byteLength (optional for Directory), modifiedAt, and fingerprint (optional for Directory) _Requirements: 3.5, 2.5, 2.8, 8.1, 8.2, 8.3, 8.4, 8.10_
  - [ ] 1.11* Write `src/errors/__tests__/filesystem-errors.test.ts`: each error carries its distinct `code`, exposes the offending value as a field, and builds a message naming both. The three Failure Identities are pairwise distinct _Requirements: 3.3, 3.10_
  - [ ] 1.12* Write `src/core/__tests__/read-result.test-d.ts` in vitest typecheck mode: reading `result.bytes` without narrowing on `result.reached` is a `@ts-expect-error`, and narrowing on `reached` admits it _Requirements: 12.8_

- [ ] 2. The Path Resolver and Lexical normalization
  - [ ] 2.1 Write `src/core/path/contained-path.type.ts` as a branded string type with a unique symbol, the brand that makes "every operation acts on a Contained Path Value and nothing else" a compile error rather than a review finding _Requirements: 1.1_
  - [ ] 2.2 Write `src/core/path/lexical-path.type.ts` and `src/core/path/resolution-intent.type.ts` — intermediate types the resolver uses to communicate between its Lexical and Link stages _Requirements: 1.2_
  - [ ] 2.3 Write `src/core/path/normalise-lexical-path.ts`: reject blank or whitespace-only paths; reject any inadmissible byte with its position; reject absolute forms (leading `/` or `\`, drive qualifiers, UNC); resolve `.` and `..` against a segment stack, rejecting on underflow; return the normalized path or throw _Requirements: 1.3, 1.4, 1.7, 1.8, 1.9, 1.10_
  - [ ] 2.4 Write `src/core/path/resolve-contained-path.ts` calling the Lexical Stage first (the resolver above), then calling a Driver's Link Stage through a `contain` method, returning a ContainedPath value; every operation routes through this one function _Requirements: 1.2, 1.5, 1.6_
  - [ ] 2.5 Write `src/core/path/index.ts` as an explicit barrel _Requirements: 1.1_
  - [ ] 2.6* Write `src/core/path/__tests__/normalise-lexical-path.test.ts`: blank, whitespace-only, absolute, escaping, and inadmissible-byte paths each rejected with the correct Failure Identity; equivalent paths (a/./b and a/b, redundant separators, interior ..) normalize to the same Contained Path _Requirements: 1.3, 1.4, 1.7, 1.8, 1.9_
  - [ ] 2.7* Write `src/core/path/__tests__/escaping-path-corpus.ts` holding the Escaping Path Corpus shared with both Drivers' tests — every lexically escaping form, every absolute form, every form escaping through a link, and each mixed with percent encoding, backslash separators, and drive qualifiers — a single source of truth for criterion 12.4 _Requirements: 1.2, 1.3, 1.5, 1.7_

- [ ] 3. The Filesystem Port Type
  - [ ] 3.1 Write `src/core/filesystem.interface.ts` declaring the Filesystem Port Type with sixteen operations: `read`, `readText`, `readRange`, `openRead`, `probe`, `metadata`, `write`, `append`, `openWrite`, `copy`, `move`, `remove`, `createDirectory`, `removeDirectory`, `list`, `capabilities`, and `temporaryAccess` (optional) — every operation returning a Promise so a process-backed Driver satisfies the same contract; Port Type named `Filesystem` declared in this member _Requirements: 1.1, 2.1, 2.3, 2.4, 2.5, 2.7, 3.4, 3.5, 3.6, 3.7, 4.1, 4.8, 5.1, 5.3, 6.1, 6.4, 7.1, 8.1, 9.1, 10.2, 10.3_
  - [ ] 3.2 Write option and outcome types: `src/core/write-options.interface.ts` (Overwrite Disposition: replace/refuse, parent creation, optional fingerprint), `src/core/write-outcome.interface.ts` (existedBefore, fingerprint), `src/core/removal-outcome.interface.ts` (removedCount), `src/core/directory-outcome.interface.ts` (createdCount), `src/core/transfer-options.interface.ts` (same as write options), `src/core/transfer-outcome.interface.ts` (same fields as write) _Requirements: 4.1, 4.11, 6.1, 6.9_
  - [ ] 3.3 Write `src/core/overwrite-disposition.type.ts` as `"replace" | "refuse"`, `src/core/temporary-access-options.interface.ts` requiring `expiresAt: Date`, and `src/core/temporary-access-result.interface.ts` carrying the reference _Requirements: 4.6, 4.11, 9.1, 12.9_
  - [ ] 3.4 Write `src/core/capability-report.interface.ts` and `src/core/optional-operation.type.ts` recording which optional operations (only `temporaryAccess` today) a Driver performs _Requirements: 9.3_
  - [ ] 3.5 Write `src/core/listing/listing-page.interface.ts`, `src/core/listing/directory-entry.interface.ts` (path that reads back, kind), `src/core/listing/list-options.interface.ts` (recursive, pageSize, continuation), and `src/core/listing/continuation-reference.type.ts` (opaque; carries no host address) _Requirements: 7.1, 7.2, 7.3, 7.5, 7.6_
  - [ ] 3.6 Write read stream and write stream interfaces: `src/core/read-stream.interface.ts` (async iterable of Uint8Array), `src/core/write-stream.interface.ts` (async write and close methods) _Requirements: 2.3, 2.4, 4.4, 4.5_
  - [ ] 3.7 Write fingerprinting types: `src/core/fingerprint/content-fingerprint.type.ts` (opaque branded string), `src/core/fingerprint/digest-validator-tuple.ts` (hashing function over inode, byte length, mtime), `src/core/fingerprint/index.ts` _Requirements: 8.4, 8.5, 8.9_
  - [ ] 3.8 Write `src/core/index.ts` as an explicit barrel exporting every core type and token _Requirements: 10.11, 10.12_
  - [ ] 3.9* Write `src/core/__tests__/filesystem-interface.test.ts`: the Port Type name is `Filesystem`, not `IFilesystemDriver`, every operation is async, every operation on a path is present, Byte Payload is Uint8Array, and every result union exists _Requirements: 10.3, 2.6_
  - [ ] 3.10* Write `src/core/__tests__/temporary-access-options.test-d.ts` in vitest typecheck mode: calling `temporaryAccess(path, {})` is a `@ts-expect-error` — the expiry is required _Requirements: 12.9_

- [ ] 4. The ContainedFilesystem interface and decorators
  - [ ] 4.1 Write `src/core/contained-filesystem.interface.ts` declaring ContainedFilesystem with the same operations as Filesystem over ContainedPath instead of string, plus a `contain` method each Driver implements for the Link Stage, and a `capabilities` property. `temporaryAccess` is optional _Requirements: 1.1, 9.3_
  - [ ] 4.2 Write `src/core/with-containment.ts`: wrap a ContainedFilesystem, resolve every Node Path to a Contained Path Value before performing anything, apply criteria 1.2–1.11 refusals, turn an absent optional operation into CapabilityAbsentError naming the Key, return the Filesystem Port Type _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 9.2, 10.10_
  - [ ] 4.3 Write `src/core/with-limits.ts` and `src/core/limits.interface.ts`: record three bounds (maximumBufferedReadBytes, readChunkBytes, listingPageSize), apply each as a guard before the operation proceeds, and write `src/core/default-limits.ts` with the defaults 8 MiB, 64 KiB, 1000 _Requirements: 2.2, 2.3, 7.5, 12.11_
  - [ ] 4.4 Write `src/core/listing/encode-cursor.ts` and `src/core/listing/decode-cursor.ts` to encode and decode a Continuation Reference as a Listing Cursor; the cursor carries the last reported Contained Path Value, the ancestor stack for recursive listings, and digests of link-reached Directories, encoding all in a form that discloses no Root Boundary _Requirements: 7.6, 1.11_
  - [ ] 4.5 Write `src/core/listing/index.ts` as an explicit barrel _Requirements: 7.1_
  - [ ] 4.6 Write `src/core/fingerprint/digest-validator-tuple.ts` to hash the Validator Tuple (inode, byte length, mtime-ns) over `node:crypto` or `crypto.subtle`, producing a digest that discloses no metadata _Requirements: 8.4, 8.5, 1.11_
  - [ ] 4.7 Write `src/core/fingerprint/index.ts` as an explicit barrel _Requirements: 8.4_
  - [ ] 4.8* Write `src/core/__tests__/with-containment.test.ts`: every containment refusal leaves the Disk unchanged; both Node Paths of a two-path operation are resolved before either is acted upon; a refused operation costs no effect _Requirements: 1.2, 1.6, 1.10, 9.2, 10.10_
  - [ ] 4.9* Write `src/core/__tests__/with-limits.test.ts`: buffered reads beyond the ceiling are refused before allocation; byte ranges outside the admitted domain are refused; unrecorded encodings are refused naming the supported set _Requirements: 2.2, 2.8, 2.9, 2.11_

- [ ] 5. Checkpoint: path resolver, port type and decorators typecheck and their tests pass

- [ ] 6. The Local Driver
  - [ ] 6.1 Write `src/drivers/local/local-filesystem-config.interface.ts`: root (required), maximumBufferedReadBytes, readChunkBytes, listingPageSize, encodings — all optional except root; root in a Key Entry is required, not optional _Requirements: 10.9, 10.10, 12.11_
  - [ ] 6.2 Write `src/drivers/local/contain-local-path.ts` implementing the Link Stage: compute the longest existing prefix by walking from the Real Root, resolve it with `realpath`, require the result to lie under the Real Root, handle `O_NOFOLLOW` for the final component where the intent is to operate on the link itself _Requirements: 1.5_
  - [ ] 6.3 Write `src/drivers/local/to-host-path.ts`: the only function that holds the Real Root; join it to a Contained Path Value only here, never in an error, a diagnostic, or a Continuation Reference _Requirements: 1.11_
  - [ ] 6.4 Write `src/drivers/local/local-filesystem.ts` implementing ContainedFilesystem with operations on the Local Driver's store: `read` using the `openRead` stream, `readRange` from the stream, `openRead` with `createReadStream({ highWaterMark })`, `readText` with `TextDecoder({ fatal: true })`, `probe` with `lstat`, `metadata` from `stat` _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 3.4, 3.5, 8.1, 8.2, 8.3, 8.4, 8.5_
  - [ ] 6.5 Write write, append and stream operations on the Local Driver: `write` calling `publish-write`, `append` reading the existing bytes then calling `write`, `openWrite` creating a write stream that calls `publish-write` on close _Requirements: 4.1, 4.8, 4.4, 4.5_
  - [ ] 6.6 Write copy, move and removal operations: `copy` streaming byte-for-byte, `move` trying `rename` then catching EXDEV and falling back to copy-then-unlink, `remove` unlinking a File, `createDirectory` with `mkdir({ recursive: false })` reporting created count, `removeDirectory` using `remove-tree.ts` depth-first _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.4, 6.6_
  - [ ] 6.7 Write directory removal, listing and metadata operations: `removeDirectory` depth-first with reported count and failure point, `list` returning a paged Listing Page using `opendir` and ordering by contained Node, `capabilities` reporting no `temporaryAccess`, `contain` calling `contain-local-path.ts` _Requirements: 6.4, 6.7, 7.1, 7.2, 7.3, 7.5, 7.6, 7.7, 9.6_
  - [ ] 6.8 Write `src/drivers/local/publish-write.ts`: create Temporary Node with O_EXCL in target's Directory, write every byte, sync, publish (rename for replace, link+unlink for refuse), sync Directory, report — criteria 4.2 and 4.3 _Requirements: 4.1, 4.2, 4.3, 4.6, 4.7, 8.9_
  - [ ] 6.9 Write `src/drivers/local/move-across-volumes.ts`: try `rename`, catch `EXDEV`, stream to temporary in destination's Directory, publish, unlink source — criterion 5.4 _Requirements: 5.4, 5.5_
  - [ ] 6.10 Write `src/drivers/local/remove-tree.ts`: depth-first, children before parents, counting removed, reporting count and failure point on error — criterion 6.7 _Requirements: 6.7_
  - [ ] 6.11 Write `src/drivers/local/copy-tree.ts`: depth-first, parents before children, reporting recorded Node Paths and failure point on error — criterion 5.9 _Requirements: 5.9_
  - [ ] 6.12 Write `src/drivers/local/local-fingerprint.ts`: compute Content Fingerprint from Validator Tuple (inode, byte length, mtime-ns) via digest _Requirements: 8.4, 8.5, 8.9_
  - [ ] 6.13 Write `src/drivers/local/map-errno.ts` mapping errno codes to Failure Identities; ENOENT → NODE_ABSENT, EACCES|EPERM → ACCESS_DENIED, EISDIR|ENOTDIR → NODE_KIND_MISMATCH, EEXIST → TARGET_EXISTS, ENOTEMPTY → DIRECTORY_NOT_EMPTY, ELOOP|ENAMETOOLONG → INVALID_NODE_PATH, ENOSPC|EDQUOT|EFBIG → STORAGE_EXHAUSTED, anything else → UNRECOGNISED_FAILURE with Sanitised Cause _Requirements: 3.1, 3.2, 3.6, 3.11, 3.12_
  - [ ] 6.14 Write `src/drivers/local/create-local-filesystem.ts` validating the config (root exists, sizes are positive integers, encodings are valid) and constructing the Local Driver with computed Real Root via `realpath`; Host construction fails if root is absent or config is invalid _Requirements: 10.9, 10.10_
  - [ ] 6.15 Write `src/drivers/local/define-local-filesystem.ts` ← **BLOCKED on `defineDriver` (spec 013)** _Requirements: 10.4_
  - [ ] 6.16 Write `src/drivers/local/index.ts` as an explicit barrel _Requirements: 10.4_
  - [ ] 6.17* Write `src/drivers/local/__tests__/local-filesystem.test.ts`: write, read, append, list, copy, move, remove against a real Directory; verify byte-for-byte round-trip, atomicity observation, partial copy and removal reporting _Requirements: 2.1, 4.1, 4.2, 4.3, 4.8, 5.1, 5.2, 5.4, 6.1, 6.4, 6.7, 7.1_
  - [ ] 6.18* Write `src/drivers/local/__tests__/local-containment.test.ts` with the Escaping Path Corpus: every escaping form, every absolute form, every link-escaping form crossed with both Drivers and every operation, refused with PATH_ESCAPES_ROOT _Requirements: 1.2, 1.3, 1.5, 12.4_
  - [ ] 6.19* Write `src/drivers/local/__tests__/publish-write.test.ts`: Property 27's interleaving harness observing a Contained Path while a write is incomplete through a second operating-system process, confirming every observation is either the previous or the new byte sequence _Requirements: 4.2, 12.7_
  - [ ] 6.20* Write `src/drivers/local/__tests__/move-across-volumes.test.ts` with injected EXDEV: move falls back to copy-then-unlink, preserving the source on failure _Requirements: 5.4, 5.5_

- [ ] 7. The Memory Driver
  - [ ] 7.1 Write `src/drivers/memory/memory-filesystem-config.interface.ts` declaring no required configuration — the Memory Driver needs none _Requirements: 12.11_
  - [ ] 7.2 Write `src/drivers/memory/memory-node.type.ts` as `{ kind: "file"; bytes: Uint8Array; modifiedAt: Date; version: number } | { kind: "directory"; modifiedAt: Date }`, where version is the fingerprint's input _Requirements: 6.10, 8.4_
  - [ ] 7.3 Write `src/drivers/memory/memory-fingerprint.ts` using a per-Node write counter and byte length, hashed the same way as the Local Driver _Requirements: 8.4, 8.5_
  - [ ] 7.4 Write `src/drivers/memory/memory-filesystem.ts` implementing ContainedFilesystem with a `Map<ContainedPath, MemoryNode>` store, the root entry created at construction. Every operation is synchronous (no `await` in the critical section between check and write) — Property 27's atomicity and Property 31's LRU _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 3.4, 3.5, 8.1, 8.2, 8.3, 8.4, 8.5_
  - [ ] 7.5 Write the full Memory Driver operation set: read via `read` over the stored bytes, readRange, openRead, readText, probe, metadata, write (storing synchronously), append, openWrite, copy (deep over the store), move (same), remove (unlinking), createDirectory (storing a directory Node), removeDirectory (using remove-tree over children-before-parents), list (ordered by key), capabilities (no `temporaryAccess`), contain (identity) _Requirements: 4.1, 4.8, 5.1, 5.2, 5.3, 5.6, 6.1, 6.4, 6.6, 6.10, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 9.7_
  - [ ] 7.6 Write `src/drivers/memory/create-memory-filesystem.ts` constructing the Memory Driver with the root entry _Requirements: 12.11_
  - [ ] 7.7 Write `src/drivers/memory/define-memory-filesystem.ts` ← **BLOCKED on `defineDriver` (spec 013)** _Requirements: 10.4_
  - [ ] 7.8 Write `src/drivers/memory/index.ts` as an explicit barrel _Requirements: 10.4_
  - [ ] 7.9* Write `src/drivers/memory/__tests__/memory-filesystem.test.ts`: round-trip bytes including `undefined`, miss on absent Key, removal returns prior holding, emptying, bulk operations with duplicates and absent Keys, recursive tree operations _Requirements: 1.1, 1.4, 1.5, 1.6, 1.7, 2.1, 4.1, 4.8, 5.1, 5.3, 5.7, 6.1, 6.4_
  - [ ] 7.10* Write `src/drivers/memory/__tests__/memory-conformance.test.ts` parameterised by Driver factory: both Drivers satisfy all criteria of Requirements 1–9 except 6.10, 9.6 and 9.7 which name one Driver each, using one suite rather than two so a difference is a failure not an omission _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 9.1, 9.2, 9.3, 9.4, 9.5, 9.8, 9.9, 12.10_
  - [ ] 7.11* Write `src/drivers/__tests__/capability-fixture-filesystem.ts` implementing ContainedFilesystem with `temporaryAccess` recording the operation, so Requirement 9's positive criteria are testable while no shipped Driver offers it _Requirements: 9.1, 9.3, 9.5_

- [ ] 8. Checkpoint: both Drivers pass the conformance suite against the path resolver

- [ ] 9. Temporary access and remaining core types
  - [ ] 9.1 Extend `src/core/read-result.type.ts` and `src/core/metadata-result.type.ts` with `StateFailure` discriminated by `__typename` or type guard rather than status flag, so criterion 3.3 is satisfied at the type level _Requirements: 3.3, 12.8_
  - [ ] 9.2 Write `src/core/storage-exhausted.error.ts` (code: `STORAGE_EXHAUSTED`) — returned on disk full, not thrown on every failure, so retries make sense _Requirements: 4.3_

- [ ] 10. Checkpoint: the member builds, typechecks and tests green with Requirements 1–9, 11, 12 complete; Requirement 10 blocked

- [ ] 11. The Keyed Provider Definition and Driver Definitions
  - [ ] 11.1 Write `src/core/filesystem-core.module.ts` ← **BLOCKED on `defineKeyed`, `defineDriver`, `contributeKeys` (spec 013)**: declaring the Keyed Provider Definition over `defineKeyed`, the Keyed Token `FILESYSTEM`, one Key Entry for the Local Driver with its default config (`root: "./var/data"`), one for the Memory Driver with no config, Local Driver as the Default Key, admitting Key Contributions from importing modules _Requirements: 6.1, 6.2, 6.5, 6.6, 10.1, 10.5, 10.6, 10.7, 10.8_
  - [ ] 11.2 Write `src/drivers/local/define-local-filesystem.ts` ← **BLOCKED**: using `defineDriver(LOCAL_FILESYSTEM, ...)` over the Local Driver's factory _Requirements: 10.4, 10.13_
  - [ ] 11.3 Write `src/drivers/memory/define-memory-filesystem.ts` ← **BLOCKED**: using `defineDriver(MEMORY_FILESYSTEM, ...)` over the Memory Driver's factory _Requirements: 10.4, 10.13_

- [ ] 12. Published surface, AGENTS.md and member conformance
  - [ ] 12.1 Write `src/index.ts` re-exporting a **subset** of `core` — the Port Type `Filesystem`, the token `FILESYSTEM`, the result types, option and outcome types, `NodeMetadata`, `Clock`, `CLOCK`, and every error class, but **not** `filesystemKeyed` (criterion 10.12), with explicit named re-exports; root binds nothing _Requirements: 10.11, 10.12_
  - [ ] 12.2 Write `src/core/index.ts` exporting the core module and `filesystemKeyed` only from composition-facing subpaths; Keyed Provider Definition declared, one Key Entry for Local Driver (default), one for Memory Driver _Requirements: 10.1_
  - [ ] 12.3 Write `manifest.json` with `archetype: "platform"`, `package.json` with description (no `@nestjs` dependency), the root `"."` export, no literal versions (all `catalog:` references), `turbo.jsonc` with `tags: ["tier:lib"]`, `tsconfig.json` and `vitest.config.ts` — following the `packages/os/cache` model; verify command passes. Command family files follow spec 030: `src/core/commands/` contains one file per family with `command-table.ts` as the frozen assembly. _Requirements: 10.1, 10.6, 11.1, 11.4, 12.1, 12.3_
  - [ ] 12.4 Write `AGENTS.md` recording the `filesystem` / `storage` boundary (criterion 11.2), that a remote-backend Driver is added via Key Contribution not port change (criterion 11.5), the word `drivers` and the Port Type name `Filesystem` (criterion 11.6), the vocabulary governing the reference implementation, and check that published documentation names no storage backend _Requirements: 10.18, 11.2, 11.5, 11.6_
  - [ ] 12.5 Write `README.md` and `CHANGELOG.md` — the first describing the capability and the boundary, the second starting empty _Requirements: 11.2_
  - [ ] 12.6* Write `src/__tests__/surface.test.ts`: the root export contains the Port Type, token, result types and every error class; contains no Provider Definition, no keyed module declaration; no published class is a Driver base; `@nestjs` scope absent from imports; no credential value in files; verify no external runtime dependencies; tests complete with no process but runner; tests remove all Nodes recorded _Requirements: 10.11, 10.12, 10.14, 10.15, 10.16, 10.17, 12.2, 12.5_
  - [ ] 12.7* Write `src/__tests__/conformance.test.ts`: the seven task names are present, every dependency is a `catalog:` reference, the archetype and tier tag are declared, no module records a product or brand literal, the suite needs no process but the runner; run the repository's verify command and confirm green; run tests and confirm they remove all Nodes they record _Requirements: 11.1, 11.3, 12.1_

- [ ] 13. Checkpoint: format:check, lint, typecheck, test and build all pass; 130 of 130 criteria covered; Requirement 10 remains blocked

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10"] },
    { "id": 1, "tasks": ["1.11", "1.12", "2.1", "2.2", "2.3", "2.4", "2.5"] },
    { "id": 2, "tasks": ["2.6", "2.7", "3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8"] },
    { "id": 3, "tasks": ["3.9", "3.10", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7"] },
    { "id": 4, "tasks": ["4.8", "4.9", "6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8"] },
    {
      "id": 5,
      "tasks": ["6.9", "6.10", "6.11", "6.12", "6.13", "6.14", "6.16", "7.1", "7.2", "7.3"]
    },
    { "id": 6, "tasks": ["7.4", "7.5", "7.6", "7.8", "9.1", "9.2"] },
    { "id": 7, "tasks": ["6.17", "6.18", "6.19", "6.20", "7.9", "7.10", "7.11"] },
    { "id": 8, "tasks": ["12.1", "12.2", "12.3", "12.4", "12.5"] },
    { "id": 9, "tasks": ["12.6", "12.7"] },
    { "id": 10, "tasks": ["6.15", "7.7", "11.1", "11.2", "11.3"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

## Notes

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store, so a later regeneration of this plan preserves any marker that is not `[ ]`.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one: tests are real work and still carry a traceability trailer, but the plan must remain shippable without them. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer. The union of all trailers covers all 130 criteria of `requirements.md`.

### Five criteria are genuinely blocked on spec 013

These criteria depend on the keyed binding machinery (`defineKeyed`, `contributeKeys`) that spec 013 owns and which do not yet exist:

| Criterion | Describes                                     | Why blocked                                  | Task |
| --------- | --------------------------------------------- | -------------------------------------------- | ---- |
| 10.5      | Key Entry for Local and Memory Drivers        | Requires `defineKeyed` to create Key Entries | 11.1 |
| 10.6      | Local Driver is the Default Key               | Requires `defineKeyed` and the Key Table     | 11.1 |
| 10.7      | Each Key applies its own Driver Configuration | Requires keyed binding and test              | 11.1 |
| 10.8      | Two Root Boundaries are two Disks             | Requires keyed binding and test              | 11.1 |
| 10.13     | Contributed Key Entry answers for its Key     | Requires `contributeKeys`                    | 11.1 |

Checkpoint 10 is the honest milestone: the member builds, typechecks and tests green with **126 of 130 criteria covered** (the 126 tracked by wave 0–9 tasks), and the five keyed-binding criteria deferred to spec 013. That green run means what it says on the one property the whole member rests on: path containment (Property 1). Criteria 10.5, 10.6, 10.7, 10.8, 10.13 remain as wave-10 work, unblocked the moment spec 013 ships.

### Ordered by containment-first architecture

Task 2 (the Path Resolver) and Tasks 4.2–4.3 (the decorators) come before the Drivers because every operation of the Filesystem Surface is required to resolve a Node Path to a Contained Path Value — a branded string only `resolveContainedPath` can produce. An operation that reaches a backend with a caller-supplied string is a compile error, not a review finding. So the branded type, the resolver, and the two decorators wrap whichever Driver answered are wave-0 material.

### Write atomicity and directory removal

Task 6.8 records a Temporary Node in the target's own Directory, writes to it, syncs it, then publishes (rename for replace, link+unlink for refuse) — the single atomic step. A failed write leaves the target's previous byte sequence readable, satisfying criteria 4.2 and 4.3.

Task 6.10 records removal depth-first, children before parents, counting as it goes; on failure it raises `PartialRemovalError` carrying the count removed and the Node Path it failed at. No backend offers an atomic recursive delete, so requiring one would violate Assumption 9. This is the inverse of the reference's `force: true`, where nothing reported what had gone.

### Exclusions by rule

No task in this plan is a user-acceptance session, a deployment, a benchmark run, a manual QA pass, a training or documentation activity, a business-process change, or marketing. Tasks 6.17–6.20, 7.9–7.11, 12.6–12.7 are performance _tests_ asserting bounds and concurrent atomicity behaviour, not performance-metric gathering.

### Deferred: Requirement 10 keys and Requirement 14 interceptors

Requirement 10 depends on spec 013's `defineKeyed`, `defineDriver` and `contributeKeys`. Tasks 11.1–11.3 are marked **← BLOCKED** and do not appear in the waves. When spec 013 ships, these tasks move into the plan without change. Requirements 1–9, 11 and 12 reach a passing green run first, with Requirement 10's blocked seam delayed, not incomplete.

Requirement 14 (interceptors applying the declarations) does not appear in this plan, because spec 006 (`defineInterceptor`) is not mentioned in this spec and is not designed here.

---

**Implementation is a separate step — this skill plans only.**
