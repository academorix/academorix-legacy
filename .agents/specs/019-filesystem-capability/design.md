# Design Document

## Overview

The Filesystem Package gives a caller one way to read, write, move, list and remove a Node inside a bounded root, and one way to change where those Nodes live without touching a call site. It is the second member built on the driver structure ADR-0038 decided, and the first whose central obligation is not an operation but a refusal: a Node Path supplied by a caller must address a Node inside the Disk's Root Boundary and must not be makeable to address one outside it.

The design therefore has one idea at its centre and five ordinary ones around it.

**The idea at the centre is that a Driver never sees a Node Path.** A `ContainedPath` is a branded string that only the Path Resolver can produce, and every operation of the internal Driver interface takes `ContainedPath` rather than `string`. An operation that reaches a backend with a caller-supplied string is therefore a **compile error**, not a review finding. The reference's defect 1 — `join(this.root, path)` with no containment check, reached by all fourteen operations — is not a missing check in this design; it is an unrepresentable program. This is what Property 1 states and what the type system, rather than a test, enforces.

The five ordinary ones: a backend-neutral Port Type named `Filesystem` (ADR-0038 Amendment 1, criterion 10.3); two Drivers, the Local Driver and the Memory Driver, sharing one path model and one Failure Identity set; two decorators applied around whichever Driver answered, `withContainment` outermost and `withLimits` inside it; a Keyed Provider Definition binding `FILESYSTEM` to a Key Table of the two Drivers; and a Failure Identity set of twenty-one codes in which absence, access denial and an unrecognised failure are three distinct, matchable values rather than three substrings of one message.

**Approach:** containment is a type, not a check — the resolver is the only producer of the `ContainedPath` every Driver operation demands; a single-File write is published by an atomic rename of a Temporary Node written beside its target; and a recursive Directory removal is deliberately not atomic but is required to report the count it removed and the Node Path it failed at.

**Key trade-off:** the branded `ContainedPath` and the two-stage resolver mean every operation pays one lexical normalisation and, on the Local Driver, one link-resolution call before it does any work — a per-operation cost the reference did not pay because it did no containment at all. What is bought is that the security property holds by construction for every operation written now and every operation written later, including ones this spec does not name. The cost is accepted because the alternative measured in the reference is an arbitrary recursive delete reachable from one request string.

**What this design does not attempt.** Two things are named here because their absence is a decision. There is no closed answer to an intermediate-Directory swap performed by another process between the resolver's check and the operation's syscall — no userland resolver closes that race without an `openat`-style primitive the runtime does not expose, and Open Question 5 records the bound this design relies on instead. And a conditional write's Content Fingerprint is verified immediately before the publish rather than atomically with it, because the platform offers no compare-and-swap on a path; Open Question 4 records the window.

### Research summary

`requirements.md`'s `## Discovery` established what exists and what the reference does. It was read in full and is not restated. Three of its claims were re-verified because the design rests on them directly, and two of its statements are wrong; both corrections are in Open Questions 10 and 11 rather than in that document, which this skill does not own.

**Verified in the reference.** `local.driver.ts` line 218–220 is `private resolvePath(path: string): string { return join(this.root, path); }` — read this session, exactly as Discovery records it; line 48 is `this.root = resolve(String(config.root ?? './storage'))`; `filesystem-driver.interface.ts` declares `IFilesystemDriver` with fourteen operations whose only read is `get(path: string): Promise<string>` and whose `temporaryUrl(path, expiration)` returns `Promise<string>`. The port shape below replaces all fourteen; nothing is ported.

**The runtime, at the version this repository pins.** `mise.toml` pins `node = "24"`. That fixes what the Local Driver can be built from with no dependency (criterion 12.2): `node:fs/promises` publishes `open`, `rename`, `link`, `realpath`, `lstat`, `stat`, `opendir`, `mkdir`, `rm`, `copyFile` and `unlink`; `FileHandle` publishes `sync()`, `read()`, `write()`, `createReadStream({ highWaterMark })` and `createWriteStream()`; `fs.constants` publishes `O_NOFOLLOW`, `O_EXCL` and `O_DIRECTORY`; `stat(path, { bigint: true })` reports `ino`, `dev`, `size` and `mtimeNs`. `TextDecoder` with `{ fatal: true }` is what makes criterion 2.8 a refusal rather than a replacement character, and its label set is what criterion 2.8's diagnostic enumerates. Nothing below needs a package outside the runtime.

**Three primitives decide three criteria, and each was chosen against a named alternative.**

| Criterion         | Primitive                                                                  | Alternative rejected                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.2, 4.3          | `rename(temp, target)` over a Temporary Node in the target's own Directory | Writing the target directly, as the reference does. `rename` within one Directory is atomic for a concurrent reader in another process, which Assumption 15 requires and a truncating open cannot give. |
| 4.6 (refuse mode) | `link(temp, target)` then `unlink(temp)`                                   | `open(target, "wx")` then write. `link` fails with `EEXIST` atomically **and** publishes whole content; the `wx` open is exclusive but publishes an empty File first, which is defect 6 in miniature.   |
| 5.4               | `rename`, falling back to copy-then-unlink on `EXDEV`                      | `rename` alone, which is defect 10 — it passes every test on one volume and fails in production across two.                                                                                             |

**Prior art, and where it stops.** The `ContainedPath` brand is the standard nominal-typing idiom (a `unique symbol` field in an intersection); its application to path containment is the same move Rust's `cap-std` and Go's `os.Root` make at the API level, and the same move this repository already makes with the Structural/Implementation halves of a Provider Definition. Lexical `..` resolution before any syscall is what Node's own `path.normalize` does and is not sufficient on its own — which is exactly Assumption 6's point and why the link stage is separate and ordered after it. No library is adopted: `cap-std` and `os.Root` are other languages', and a JavaScript package for this would be a catalog entry for one consumer, against `.agents/rules/versions.md`.

**What discovery did not reach.** It established that spec 014 is this document's shape reference, but not that the repository's structural gates are **scoped to four members**. `tools/scripts/validate-repository.mjs:522-527` declares `STRUCT_SCOPE = ["packages/os/contracts", "packages/os/metadata", "packages/os/testing", "packages/os/container"]`, and `STRUCT_EXCLUDED_FRAMEWORK`, `STRUCT_SURFACE_DRIFT`, `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH`, `STRUCT_CJS_ENTRY` and `STRUCT_FOREIGN_IDENTITY` all return early for a member outside it. This matters for four criteria: 10.12, 10.14, 11.3 and 11.4 each name a Workspace Quality Gate, and for this member those gates exist but are switched off. The fix is one line — add `packages/os/filesystem` to that array — not a new check, and Open Question 8 records it. Discovery also did not reach `EXCLUDED_FRAMEWORKS = ["@nestjs/", "rxjs"]` at line 801, which is the in-repository ground criteria 10.15 and 11.4 were argued from external reasoning instead; the list already exists and already names the scope, so Assumption 14's argument is sound but understated.

## Applicable Standards

| Standard                                                                  | What it governs here                                                                               | Check                                                                                      |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | Driver resolution is a keyed binding; Amendment 1 names the Port Type for the capability           | Spec 013's `driver-vocabulary.mjs`, scope `port` — criteria 10.3, 10.4                     |
| `.agents/specs/013-keyed-provider-resolution/`                            | `defineKeyed`, `defineDriver`, `contributeKeys`, the Key Table, the word `drivers`                 | Spec 013's own gates                                                                       |
| `.agents/specs/014-cache-capability/design.md`                            | The driver-package shape this member copies: decorator ordering, error base shape, `Clock`, layout | Review; Property 79's conformance suite is the behavioural analogue                        |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                             | The `packages/os/*` member list — which names `storage`, not `filesystem`                          | Review — **Open Question 1**                                                               |
| `apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md`                     | The admission test for a `packages/os/*` member; the basis for criterion 11.3                      | `validate-repository.mjs` `STRUCT_FOREIGN_IDENTITY` — **scoped out, Open Question 8**      |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | The `platform` archetype: `core/` plus ecosystem entry points; no empty directory                  | `manifest.json` `archetype`; `tools/scaffold/scaffold.mjs`                                 |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | Decision 5 — the root export binds nothing (criterion 10.12)                                       | `STRUCT_SURFACE_DRIFT` over `surface.json` — **scoped out, Open Question 8**               |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | The Port Type belongs to the package that owns it (criterion 10.2)                                 | Review; the `port-declared-in-member` case                                                 |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` inside the folder holding the code under test                                         | `validate-repository.mjs`                                                                  |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | The `exports` map and its subpaths                                                                 | `STRUCT_CJS_ENTRY` — **scoped out, Open Question 8**                                       |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | One exported symbol per file; the kind suffix                                                      | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — **scoped out, Open Question 8**    |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | The file contract block on every source file; TSDoc on every exported symbol                       | `tools/scripts/doc-standard.mjs`                                                           |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                        | Import specifier form inside the member                                                            | `tools/scripts/import-style.mjs`                                                           |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                      | The Excluded-Framework List — `@nestjs/`, `rxjs` (criteria 10.15, 11.4)                            | `STRUCT_EXCLUDED_FRAMEWORK` — **scoped out, Open Question 8**; `typecheck` is the backstop |
| `.agents/rules/versions.md`                                               | Catalog references, never a literal version                                                        | `validate-repository.mjs` `CATALOG_ENTRY_MISSING`                                          |
| `.agents/rules/task-vocabulary.md`                                        | The seven task names (criterion 12.1)                                                              | Turborepo scheduling                                                                       |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/*` is `@stackra/*`, `tier:lib`                                                        | `validate-repository.mjs` `MISSING_TURBO_TAG`                                              |
| `.agents/rules/secrets.md`                                                | Criteria 10.16 and 10.17 — a credential is injected, never recorded                                | `tools/scripts/secrets-doctor.mjs`; no shipped Driver requires one                         |

**Six rows say a real gate is switched off for this member.** They are one array literal, not six missing checks, and Open Question 8 carries the change. This is a different finding from spec 014's Open Question 3, which reported the same criteria as having _no_ check: the checks exist, and this member is the fifth that needs them. Two rules the task framing named — `.agents/rules/not-built-yet.md` and `.agents/rules/module-boundary.md` — are absent from this repository and are cited nowhere in this document; `requirements.md` Assumption 14 records why, and spec 014's design does cite the second, whose path does not resolve.

## Glossary

Inherits every term from `requirements.md`. These are the terms this document introduces.

| Term                      | Definition                                                                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bounded Surface           | The value a Consumer Author resolves: `withContainment(withLimits(driver), options)`. It satisfies `Filesystem`, takes Node Paths, and is the only producer of a Contained Path Value.        |
| Contained Path Value      | A `ContainedPath` — a branded, root-relative, normalised, containment-verified path string. Only the Path Resolver constructs one; every Driver Operation demands one.                        |
| Driver Operations         | `ContainedFilesystem` — the internal interface each Driver satisfies. The same operation set as `Filesystem`, with every path parameter typed `ContainedPath`.                                |
| Path Resolver             | `resolveContainedPath(request)` in `src/core/path/`. The one function every operation routes through. Two stages, in a fixed order: the Lexical Stage then the Link Stage.                    |
| Lexical Stage             | The total, syscall-free first stage: reject blank, reject an inadmissible byte, reject an absolute form, resolve `.` and `..` against a segment stack, reject on stack underflow.             |
| Link Stage                | The Driver-supplied second stage: resolve the longest existing prefix of the candidate to its real address and require the result to lie under the Real Root. Identity for the Memory Driver. |
| Real Root                 | The Root Boundary with every link in it already resolved, computed once at Driver construction. Containment compares against this, never against the configured string.                       |
| Host Path                 | A Contained Path Value joined to the Local Driver's Real Root. Produced in exactly one file and never placed in a diagnostic, a Continuation Reference or a Temporary Access Reference.       |
| Temporary Node            | The File a single-File write is written to before publication: `.<basename>.<random>.partial`, in the target's own Directory, so publication is a rename within one volume.                   |
| Publication               | The single step that makes a write's bytes readable: `rename` where the Overwrite Disposition replaces, `link` then `unlink` where it refuses.                                                |
| Validator Tuple           | What a Local Driver Content Fingerprint is derived from: the Node's inode number, byte length and modification instant in nanoseconds. Never disclosed; only its digest is reported.          |
| Sanitised Cause           | What an `UnrecognisedFailureError` carries in place of the runtime error: `{ code, syscall }`. The runtime error is dropped because its own `path` field holds a Host Path.                   |
| Limit Decorator           | `withLimits(inner, limits)` — enforces the Maximum Buffered Read Size, the Read Chunk Size and the Listing Page Size, and applies each default where a Key Entry records none.                |
| Listing Cursor            | The decoded form of a Continuation Reference: the last reported Contained Path Value, the ancestor stack for a recursive listing, and the identity digests of Directories reached by a link.  |
| Capability Fixture Driver | A Driver that lives only in `__tests__` and records the `temporaryAccess` operation, so Requirement 9's positive criteria are testable while no shipped Driver offers the capability.         |
| Escaping Path Corpus      | The generated set criterion 12.4 requires: every escaping form, crossed with every operation of the Bounded Surface. The instrument for Properties 2, 3, 5 and 7.                             |

## Architecture

Three layers, one direction. A Consumer Author resolves the Keyed Token and receives a Bounded Surface. The Bounded Surface resolves each Node Path and delegates to the Limit Decorator, which bounds the read and listing sizes and delegates to the Driver. The Driver performs the operation against its backend and knows nothing about Node Paths, Root Boundaries or limits.

Placement follows ADR-0036's `platform` archetype: the Port Type, the resolver, the decorators, the result types, the errors and the Clock are `src/core/`; each Driver is `src/drivers/<name>/` (criterion 10.4, spec 013 criterion 7.1); the Keyed Provider Definition is `src/core/filesystem-core.module.ts` and is the only file in this design that cannot be written today.

```mermaid
graph TD
    CA["Consumer Author<br/>resolveKeyed(FILESYSTEM, key)"] --> KB["Keyed binding<br/>FILESYSTEM"]
    KB -->|"key: local (default)"| WC1["withContainment"]
    KB -->|"key: memory"| WC2["withContainment"]
    WC1 --> WL1["withLimits"]
    WC2 --> WL2["withLimits"]
    WL1 --> LD["LocalFilesystem<br/>ContainedFilesystem"]
    WL2 --> MD["MemoryFilesystem<br/>ContainedFilesystem"]
    WC1 --> PR["resolveContainedPath"]
    WC2 --> PR
    PR --> LS["Lexical Stage<br/>no syscall"]
    PR --> LK1["Link Stage<br/>realpath + lstat"]
    PR --> LK2["Link Stage<br/>identity"]
    LD --> LK1
    MD --> LK2
    LD --> CLK["Clock"]
    MD --> CLK
    subgraph core ["src/core — port, resolver, decorators, errors"]
      WC1
      WC2
      WL1
      WL2
      PR
      LS
      CLK
    end
    subgraph drivers ["src/drivers"]
      LD
      MD
      LK1
      LK2
    end
```

**The decorator order is a decision, not an accident.** `withContainment` is outermost, so nothing below it ever holds a caller-supplied string: the Limit Decorator's ceiling check reads a Node's byte length, which is itself an operation, and an operation performed on an unresolved path to decide whether another operation is admissible would be the check happening after the effect. The reverse order would also break criterion 1.10, because the ceiling read would touch the Node before the containment refusal.

### The resolution ordering Assumption 6 asks the design to pin

The order is: **reject, normalise, join, resolve links, compare.** Every step is stated because the reference's one line collapsed all five, and because a containment check that normalises without resolving links passes every `../` test and fails on a link — defect 2.

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant B as withContainment
    participant R as resolveContainedPath
    participant K as Link Stage (Driver)
    participant D as Driver Operation
    C->>B: read("uploads/../reports/q3.csv")
    B->>R: resolve(nodePath, operation: "read")
    Note over R: 1. blank? → InvalidNodePathError<br/>2. inadmissible byte? → InvalidNodePathError(position)<br/>3. absolute form? → AbsolutePathError<br/>4. segment stack: "." dropped, ".." pops<br/>   underflow at any point → PathEscapesRootError
    R->>K: containOf("reports/q3.csv")
    Note over K: 5. longest existing prefix → real address<br/>6. real address under Real Root? else PathEscapesRootError(link-target)<br/>7. non-existent remainder appended lexically
    K-->>R: ContainedPath("reports/q3.csv")
    R-->>B: ContainedPath
    B->>D: read(ContainedPath)
    D-->>B: bytes
    B-->>C: { reached: true, bytes }
```

Step 4 alone refuses every purely lexical escape with no syscall at all, which is why Property 9 holds — a refused operation cannot have had an effect, because nothing was opened. Step 6 is what makes Property 5 hold, and it is the step the reference does not have in any form.

**Why the comparison is against the Real Root and not the configured string.** A Root Boundary is frequently itself reached through a link — a mounted volume, a per-deployment symlink. Comparing a link-resolved candidate against an unresolved root would refuse every legitimate path under such a root; comparing an unresolved candidate against an unresolved root is the reference. The Real Root is computed once, at Driver construction, by `realpath` on the configured Root Boundary; a configured root that does not exist is a Host construction failure (criterion 10.10).

**Why `ContainedPath` is root-relative and not a Host Path.** Criterion 1.11 forbids the Root Boundary appearing in any diagnostic reported to a Consumer Author. If a Contained Path Value carried the root, every error constructed anywhere in the member would have to be redacted, and one forgotten redaction is the disclosure. Making the value root-relative means the root exists in exactly one function — `toHostPath` in the Local Driver — and Property 10 becomes a statement about one file rather than about every error site.

### Dependency direction

- `src/core/` imports `@stackra/container` and `@stackra/contracts` and nothing else in this member except `src/errors/`.
- `src/drivers/*` imports `src/core/` and `src/errors/`. No Driver imports another Driver.
- `src/core/` never imports `src/drivers/*`. The one file that names both is `src/core/filesystem-core.module.ts`, the Key Table, which is composition rather than capability — the same exception spec 014's design makes for the same reason.
- Nothing in the member imports from `services/*` (oxlint `no-restricted-imports`), from `@nestjs/*` or from `rxjs` (ADR-0009's Excluded-Framework List).

## Components

### 1. `Filesystem` — the Port Type

**Responsibility:** declare the capability, backend-neutrally, as the type the Keyed Token resolves to.

**Location:** `src/core/filesystem.interface.ts`. In this member, not in `@stackra/contracts`, per ADR-0035 and criterion 10.2. Named for the capability, per ADR-0038 Amendment 1 and criterion 10.3 — not `IFilesystemDriver`, not `FilesystemDriver`, both of which spec 013 criterion 7.7 rejects and the reference's one name contained. Console commands for the Filesystem Package are registered via defineConsoleCommand (spec 030), placing the Command Table in the same structure as the Redis Package's command families.

**The rule that decides whether a failure is a value or a throw**, applied to every operation below: **a condition the Consumer Author is expected to branch on is a returned value; a condition meaning the request itself was malformed or inadmissible is thrown.** Absence and access denial on a read are the first kind — the reference's `exists`-then-`get` pair is precisely the race a returned union removes. A containment violation, a ceiling breach, an invalid Byte Range and an unsupported encoding are the second kind. Both kinds carry the same objects: a Failure Outcome **is** a `FilesystemError` instance, returned in one position and thrown in the other.

```typescript
/**
 * The capability: read, write, move, list and remove a Node inside a bounded root.
 *
 * @remarks
 * Every path parameter is a Node Path interpreted relative to the addressed Disk's
 * Root Boundary. An absolute Node Path is refused rather than reinterpreted
 * (criterion 1.3), and a Node Path resolving outside the Root Boundary is refused
 * whether it escapes lexically or through a link (criteria 1.2, 1.5).
 *
 * Every operation is asynchronous so that a Driver backed by a process satisfies the
 * same contract as one backed by memory. The Memory Driver resolves already-settled
 * promises and awaits nothing internally, which is what makes Property 27 hold for it.
 *
 * Byte payloads are `Uint8Array` rather than a runtime-specific buffer type, so this
 * Port Type carries no backend and no runtime (criterion 10.18).
 */
export interface Filesystem {
  /**
   * Read a whole File.
   *
   * @param path - the Node Path to read.
   * @returns a Read Result: the Byte Payload where a Node was reached, the Failure
   *   Outcome where none was.
   * @throws {PathEscapesRootError} When the Node Path resolves outside the Root Boundary.
   * @throws {AbsolutePathError} When the Node Path names an absolute address.
   * @throws {InvalidNodePathError} When the Node Path is blank or records an inadmissible byte.
   * @throws {ReadExceedsCeilingError} When the File's byte length exceeds the Maximum
   *   Buffered Read Size (criterion 2.2).
   * @throws {NodeKindMismatchError} When a Directory exists at the Contained Path.
   */
  read(path: string): Promise<ReadResult>;

  /**
   * Read a whole File and decode it as text.
   *
   * @param path - the Node Path to read.
   * @param encoding - the character encoding to decode under; must be one the Driver records.
   * @throws {UnsupportedEncodingError} When the Driver records no such encoding; the
   *   diagnostic names the supplied encoding and the recorded set (criterion 2.8).
   */
  readText(path: string, encoding: EncodingName): Promise<TextReadResult>;

  /**
   * Read part of a File.
   *
   * @param range - the start offset and length, both whole and non-negative. A length
   *   exceeding the bytes remaining is clamped to them (criterion 2.10).
   * @throws {InvalidByteRangeError} When the start offset is at or beyond the File's byte
   *   length, or either value is negative or not whole (criteria 2.9, 2.11).
   */
  readRange(path: string, range: ByteRange): Promise<ReadResult>;

  /**
   * Open a Read Stream over a File.
   *
   * @returns a Read Stream holding at most the Read Chunk Size in the reading process.
   */
  openRead(path: string): Promise<ReadStream>;

  /** Report whether a Node exists at the Node Path and, where one does, its Node Kind. */
  probe(path: string): Promise<ProbeResult>;

  /** Report a Node's Node Metadata, or the Failure Outcome reached instead. */
  metadata(path: string): Promise<MetadataResult>;

  /**
   * Write a Byte Payload as a whole File, readable whole or not at all.
   *
   * @throws {TargetExistsError} When a Node exists and the Overwrite Disposition refuses.
   * @throws {ParentDirectoryAbsentError} When the containing Directory is absent and no
   *   parent creation was requested (criterion 4.10).
   * @throws {FingerprintMismatchError} When a Content Fingerprint was supplied and does not
   *   match the one reported for the target (criterion 8.6).
   */
  write(path: string, bytes: Uint8Array, options?: WriteOptions): Promise<WriteOutcome>;

  /** Record a Byte Payload's bytes after the bytes already recorded at a File. */
  append(path: string, bytes: Uint8Array, options?: AppendOptions): Promise<WriteOutcome>;

  /**
   * Open a Write Stream. The target's previous byte sequence stays readable until the
   * Write Stream is closed (criteria 4.4, 4.5).
   */
  openWrite(path: string, options?: WriteOptions): Promise<WriteStream>;

  /** Copy a File, or a Directory where a recursive copy is requested. */
  copy(source: string, destination: string, options?: TransferOptions): Promise<TransferOutcome>;

  /** Move a File, including to a destination the Driver records on a different volume. */
  move(source: string, destination: string, options?: TransferOptions): Promise<TransferOutcome>;

  /** Remove one File. Reports the count removed: one, or zero where none existed. */
  remove(path: string): Promise<RemovalOutcome>;

  /** Create a Directory. Reports how many Directories the operation created. */
  createDirectory(path: string, options?: DirectoryOptions): Promise<DirectoryOutcome>;

  /**
   * Remove a Directory.
   *
   * @throws {DirectoryNotEmptyError} When the Directory contains a Node and no recursive
   *   removal was requested; the diagnostic names the count it contains (criterion 6.5).
   * @throws {RootBoundaryNotRemovableError} When the Contained Path is the Root Boundary.
   * @throws {PartialRemovalError} When a recursive removal fails after removing at least
   *   one Node; it carries the count removed and the Node Path it failed at (criterion 6.7).
   */
  removeDirectory(path: string, options?: RemovalOptions): Promise<RemovalOutcome>;

  /** Return one Listing Page of a Directory's contents. */
  list(path: string, options?: ListOptions): Promise<ListingPage>;

  /** Report which optional operations the selected Disk's Driver performs (criterion 9.3). */
  capabilities(): CapabilityReport;

  /**
   * Return a reference to one File that the Driver honours until `options.expiresAt` and
   * refuses after it. Optional: a Driver reports whether it performs this operation.
   *
   * @throws {CapabilityAbsentError} When the Capability Report records no such operation;
   *   the diagnostic names the selected Key (criterion 9.2).
   * @throws {ExpiryNotInFutureError} When the expiry instant is not later than the instant
   *   the Clock reports (criterion 9.4).
   */
  temporaryAccess(path: string, options: TemporaryAccessOptions): Promise<TemporaryAccessResult>;
}
```

Sixteen operations replace the reference's fourteen, and the correspondence is not one-to-one: `get` becomes four reads (whole, text, range, stream) because one unbounded UTF-8 read is defects 12 and 13; `exists` becomes `probe` because a boolean answered a third question neither caller asked (Assumption 13, defect 18); `url` is gone entirely, because the reference's was the resolved Host Path (defect 5) and a publicly addressable URL belongs to `storage` under the boundary `requirements.md` draws; `size` and `lastModified` collapse into `metadata`, which reads the Node once and reports the Node Kind with it (defects 14, 29).

### 2. `ContainedFilesystem` — the Driver Operations, and the reason a Driver cannot escape

**Responsibility:** the same operation set over a `ContainedPath`, so that "every operation routes through the resolver" is a type rule.

**Location:** `src/core/contained-filesystem.interface.ts`, with the brand in `src/core/path/contained-path.type.ts`.

```typescript
/**
 * A Node Path that has been resolved, normalised and verified to lie within a Disk's
 * Root Boundary. Root-relative: it never carries the Root Boundary itself.
 *
 * @remarks
 * The brand is not decoration. `resolveContainedPath` is the only function in this member
 * that constructs one, so a Driver Operation cannot be called with a caller-supplied
 * string — that is a compile error rather than a review finding. This is the whole of
 * Property 1's mechanism, and it is what the reference lacked at `local.driver.ts:218`.
 */
export type ContainedPath = string & { readonly __containedPath: unique symbol };

/**
 * What every Driver satisfies. The same operations as `Filesystem`, over Contained Path
 * Values, with no limits applied and no Node Path ever visible.
 *
 * @remarks
 * Named `ContainedFilesystem` rather than `FilesystemDriver`: spec 013 criterion 7.7
 * rejects the word `driver` in a Port Type's name, and although this interface is not the
 * Port Type, publishing two names one letter apart in that respect invites the reviewer to
 * apply the wrong rule to the wrong type.
 */
export interface ContainedFilesystem {
  readonly capabilities: CapabilityReport;
  /** The Link Stage of the Path Resolver, supplied by the Driver. Identity where a Driver has no links. */
  contain(candidate: LexicalPath, intent: ResolutionIntent): Promise<ContainedPath>;
  read(path: ContainedPath): Promise<ReadResult>;
  readRange(path: ContainedPath, range: ByteRange): Promise<ReadResult>;
  openRead(path: ContainedPath, chunkSize: number): Promise<ReadStream>;
  probe(path: ContainedPath): Promise<ProbeResult>;
  metadata(path: ContainedPath): Promise<MetadataResult>;
  write(
    path: ContainedPath,
    bytes: Uint8Array,
    options: ResolvedWriteOptions,
  ): Promise<WriteOutcome>;
  append(
    path: ContainedPath,
    bytes: Uint8Array,
    options: ResolvedWriteOptions,
  ): Promise<WriteOutcome>;
  openWrite(path: ContainedPath, options: ResolvedWriteOptions): Promise<WriteStream>;
  copy(
    source: ContainedPath,
    destination: ContainedPath,
    options: ResolvedTransferOptions,
  ): Promise<TransferOutcome>;
  move(
    source: ContainedPath,
    destination: ContainedPath,
    options: ResolvedTransferOptions,
  ): Promise<TransferOutcome>;
  remove(path: ContainedPath): Promise<RemovalOutcome>;
  createDirectory(
    path: ContainedPath,
    options: ResolvedDirectoryOptions,
  ): Promise<DirectoryOutcome>;
  removeDirectory(path: ContainedPath, options: ResolvedRemovalOptions): Promise<RemovalOutcome>;
  list(path: ContainedPath, options: ResolvedListOptions): Promise<ListingPage>;
  temporaryAccess?(
    path: ContainedPath,
    options: TemporaryAccessOptions,
  ): Promise<TemporaryAccessResult>;
}
```

`temporaryAccess` is optional on this interface and total on `Filesystem`: a Driver either implements it and records it in its Capability Report, or does neither, and `withContainment` turns its absence into `CapabilityAbsentError` (criteria 9.2, 9.9). This is the same move spec 014's design makes for `keys()` and the reason it makes it — putting an operation no Driver can perform on the shared interface produces a Driver Author obliged to write a method that throws, which is the reference's `temporaryUrl` with better manners.

### 3. `resolveContainedPath` — the Path Resolver

**Responsibility:** be the only producer of a Contained Path Value, and refuse everything Requirement 1 requires refused.

**Location:** `src/core/path/resolve-contained-path.ts`, with `normalise-lexical-path.ts`, `assert-node-path.ts` and `contained-path.type.ts` beside it.

The Lexical Stage, which is where defect 1 lived:

```
normaliseLexicalPath(nodePath, operation):
    if nodePath is empty or is only whitespace:
        raise InvalidNodePathError(operation)                       # criterion 1.7
    for each byte index i of nodePath:
        if byte is NUL, or is inadmissible for this Driver:
            raise InvalidNodePathError(operation, position = i)     # criterion 1.8
    if nodePath starts with "/" or "\", or matches a drive-qualified
       or UNC form:
        raise AbsolutePathError(nodePath, operation)                # criterion 1.3 — refuse, never reinterpret
    stack ← []
    for each segment of nodePath split on "/" and "\":
        if segment is "" or ".":   continue                         # criterion 1.9 — a/./b and a/b are one address
        if segment is "..":
            if stack is empty:
                raise PathEscapesRootError(nodePath, operation, reason = "traversal")   # criterion 1.2
            pop stack
            continue
        push segment onto stack
    return LexicalPath(join stack with "/")                        # criterion 1.4 — an interior ".." is kept and applied
```

Two things about this body are load-bearing. **It performs no syscall**, so Property 9 holds for every lexical escape without argument: nothing was opened, so nothing was affected. And **it refuses on stack underflow rather than clamping**, which is the difference between this and `path.normalize`, which silently discards a leading `..` and would turn an escape into a legal path — the reinterpretation Assumption 4 rejects.

The Link Stage is the Driver's, called through `contain`. For the Local Driver:

```
contain(lexical, intent):                                          # criterion 1.5
    candidate ← join(realRoot, lexical)
    existing ← longest prefix of candidate that exists (by lstat, walking from realRoot)
    real ← realpath(existing)
    if real is not realRoot and real does not start with realRoot + separator:
        raise PathEscapesRootError(lexical, intent.operation, reason = "link-target")
    if intent is operate-on-the-link-itself (remove, metadata):
        if lstat(candidate) reports a link and its resolved target escapes realRoot:
            raise PathEscapesRootError(lexical, intent.operation, reason = "link-target")
    return ContainedPath(lexical)
```

For the Memory Driver, `contain` is `return ContainedPath(lexical)`: a Memory Node has no link target, so the Lexical Stage is total there. Both Drivers therefore share one path model, which is defect 3 closed and Property 8 stated across both.

**The final-component race, and what the design does about it.** A link created between `contain` and the operation's syscall is not refused by any check performed before that syscall. The Local Driver therefore does not rely on the check alone for the final component: a File open passes `O_NOFOLLOW`, so a final link is refused by the kernel at the moment of use; `rm` and `unlink` do not follow a final link by definition; and `createDirectory` uses `mkdir`, which fails on an existing link. What remains uncovered is an **intermediate** Directory replaced by a link mid-operation, which no userland resolver closes without an `openat`-relative primitive the runtime does not publish. Open Question 5 records the bound this design relies on: a Root Boundary whose ancestor Directories are writable only by the process's own user.

### 4. `withContainment` — the Bounded Surface

**Responsibility:** resolve, delegate, and keep the Root Boundary out of everything that leaves the member.

**Location:** `src/core/with-containment.ts`. In `core/` rather than in `drivers/`, for spec 014's reason: it wraps whichever Driver answered and belongs to none of them.

```typescript
/**
 * Wrap a Driver so that it satisfies `Filesystem`: resolve every Node Path to a Contained
 * Path Value first, refuse what Requirement 1 requires refused, and turn the absence of an
 * optional operation into a refusal naming the Key.
 *
 * @param inner - the Driver, already wrapped by `withLimits`.
 * @param options - the selected Key, for the diagnostics criteria 9.2 and 10.10 require.
 * @returns a `Filesystem` whose every operation resolves before it acts (Property 1).
 */
export function withContainment(
  inner: ContainedFilesystem,
  options: ContainmentOptions,
): Filesystem;
```

For a two-path operation it resolves **both** paths before performing anything (criterion 1.6, Property 6) and compares the two Contained Path Values for equality (criterion 5.6) and containment (criterion 5.8) before the Driver is called at all.

**On diagnostics.** Every error `withContainment` constructs carries the Node Path the Consumer Author supplied. Every error a Driver constructs carries a Contained Path Value, which is root-relative by construction. So no diagnostic in this member can contain the Root Boundary unless a Host Path is put there deliberately, and a Host Path exists in exactly one function. That is Property 10, and it is a statement about `to-host-path.ts` rather than about every error site.

### 5. `withLimits` — the Limit Decorator

**Responsibility:** apply the three sizes, and the three defaults where a Key Entry records none.

**Location:** `src/core/with-limits.ts`.

```typescript
/** The three bounds a Disk's Driver Configuration may record. Criterion 12.11. */
export interface Limits {
  /** Criterion 2.2. Defaults to 8_388_608 — 8 MiB. */
  readonly maximumBufferedReadBytes: number;
  /** Criterion 2.3. Defaults to 65_536 — 64 KiB. */
  readonly readChunkBytes: number;
  /** Criterion 7.5. Defaults to 1_000. */
  readonly listingPageSize: number;
}
```

The three defaults, and the reason each is that number rather than another. **8 MiB** for the buffered read ceiling: large enough that a configuration file, a document or a modest image is an ordinary buffered read, small enough that a hundred concurrent reads is under a gigabyte, and a caller who needs more has `openRead`. **64 KiB** for the Read Chunk Size: it is the runtime's own default `highWaterMark` for a file stream, so the default costs no copy and no surprise. **1000** for the Listing Page Size: the same number spec 014 chose for its Maximum Entry Count, so a reader of two members recognises a default rather than a measurement. The reference offers no precedent for any of the three because it has no ceiling, no chunking and no paging at all. Open Question 3 is where a composer disputes them.

The ceiling is checked against the byte length `metadata` reports **before** the read is issued, not by reading and measuring — reading first to discover the read was too large is the outage criterion 2.2 exists to prevent.

### 6. `LocalFilesystem` — the Local Driver

**Responsibility:** record each Node in the filesystem of the host running the process.

**Location:** `src/drivers/local/`.

**Its one privilege and its one obligation.** It is the only component that holds a Real Root, and `toHostPath` is the only function that joins it to a Contained Path Value:

```typescript
/**
 * The only place a Host Path exists.
 *
 * @remarks
 * Callers pass the result straight to a runtime call and never to an error constructor,
 * a Continuation Reference or a Temporary Access Reference. Property 10 is checkable
 * because this is the one function that could break it.
 */
function toHostPath(realRoot: string, path: ContainedPath): string;
```

**The write pipeline** — criteria 4.1 through 4.7, and Assumption 15's cross-process reader:

```
write(path, bytes, options):
    assertParents(path, options)                         # criteria 4.9, 4.10
    if options.expectedFingerprint is present:
        current ← fingerprintOf(path)                    # criterion 8.6
        if current ≠ options.expectedFingerprint:
            raise FingerprintMismatchError(path)
    existedBefore ← probe(path) reached a Node           # criterion 4.1 / 4.7's Write Outcome field
    temp ← create(".<basename>.<random>.partial" in the target's own Directory, O_EXCL)
    try:
        write every byte of bytes to temp
        temp.sync()                                      # the bytes are durable before publication
        if options.overwrite is REPLACE:
            rename(temp, target)                         # atomic publication — criteria 4.2, 4.3
        else:
            link(temp, target)                           # fails EEXIST if occupied — criterion 4.6
            unlink(temp)
        fsync(the target's Directory)                    # the name is durable
    catch failure:
        unlink(temp), ignoring a second failure
        re-raise failure mapped through mapErrno
    return WriteOutcome { existedBefore, fingerprint: fingerprintOf(target) }
```

The Temporary Node is in the **target's own Directory** and not in a scratch directory, for two reasons that both matter: `rename` and `link` are atomic only within one volume, and a Temporary Node under the Root Boundary is a Node this Disk may legally hold, whereas one outside it would be an operation the containment rules forbid this Driver from performing at all.

```mermaid
stateDiagram-v2
    [*] --> Validated: options and fingerprint checked
    Validated --> TempOpen: O_EXCL create beside target
    TempOpen --> TempWritten: bytes written
    TempWritten --> TempDurable: fsync(temp)
    TempDurable --> Published: rename (replace) / link+unlink (refuse)
    Published --> [*]: WriteOutcome reported
    TempOpen --> Aborted: any failure
    TempWritten --> Aborted: any failure
    TempDurable --> Aborted: any failure
    Aborted --> [*]: temp unlinked, target's previous bytes still readable
    note right of Aborted
        Criterion 4.3. A reader in another process
        observes the previous byte sequence at every
        instant of every path through this diagram.
    end note
```

**`move` across a storage volume boundary** — criterion 5.4, defect 10:

```
move(source, destination, options):
    try rename(source, destination)                       # the same-volume case, one syscall
    catch EXDEV:
        temp ← create(".<basename>.<random>.partial" in the destination's Directory, O_EXCL)
        stream source's bytes into temp; temp.sync()
        publish temp at destination as in write()          # the destination exists whole
        unlink(source)                                    # only now — criterion 5.5
```

The source is unlinked **after** the destination is published, so any prefix of the failure path leaves the source readable, which is criterion 5.5 and Property 37.

**The Content Fingerprint** is the hex digest of the Validator Tuple — inode number, byte length and modification instant in nanoseconds — read from one `stat(path, { bigint: true })`. Three consequences, each deliberate. It costs no file read, so `metadata` on a large File is one syscall rather than a full digest. It changes on every write through this member by construction, because publication renames a **new** inode over the target. And it is digested rather than reported raw so that it discloses no host metadata and has a fixed width. There is no keyed digest: an HMAC would need a secret value, this member declares none, and `.agents/rules/secrets.md` makes the value a human's to set — so a keyed fingerprint would be a credential requirement invented for a non-requirement. The residual collision path — a foreign writer reproducing an identical inode, length and nanosecond instant — is named in Open Question 4.

**Its Capability Report records no `temporaryAccess`** (criterion 9.6). A local Directory has nothing that expires, and the reference's answer — return the absolute Host Path and ignore the expiry — is defect 33, the one method whose name is a security promise keeping none of it.

### 7. `MemoryFilesystem` — the Memory Driver

**Responsibility:** record each Node in the memory of the process that wrote it, with the same path model, the same Failure Identities and the same Directory model as the Local Driver.

**Location:** `src/drivers/memory/`.

Four of the reference's defects are closed by the data model rather than by care.

**A Directory is a Node** (criteria 6.1, 6.10; defect 25). The store is `Map<ContainedPath, MemoryNode>` where a `MemoryNode` is a File or a Directory, and the root entry is created at construction. The reference's `makeDirectory` was a documented no-op, so an empty Directory could not exist and a test asserting Requirement 6 against it would have to assert something weaker than the same test against the Local Driver.

**Removal collects before it deletes** (defect 24). `for (const key of Array.from(store.keys()))`, never `store.keys()` directly — the reference mutated the collection it was iterating.

**A write is one synchronous statement** (criteria 4.2, 4.3; Property 27). Every operation body contains no `await`: the method is `async` because the port is, the critical section is not, so no reader can observe a partial state and no second writer can interleave between a check and a store. This is spec 014's mechanism for its `add`, applied to publication.

**The Content Fingerprint is a per-Node write counter with the byte length**, digested the same way as the Local Driver's Validator Tuple. Deterministic, collision-free within the process, and equal across two reads with no write between (criterion 8.5).

Its Capability Report records no `temporaryAccess` (criterion 9.7).

### 8. `ReadResult`, `ProbeResult`, `MetadataResult` — a failure that cannot be read as a value

**Location:** `src/core/read-result.type.ts`, `probe-result.type.ts`, `metadata-result.type.ts`.

```typescript
/** The three Failure Outcomes an operation's state can produce, as opposed to a request defect. */
export type StateFailure = NodeAbsentError | AccessDeniedError | UnrecognisedFailureError;

/**
 * What a read reports: whether a Node was reached, the Byte Payload where one was, and the
 * Failure Outcome where none was.
 *
 * @remarks
 * A discriminated union rather than `Uint8Array | undefined`, because criterion 3.3 requires
 * absence and access denial to be different answers and criterion 12.8 requires the failure
 * arm to carry no Byte Payload at the type level. The reference collapsed both into one
 * error message string, which is defect 15.
 */
export type ReadResult =
  | { readonly reached: true; readonly bytes: Uint8Array }
  | { readonly reached: false; readonly failure: StateFailure };

/** What `readText` reports. The same union with text in place of bytes. */
export type TextReadResult =
  | { readonly reached: true; readonly text: string }
  | { readonly reached: false; readonly failure: StateFailure };

/**
 * What an existence check reports: the Node Kind where a Node was reached.
 *
 * @remarks
 * Replaces the reference's `exists(): Promise<boolean>`, which swallowed a permission
 * refusal as `false` (defect 17) and answered `true` for a Directory under documentation
 * saying "file" (defect 18). Two callers wanted two questions; the boolean answered a third.
 */
export type ProbeResult =
  | { readonly reached: true; readonly kind: NodeKind }
  | { readonly reached: false; readonly failure: StateFailure };

/** What `metadata` reports. Criterion 8.8's absence is the failure arm. */
export type MetadataResult =
  | { readonly reached: true; readonly metadata: NodeMetadata }
  | { readonly reached: false; readonly failure: StateFailure };
```

Criterion 12.8's type-level assertion is `@ts-expect-error` on `result.bytes` where `result.reached` has not been narrowed: the failure arm has no `bytes`, so reading it is a compile error rather than `undefined` at run time.

### 9. `ListingPage` and the Continuation Reference

**Location:** `src/core/listing/` — `listing-page.interface.ts`, `directory-entry.interface.ts`, `encode-cursor.ts`, `decode-cursor.ts`.

```typescript
/** One Node a listing reports. Criteria 7.2, 7.3. */
export interface DirectoryEntry {
  /**
   * The Node Path within the Disk, ready to be passed straight back to a read.
   *
   * @remarks
   * Criterion 7.2, and defect 26: the reference returned bare entry names, so every call
   * site re-joined the path itself — and the re-join is exactly where defect 1 was
   * reintroduced, at every call site.
   */
  readonly path: string;
  readonly kind: NodeKind;
}

/** One response to a listing request. Criteria 7.5, 7.6, 7.10. */
export interface ListingPage {
  readonly entries: readonly DirectoryEntry[];
  /** Absent where no further entry remains. */
  readonly continuation?: ContinuationReference;
}
```

**Order is byte-wise ascending on the Contained Path Value**, which is what makes criterion 7.11's stability a property rather than a hope and what makes resumption possible without holding a handle: a Continuation Reference encodes the last reported Contained Path Value, and the next page re-reads the Directory and resumes after it. The alternative — holding an open directory handle between requests — is a leaked file descriptor per abandoned listing, which is a resource this member would have to reclaim with a timer, and a timer in a library is how a process fails to exit (spec 014's design makes the same argument about a sweeping cache).

**A page is not a snapshot.** A Node created or removed between two pages may be missed or reported; criterion 7.6 requires the entries _following_ the last one reported, which this satisfies exactly. Open Question 9 records the reading.

**A recursive listing terminates** (criterion 7.8, Property 55) by carrying, in the Listing Cursor, the identity digests of Directories it reached **through a link**. Only link-reached Directories need recording: a non-link descent cannot revisit, because the platforms in scope do not admit a hard-linked Directory. The cursor therefore grows with the number of Directory links encountered, not with the number of entries. Identities are digested before they are encoded, so a Continuation Reference discloses no host metadata and no Root Boundary.

### 10. The error set — three outcomes with distinct identities, and eighteen more

**Location:** `src/errors/`, one file per error, per ADR-0010.

The Failure Identity is the `code` field, following the shape spec 014's design read out of `packages/os/container/src/errors/invalid-scope.error.ts`: a concrete error extends the package's abstract error, declares `readonly code = "STACKRA_FILESYSTEM_<REASON>"`, carries the offending value as a public readonly field, and builds a message naming the value and what was expected.

```typescript
/** Every failure this member reports. The `code` is the Failure Identity criterion 3.10 requires. */
export abstract class FilesystemError extends Error {
  abstract readonly code: `STACKRA_FILESYSTEM_${string}`;
  /** The Node Path the Consumer Author supplied — never a Contained Path Value's Host form. */
  abstract readonly path: string | null;
}
```

The three outcomes the risk class is about are three types with three codes, matchable without reading a message (criteria 3.1, 3.2, 3.3, 3.11):

```typescript
/** No Node exists at the addressed Contained Path. Criterion 3.1. */
export class NodeAbsentError extends FilesystemError {
  readonly code = "STACKRA_FILESYSTEM_NODE_ABSENT";
}

/** A Node exists and the process is not permitted the requested operation on it. Criterion 3.2. */
export class AccessDeniedError extends FilesystemError {
  readonly code = "STACKRA_FILESYSTEM_ACCESS_DENIED";
}

/**
 * The reserved identity for a Driver failure this member records no identity for.
 * Criterion 3.11.
 */
export class UnrecognisedFailureError extends FilesystemError {
  readonly code = "STACKRA_FILESYSTEM_UNRECOGNISED_FAILURE";
  /** The Sanitised Cause: the Driver's own code and syscall, with no Host Path. */
  readonly failureCause: { readonly code: string; readonly syscall: string | null };
}
```

**The Sanitised Cause is a decision between two criteria, and 1.11 wins.** Criterion 3.11 requires the reported failure as the outcome's cause; a runtime filesystem error's own `path` field holds a Host Path, and criterion 1.11 admits no exception. So the cause is a two-field record rather than the original error, which keeps every fact a caller can act on — the code and the syscall — and drops the one that discloses the Root Boundary. This is the one place in the design where a criterion is satisfied in a narrower form than its words permit, and it is stated here rather than discovered by a reviewer.

### 11. The Keyed Provider Definition — the one blocked file

**Location:** `src/core/filesystem-core.module.ts`. ← **BLOCKED** on `defineKeyed`, `defineDriver` and `contributeKeys`, which spec 013 owns and which do not exist (`packages/os/container/src/` has no `keyed/`).

```typescript
// BLOCKED: defineKeyed, defineDriver and contributeKeys do not exist yet (spec 013).
export const localFilesystem = defineDriver(LOCAL_FILESYSTEM, {
  config: driverConfig<LocalFilesystemConfig>(),
  inject: [CLOCK],
  useFactory: (config, clock) => createLocalFilesystem(config, clock),
});

export const filesystemKeyed = defineKeyed(FILESYSTEM, {
  keys: {
    local: { driver: localFilesystem, config: { root: "./var/data" } },
    memory: { driver: memoryFilesystem },
  },
  defaultKey: "local", // criterion 10.6
});
```

Every other file in this design compiles against what `@stackra/container` publishes today — `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`. Until spec 013 lands, a composition reaches a Disk through `createLocalFilesystem(config, clock)` directly, which is the same value the Key Entry will produce; Open Question 2 records the ordering and the four criteria besides Requirement 10 that move if spec 013's Key Entry shape moves.

**A Driver for a remote backend is added as one Key Entry, from the contributing module's own composition** — spec 013 Requirement 5, and the whole payoff of this structure. No change to `Filesystem`, no change to any call site, no new subpath:

```typescript
// In the contributing module, not in this member.
export const reportsModule = defineModule({
  name: "reports",
  providers: [
    contributeKeys(filesystemKeyed, {
      archive: { driver: remoteFilesystem, config: { root: "reports/", credential: CREDENTIAL } },
    }),
    ReportsService,
  ],
});
```

`CREDENTIAL` is a Token resolved from the Secret Source (criterion 10.16). No value appears here, in any test, in any fixture or in any default — `.agents/rules/secrets.md`, and criterion 10.17's gate.

## Folder structure

```text
packages/os/filesystem/
├── src/
│   ├── core/
│   │   ├── filesystem.interface.ts                  Filesystem — the Port Type (criteria 10.2, 10.3)
│   │   ├── contained-filesystem.interface.ts        ContainedFilesystem — the Driver Operations
│   │   ├── filesystem.token.ts                      FILESYSTEM
│   │   ├── clock.interface.ts                       Clock — Open Question 6
│   │   ├── clock.token.ts                           CLOCK
│   │   ├── system-clock.ts                          the production Clock
│   │   ├── with-containment.ts                      the Bounded Surface (Requirement 1)
│   │   ├── with-limits.ts                           the Limit Decorator (criteria 2.2, 2.3, 7.5)
│   │   ├── limits.interface.ts                      the three bounds
│   │   ├── default-limits.ts                        8 MiB · 64 KiB · 1000 (criterion 12.11)
│   │   ├── capability-report.interface.ts           criterion 9.3
│   │   ├── optional-operation.type.ts               the optional-operation name set
│   │   ├── read-result.type.ts                      criterion 12.8's subject
│   │   ├── text-read-result.type.ts
│   │   ├── probe-result.type.ts                     replaces the reference's `exists`
│   │   ├── metadata-result.type.ts
│   │   ├── node-metadata.interface.ts               criteria 8.1–8.4, 8.10
│   │   ├── node-kind.type.ts
│   │   ├── byte-range.interface.ts
│   │   ├── encoding-name.type.ts                    criterion 2.8's recorded set
│   │   ├── read-stream.interface.ts                 criteria 2.3, 2.4
│   │   ├── write-stream.interface.ts                criteria 4.4, 4.5
│   │   ├── write-options.interface.ts               Overwrite Disposition, parents, fingerprint
│   │   ├── overwrite-disposition.type.ts            criteria 4.6, 4.7, 4.11
│   │   ├── write-outcome.interface.ts               criteria 4.1, 8.9
│   │   ├── transfer-options.interface.ts            criterion 4.11 — one option domain
│   │   ├── transfer-outcome.interface.ts
│   │   ├── removal-outcome.interface.ts             criteria 3.7, 3.8, 6.4
│   │   ├── directory-outcome.interface.ts           criteria 6.1, 6.2, 6.9
│   │   ├── temporary-access-options.interface.ts    criterion 12.9's subject — expiry required
│   │   ├── temporary-access-result.interface.ts     criterion 9.5
│   │   ├── path/
│   │   │   ├── contained-path.type.ts               the brand — Property 1's mechanism
│   │   │   ├── lexical-path.type.ts
│   │   │   ├── resolution-intent.type.ts            follow-the-link vs act-on-the-link
│   │   │   ├── normalise-lexical-path.ts            criteria 1.3, 1.4, 1.7, 1.8, 1.9
│   │   │   ├── resolve-contained-path.ts            the one function every operation routes through
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── normalise-lexical-path.test.ts
│   │   │       ├── resolve-contained-path.test.ts
│   │   │       └── escaping-path-corpus.ts          criterion 12.4's corpus, shared by both Drivers
│   │   ├── listing/
│   │   │   ├── listing-page.interface.ts
│   │   │   ├── directory-entry.interface.ts
│   │   │   ├── list-options.interface.ts
│   │   │   ├── continuation-reference.type.ts
│   │   │   ├── encode-cursor.ts                     opaque; carries no Root Boundary
│   │   │   ├── decode-cursor.ts
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── fingerprint/
│   │   │   ├── content-fingerprint.type.ts
│   │   │   ├── digest-validator-tuple.ts            criteria 8.4, 8.5
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── filesystem-core.module.ts                ← BLOCKED on defineKeyed (spec 013)
│   │   ├── index.ts                                 ./core subpath — exports the module too
│   │   └── __tests__/
│   │       ├── with-containment.test.ts
│   │       ├── with-limits.test.ts
│   │       ├── read-result.test-d.ts                criterion 12.8, vitest typecheck mode
│   │       └── temporary-access-options.test-d.ts   criterion 12.9
│   ├── drivers/
│   │   ├── local/
│   │   │   ├── local-filesystem.ts                  the Driver
│   │   │   ├── local-filesystem-config.interface.ts root, limits, encodings
│   │   │   ├── create-local-filesystem.ts           validates config (criteria 10.9, 10.10)
│   │   │   ├── to-host-path.ts                      the only function that holds the Real Root
│   │   │   ├── contain-local-path.ts                the Link Stage (criterion 1.5)
│   │   │   ├── publish-write.ts                     temp → fsync → rename/link (criteria 4.2, 4.3)
│   │   │   ├── move-across-volumes.ts               the EXDEV fallback (criterion 5.4)
│   │   │   ├── remove-tree.ts                       depth-first, reports partials (criterion 6.7)
│   │   │   ├── copy-tree.ts                         reports partials (criterion 5.9)
│   │   │   ├── map-errno.ts                         the errno → Failure Identity table
│   │   │   ├── local-fingerprint.ts                 the Validator Tuple
│   │   │   ├── define-local-filesystem.ts           ← BLOCKED on defineDriver (spec 013)
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── local-filesystem.test.ts
│   │   │       ├── local-containment.test.ts        the corpus, against a real Directory
│   │   │       ├── publish-write.test.ts            Property 27, including a second process
│   │   │       └── move-across-volumes.test.ts      EXDEV, injected
│   │   ├── memory/
│   │   │   ├── memory-filesystem.ts
│   │   │   ├── memory-node.type.ts                  a Directory is a Node (criterion 6.10)
│   │   │   ├── memory-filesystem-config.interface.ts
│   │   │   ├── create-memory-filesystem.ts
│   │   │   ├── memory-fingerprint.ts
│   │   │   ├── define-memory-filesystem.ts          ← BLOCKED on defineDriver (spec 013)
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   └── __tests__/
│   │       ├── conformance.test.ts                  Property 79 — both Drivers, one suite
│   │       └── capability-fixture-filesystem.ts     the fixture Requirement 9 needs
│   ├── errors/
│   │   ├── filesystem.error.ts                      abstract base
│   │   ├── node-absent.error.ts                     · access-denied.error.ts
│   │   ├── unrecognised-failure.error.ts            carries the Sanitised Cause
│   │   ├── path-escapes-root.error.ts               · absolute-path.error.ts
│   │   ├── invalid-node-path.error.ts               · node-kind-mismatch.error.ts
│   │   ├── read-exceeds-ceiling.error.ts            · invalid-byte-range.error.ts
│   │   ├── unsupported-encoding.error.ts            · target-exists.error.ts
│   │   ├── parent-directory-absent.error.ts         · fingerprint-mismatch.error.ts
│   │   ├── same-node.error.ts                       · destination-inside-source.error.ts
│   │   ├── directory-not-empty.error.ts             · root-boundary-not-removable.error.ts
│   │   ├── partial-removal.error.ts                 · partial-copy.error.ts
│   │   ├── capability-absent.error.ts               · expiry-not-in-future.error.ts
│   │   ├── storage-exhausted.error.ts               · invalid-driver-config.error.ts
│   │   ├── index.ts
│   │   └── __tests__/filesystem-errors.test.ts      identity distinctness (Property 19)
│   ├── index.ts                                     "." — types, token, errors. Binds nothing.
│   └── __tests__/surface.test.ts                     criteria 10.11, 10.12
├── surface.json                                      the Approved Surface List — Open Question 8
├── AGENTS.md                                         criteria 11.2, 11.5, 11.6
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json · package.json · turbo.jsonc · tsconfig.json
├── tsdown.config.ts · vitest.config.ts
```

Every source file carries ADR-0011's file contract block (`Purpose`, `Boundary`, `Runtime`, `Governing contract`), which `tools/scripts/doc-standard.mjs` enforces, and exports one symbol whose name matches the filename, per ADR-0010.

**`src/index.ts` re-exports a subset of `core`, not all of it** — the same finding spec 014's design records as its Open Question 6. Criterion 10.12 forbids the root publishing an implementation of the Port Type, and `filesystemKeyed` and the two Driver definitions are exactly that, so the root publishes `Filesystem`, `FILESYSTEM`, the result unions, the option and outcome types, `NodeMetadata`, `Clock`, `CLOCK` and every error class, and **not** `filesystemKeyed`. A composer reaches the Key Table at `@stackra/filesystem/core`, where the choice is visible in their own manifest. `surface.json` is what holds that decision, once this member is in `STRUCT_SCOPE`.

## Data Model

```typescript
/** What the Filesystem Surface reports about one Node. Criteria 8.1, 8.2, 8.3, 8.4, 8.10. */
export interface NodeMetadata {
  readonly kind: NodeKind;
  /** Absent where the Node is a Directory — criterion 8.10. */
  readonly byteLength?: number;
  readonly modifiedAt: Date;
  /** Absent where the Node is a Directory — criterion 8.4 names a File. */
  readonly fingerprint?: ContentFingerprint;
}

/** What a write reports. Criteria 4.1, 4.7, 8.9. */
export interface WriteOutcome {
  /** Whether a Node existed at the target Contained Path before this write. */
  readonly existedBefore: boolean;
  readonly fingerprint: ContentFingerprint;
}

/** What a removal reports. Criteria 3.7, 3.8, 6.4, 6.6. */
export interface RemovalOutcome {
  /** The count of Nodes the removal removed. Zero where none existed — never an error. */
  readonly removedCount: number;
}

/** What a Directory creation reports. Criteria 6.1, 6.2, 6.9. */
export interface DirectoryOutcome {
  readonly createdCount: number;
}

/** The Local Driver's Driver Configuration. */
export interface LocalFilesystemConfig {
  /** The Root Boundary. No default — criterion 10.9, against the reference's `./storage`. */
  readonly root: string;
  readonly maximumBufferedReadBytes?: number;
  readonly readChunkBytes?: number;
  readonly listingPageSize?: number;
  /** The character encodings this Disk records. Criterion 2.8's diagnostic enumerates it. */
  readonly encodings?: readonly EncodingName[];
}

/** One Node inside the Memory Driver. Never crosses the package boundary. */
export type MemoryNode =
  | {
      readonly kind: "file";
      readonly bytes: Uint8Array;
      readonly modifiedAt: Date;
      /** Monotonic per Node; the Memory Driver's Validator Tuple. */
      readonly version: number;
    }
  | { readonly kind: "directory"; readonly modifiedAt: Date };
```

```mermaid
erDiagram
    DISK ||--|| DRIVER_CONFIGURATION : "configured by"
    DISK ||--|| ROOT_BOUNDARY : "bounded by"
    DISK ||--o{ NODE : "contains"
    NODE ||--|| NODE_METADATA : "reports"
    NODE ||--o| CONTENT_FINGERPRINT : "where a File"
    LISTING_PAGE ||--o{ DIRECTORY_ENTRY : "carries"
    LISTING_PAGE ||--o| CONTINUATION_REFERENCE : "where entries remain"
    DIRECTORY_ENTRY ||--|| NODE : "addresses"
    WRITE_OUTCOME ||--|| CONTENT_FINGERPRINT : "records"
```

| Field                             | Type                 | Optional | Meaning                                                                 | Mutable after write                                           |
| --------------------------------- | -------------------- | -------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `NodeMetadata.kind`               | `NodeKind`           | no       | Whether the Node is a File or a Directory                               | No — a kind change is a removal and a creation                |
| `NodeMetadata.byteLength`         | `number`             | yes      | The File's byte length; absent for a Directory                          | No — read from the Node at each request                       |
| `NodeMetadata.modifiedAt`         | `Date`               | no       | The Node's last-modification instant, from the Node                     | No — not the Clock's instant; see criterion 12.6's scope      |
| `NodeMetadata.fingerprint`        | `ContentFingerprint` | yes      | The digest a conditional write is decided against                       | No — a new write records a new one                            |
| `WriteOutcome.existedBefore`      | `boolean`            | no       | Whether the target was occupied before this write                       | No — a report, not a stored field                             |
| `WriteOutcome.fingerprint`        | `ContentFingerprint` | no       | The fingerprint this write recorded (criterion 8.9)                     | No                                                            |
| `RemovalOutcome.removedCount`     | `number`             | no       | How many Nodes the removal removed; zero is an outcome, not an error    | No                                                            |
| `DirectoryOutcome.createdCount`   | `number`             | no       | How many Directories the creation created; zero where one existed       | No                                                            |
| `LocalFilesystemConfig.root`      | `string`             | no       | The Root Boundary. **No default** — the reference's default is defect 4 | No — the Real Root is derived once at construction            |
| `LocalFilesystemConfig.encodings` | `EncodingName[]`     | yes      | Which encodings this Disk decodes under                                 | No — read once at construction                                |
| `MemoryNode.bytes`                | `Uint8Array`         | no       | The File's recorded bytes                                               | No — a write replaces the whole `MemoryNode` in one statement |
| `MemoryNode.version`              | `number`             | no       | Monotonic write counter; the fingerprint's input                        | No — incremented by recording a new `MemoryNode`              |
| `ContainedPath` (brand)           | `string & {…}`       | no       | A root-relative, normalised, verified address                           | No — a value produced once by the resolver and never edited   |

### Migrations

None. This member creates no schema and owns no database. The one migration-shaped concern is the **Temporary Node naming convention**: `.<basename>.<random>.partial` inside the target's Directory. It is chosen so that an orphan left by a killed process is recognisable, is never mistaken for a Node a listing should report (a listing reports it, because it is a File in that Directory — and Open Question 7 records that as the one question about it), and cannot be read as the target by any caller, because publication is a rename and the temporary name is never the target's.

## Correctness Properties

Property 1: Every operation acts on a Contained Path Value and nothing else

For every operation of the Filesystem Surface and every Node Path a Consumer Author supplies, the value the Driver Operation receives in each path position is a Contained Path Value produced by `resolveContainedPath` for that Node Path, and no Driver Operation is reachable with a value that function did not produce.

**Validates: Requirements 1.1**

Property 2: Every Node Path in the Escaping Path Corpus is refused, for every operation

For every Node Path in the Escaping Path Corpus — every lexically escaping form, every absolute form, every form escaping through a link, every form mixing them, and every one of them percent-, backslash- and mixed-separator-encoded — crossed with every operation of the Filesystem Surface and with both the Local Driver and the Memory Driver, the operation is refused with a Failure Identity not equal to the Absence Outcome's, and the diagnostic names the supplied Node Path and the operation.

**Validates: Requirements 1.2, 12.4**

Property 3: An absolute Node Path is refused rather than reinterpreted

For every Node Path naming an absolute address — a leading separator, a drive-qualified form, or a UNC form — every operation of the Filesystem Surface refuses it with a diagnostic naming that Node Path, and no Node exists at the address that Node Path would have named had it been joined to the Root Boundary.

**Validates: Requirements 1.3**

Property 4: A parent-directory segment resolving inside the Root Boundary is performed

For every Node Path composed of segments whose running segment stack never underflows, the operation is performed on the Node at the Contained Path Value that stack yields, and the result is identical to the result of supplying that Contained Path Value's own string form directly.

**Validates: Requirements 1.4**

Property 5: Containment is decided after link resolution, not before

For every link inside a Disk's Root Boundary whose target lies outside that Root Boundary, and for every operation of the Filesystem Surface addressing a Node Path that reaches that link, the operation is refused with a diagnostic naming the supplied Node Path; and for every link inside that Root Boundary whose target also lies inside it, the same operations are performed on the Node the link's target addresses.

**Validates: Requirements 1.5**

Property 6: A two-path operation resolves both paths before acting on either

For every operation of the Filesystem Surface taking two Node Paths and every pair of Node Paths, each of the two is resolved by `resolveContainedPath` before any Driver Operation is called; and where either of the two is refused by any of criteria 1.2, 1.3, 1.5, 1.7 or 1.8, neither Node is read, written, removed or listed.

**Validates: Requirements 1.6**

Property 7: A degenerate Node Path is refused with the position of its defect

For every Node Path that is empty or consists only of whitespace, every operation of the Filesystem Surface refuses it with a diagnostic naming the operation; and for every Node Path recording a byte the addressed Disk's Driver does not admit, every operation refuses it with a diagnostic naming that byte's position in the supplied Node Path.

**Validates: Requirements 1.7, 1.8**

Property 8: Two Node Paths resolving to one Contained Path Value address one Node

For every pair of Node Paths that resolve to one Contained Path Value — differing only in redundant separators, `.` segments, interior `..` segments, or separator character — and for both the Local Driver and the Memory Driver, a write through one followed by a read through the other reports the written bytes, and a removal through one reports the other as absent.

**Validates: Requirements 1.9**

Property 9: A refused operation leaves the Disk exactly as it was

For every Node Path refused under criteria 1.2, 1.3, 1.5, 1.7 or 1.8, and for every operation of the Filesystem Surface, the set of Nodes the addressed Disk holds and the bytes and Node Metadata of each are identical immediately after the refusal to their values immediately before the request.

**Validates: Requirements 1.10**

Property 10: No diagnostic discloses the Root Boundary

For every diagnostic the Filesystem Surface reports to a Consumer Author — every error message, every error field, every Sanitised Cause and every Continuation Reference — the reported value contains no substring equal to the addressed Disk's Root Boundary or to its Real Root, for every Root Boundary including ones whose string form appears inside a Node Path.

**Validates: Requirements 1.11**

Property 11: A buffered read round-trips every byte sequence

For every byte sequence of length at most the Maximum Buffered Read Size — including sequences that decode to no valid text, sequences containing a zero byte, and the empty sequence — a write of that sequence followed by a buffered read of the same Node Path returns a Read Result reporting a reached Node whose Byte Payload is byte-for-byte equal to the sequence written.

**Validates: Requirements 2.1, 2.6**

Property 12: A buffered read beyond the ceiling is refused before it allocates

For every File whose byte length exceeds the addressed Disk's Maximum Buffered Read Size, a buffered read of that File is refused with a diagnostic naming that byte length and that Maximum Buffered Read Size, and the reading process's allocation for that request does not exceed the Read Chunk Size.

**Validates: Requirements 2.2**

Property 13: A Read Stream is ordered and bounded

For every File and every Read Chunk Size, consuming a Read Stream over that File to completion yields the bytes recorded at that File in the order recorded, and no chunk the Filesystem Surface holds at one instant exceeds that Read Chunk Size.

**Validates: Requirements 2.3, 2.4**

Property 14: A Byte Range returns exactly the bytes it identifies, clamped at the File's end

For every File and every Byte Range whose start offset is less than that File's byte length, the returned Byte Payload equals the subsequence of that File's bytes beginning at that start offset and running for the smaller of the requested length and the bytes remaining after that start offset.

**Validates: Requirements 2.5, 2.10**

Property 15: Text is a decoding over the Byte Payload

For every File and every character encoding the addressed Disk's Driver records, a text read of that File returns the text that File's Byte Payload decodes to under that encoding, and equals the result of decoding the Byte Payload a buffered read of the same File returns.

**Validates: Requirements 2.7**

Property 16: An unrecorded encoding is refused, naming the recorded set

For every character encoding name the addressed Disk's Driver does not record, a text read naming that encoding is refused with a diagnostic naming that encoding and every encoding that Driver records, and no byte of the File is decoded.

**Validates: Requirements 2.8**

Property 17: A Byte Range outside the admitted domain is refused, naming the rejected value

For every Byte Range whose start offset is at or beyond the addressed File's byte length, the read is refused with a diagnostic naming that start offset and that byte length; and for every Byte Range whose start offset or length is negative, not a whole number, `NaN`, or an infinity, the read is refused with a diagnostic naming the rejected value.

**Validates: Requirements 2.9, 2.11**

Property 18: Absence and access denial are reported from the condition that actually holds

For every operation of the Filesystem Surface and every Contained Path Value, the Filesystem Surface reports an Absence Outcome exactly when no Node exists at that Contained Path Value, and an Access Denial Outcome exactly when a Node exists there and the process is not permitted the requested operation on it; each naming the supplied Node Path. This holds for a Node Metadata request as for every other operation.

**Validates: Requirements 3.1, 3.2, 8.8**

Property 19: Failure Identities are pairwise distinct across the whole set

For every pair of distinct error types the Filesystem Package publishes, their Failure Identities are not equal; and in particular the Absence Outcome's and the Access Denial Outcome's are not equal, so a Consumer Author distinguishes them without inspecting a diagnostic message.

**Validates: Requirements 3.3**

Property 20: An existence check answers with a Node Kind or with a Failure Outcome, never with a guess

For every Contained Path Value, an existence check reports the Node Kind of the Node there where one exists and the process may inspect it; reports an Access Denial Outcome where a Node exists and the process may not inspect it; and reports an Absence Outcome where no Node exists — so that no permission refusal is ever reported as absence.

**Validates: Requirements 3.4, 3.5**

Property 21: A File operation on a Directory is refused by kind

For every Contained Path Value a Directory exists at and every operation of the Filesystem Surface whose subject is a File, the operation is refused with a diagnostic naming that Contained Path Value's Node Kind and the requested operation, and no byte of any Node is read or written.

**Validates: Requirements 3.6**

Property 22: A removal reports exactly what it removed

For every Contained Path Value, a removal reports a removed count of one where a Node existed there immediately before and the process was permitted to remove it, reports zero where no Node existed there, and reports an Access Denial Outcome where a Node existed and the process was not permitted to remove it; and immediately after a removal reporting one, that Contained Path Value reports an Absence Outcome.

**Validates: Requirements 3.7, 3.8, 3.9**

Property 23: Every Failure Outcome carries an identity and the supplied Node Path

For every Failure Outcome the Filesystem Surface reports, through any operation, whether returned as a value or thrown, the reported value carries a Failure Identity drawn from the Filesystem Package's published set and the Node Path the Consumer Author supplied.

**Validates: Requirements 3.10**

Property 24: An unrecognised Driver failure keeps its cause under the reserved identity

For every failure a Driver reports that the Filesystem Package records no Failure Identity for, the Filesystem Surface reports a Failure Outcome carrying the reserved identity for an unrecognised failure and a Sanitised Cause recording that failure's own code and syscall; and the reported value contains no Host Path.

**Validates: Requirements 3.11**

Property 25: The two Drivers report one Failure Identity per condition

For every condition both the Local Driver and the Memory Driver can be placed in — absence, access denial, a kind mismatch, an occupied target, an absent parent, a non-empty Directory, a fingerprint mismatch, a self-directed transfer, a Root Boundary removal, and each containment refusal — the Failure Identity the Filesystem Surface reports through one Driver equals the one it reports through the other.

**Validates: Requirements 3.12**

Property 26: A Write Outcome states the target's prior occupancy

For every Contained Path Value and every Byte Payload, the Write Outcome a write reports states that a Node existed before the write exactly when one did, and a read of that Contained Path Value immediately after reports a Byte Payload equal to the written Byte Payload.

**Validates: Requirements 4.1**

Property 27: A write is observed whole or not at all

For every Byte Payload written to a Contained Path Value and every instant at which a concurrent reader — in the same process for either Driver, and in a second operating-system process for the Local Driver — reads that Contained Path Value, the byte sequence that reader observes equals either the sequence recorded before the write began or the sequence the write records, and no other sequence.

**Validates: Requirements 4.2**

Property 28: A failed write preserves the previous byte sequence

For every write that fails at any point before recording every byte of its Byte Payload — at creation, mid-write, at the durability step, or at publication — a subsequent read of the target Contained Path Value reports the byte sequence recorded before that write began, and reports an Absence Outcome where no Node was recorded there before.

**Validates: Requirements 4.3**

Property 29: A Write Stream publishes at closure and not before

For every Write Stream over a Contained Path Value and every sequence of writes to it, a read of that Contained Path Value issued while the Write Stream is open reports the byte sequence recorded before it was opened; and a read issued after it is closed reports a byte sequence equal to the concatenation of the bytes supplied to it, in the order supplied.

**Validates: Requirements 4.4, 4.5**

Property 30: The Overwrite Disposition decides an occupied target

For every Contained Path Value a Node exists at and every Byte Payload: where the Overwrite Disposition refuses an existing Node, the write is refused with a diagnostic naming the supplied Node Path and the Node's bytes are unchanged; and where it replaces, the Node's bytes equal the supplied Byte Payload and the Write Outcome states that a Node existed.

**Validates: Requirements 4.6, 4.7**

Property 31: An append extends and never replaces

For every File and every sequence of Byte Payloads appended to it, the byte sequence recorded at that File equals the concatenation of the sequence recorded before the first append and each appended Byte Payload in append order.

**Validates: Requirements 4.8**

Property 32: Parent creation is requested, never assumed

For every Contained Path Value whose containing Directory does not exist: where parent creation is requested, every absent containing Directory exists after the operation and the Byte Payload is recorded; and where it is not requested, the operation is refused with a diagnostic naming the absent Directory's Node Path and no Directory is created.

**Validates: Requirements 4.9, 4.10**

Property 33: Write, copy and move admit one option domain

For every Overwrite Disposition value and every parent-creation request, each of the write operation, the copy operation and the move operation admits that value, and the behaviour each exhibits for an occupied target and for an absent parent is the behaviour Properties 30 and 32 state.

**Validates: Requirements 4.11**

Property 34: A copy duplicates the source and preserves it

For every File and every destination Contained Path Value, a copy records at the destination a byte sequence equal to the source File's bytes, and a read of the source Contained Path Value after the copy reports the byte sequence recorded before it.

**Validates: Requirements 5.1, 5.2**

Property 35: A move relocates

For every File and every destination Contained Path Value, a move records at the destination a byte sequence equal to the source File's bytes and reports an Absence Outcome for the source Contained Path Value.

**Validates: Requirements 5.3**

Property 36: A move across a storage volume boundary relocates identically

For every File and every destination Contained Path Value the addressed Disk's Driver records on a different storage volume from the source, the move satisfies Property 35 — the destination carries the source's bytes and the source reports an Absence Outcome — with no observable difference from the same-volume case other than duration.

**Validates: Requirements 5.4**

Property 37: A failed move preserves the source

For every move that fails at any point after recording part of the destination, a read of the source Contained Path Value reports the byte sequence recorded before the move began.

**Validates: Requirements 5.5**

Property 38: A self-directed copy or move is refused

For every pair of Node Paths that resolve to one Contained Path Value, a copy and a move supplied that pair are each refused with a diagnostic naming both supplied Node Paths, and the Node at that Contained Path Value is unchanged.

**Validates: Requirements 5.6**

Property 39: A recursive copy reproduces the subtree

For every Directory and every destination Contained Path Value not contained by it, a recursive copy records at the destination one Node per Node reached from that Directory, each of the same Node Kind, each File carrying a byte sequence equal to its source File's, and at a Contained Path Value bearing the same relative address within the destination as within the source.

**Validates: Requirements 5.7**

Property 40: A recursive copy into its own subtree is refused

For every pair of a source Directory and a destination Contained Path Value the source contains, a recursive copy is refused with a diagnostic naming both Contained Path Values, and no Node is recorded.

**Validates: Requirements 5.8**

Property 41: A partial recursive copy reports what it recorded and where it stopped

For every recursive copy that fails after recording part of the destination, the reported Failure Outcome carries the Node Paths that recursive copy recorded and the Node Path at which it failed, and each reported recorded Node Path addresses a Node that exists.

**Validates: Requirements 5.9**

Property 42: Directory creation reports whether it created

For every Contained Path Value, a Directory creation reports a created count of one where no Node existed there and zero where a Directory already existed; and in both cases an existence check on that Contained Path Value afterwards reports a Directory.

**Validates: Requirements 6.1, 6.2**

Property 43: Directory creation over a File is refused by kind

For every Contained Path Value a File exists at, a Directory creation is refused with a diagnostic naming that Contained Path Value's Node Kind, and the File's bytes are unchanged.

**Validates: Requirements 6.3**

Property 44: A Directory removal reports its count, including zero

For every Directory and every recursive-removal request, a removal that succeeds reports a count equal to the number of Nodes it removed — one for an empty Directory removed, the Node count of the subtree for a recursive removal — and a removal addressing a Contained Path Value no Node exists at reports zero rather than a failure.

**Validates: Requirements 6.4, 6.6**

Property 45: A non-empty Directory removal requires the recursive request

For every Directory containing at least one Node, a removal requesting no recursive removal is refused with a diagnostic naming the supplied Node Path and the count of Nodes that Directory contains, and every Node that Directory contained still exists afterwards.

**Validates: Requirements 6.5**

Property 46: A partial recursive removal reports its count and where it stopped

For every recursive Directory removal that fails after removing at least one Node, the reported Failure Outcome carries the count of Nodes removed and the Node Path at which the removal failed; the reported count equals the difference between the subtree's Node count before the removal and after it; and no Node outside the addressed subtree is removed.

**Validates: Requirements 6.7**

Property 47: The Root Boundary is not removable

For every Disk and every Node Path resolving to that Disk's Root Boundary, a Directory removal is refused with a diagnostic naming the supplied Node Path, and every Node that Disk holds still exists afterwards.

**Validates: Requirements 6.8**

Property 48: Parent creation reports the Directories it created

For every Contained Path Value whose containing Directory chain has N absent Directories, a Directory creation requesting parent creation reports a created count of N, and an existence check on each of those N Contained Path Values afterwards reports a Directory.

**Validates: Requirements 6.9**

Property 49: A Directory is a Node in the Memory Driver

For every Contained Path Value, creating a Directory containing no Node on the Memory Driver is followed by an existence check on that Contained Path Value reporting a Directory, and by a listing of its containing Directory reporting a Directory Entry for it of Node Kind Directory.

**Validates: Requirements 6.10**

Property 50: A listing enumerates the direct children of any Directory, including the Root Boundary

For every Directory of a Disk — including that Disk's Root Boundary — the union of the Directory Entries across every Listing Page of a non-recursive listing of it contains exactly one Directory Entry per Node that Directory directly contains, and none for a Node it contains only indirectly.

**Validates: Requirements 7.1, 7.7**

Property 51: A Directory Entry's Node Path reads back

For every Directory Entry any listing reports, supplying that Directory Entry's Node Path to an operation of the Filesystem Surface on the same Disk addresses that Directory Entry's Node — so a read of a File Entry's Node Path reports that File's bytes and a listing of a Directory Entry's Node Path reports that Directory's contents.

**Validates: Requirements 7.2**

Property 52: A Directory Entry carries its Node Kind

For every Directory Entry any listing reports, that Directory Entry's Node Kind equals the Node Kind an existence check on that Directory Entry's Node Path reports.

**Validates: Requirements 7.3**

Property 53: A recursive listing enumerates the subtree

For every Directory, the union of the Directory Entries across every Listing Page of a recursive listing of it contains exactly one Directory Entry per Node reached from that Directory, excluding only Nodes below a Directory already reported under Property 55.

**Validates: Requirements 7.4**

Property 54: Paging partitions the entries exactly once

For every Directory, every Listing Page Size N and every listing of it: each Listing Page carries at most N Directory Entries; a Listing Page carries a Continuation Reference exactly when further entries remain; and the concatenation of the Listing Pages obtained by following each Continuation Reference in turn contains each Directory Entry exactly once, in the listing's order, for a Directory whose contained Nodes do not change during the listing.

**Validates: Requirements 7.5, 7.6**

Property 55: A recursive listing terminates

For every Directory tree containing any arrangement of links between its Directories, including a link to an ancestor and a link to an already-reported sibling, a recursive listing reports finitely many Directory Entries and reports no Directory Entry for a Node contained by a Directory it has already reported a Directory Entry for.

**Validates: Requirements 7.8**

Property 56: Listing a File is refused by kind

For every Contained Path Value a File exists at, a listing is refused with a diagnostic naming that Contained Path Value's Node Kind, and no Directory Entry is reported.

**Validates: Requirements 7.9**

Property 57: Listing order is stable

For every Directory whose contained Nodes do not change between two listings, the sequence of Directory Entries the first listing reports equals the sequence the second reports, for every Listing Page Size and independently of how the pages are divided.

**Validates: Requirements 7.11**

Property 58: Node Metadata is read from the Node

For every Node, the Node Metadata the Filesystem Surface reports carries that Node's Node Kind, that Node's last-modification instant, and — where the Node is a File — that File's byte length equal to the length of the Byte Payload a buffered read of it returns; and this holds identically for the Local Driver and the Memory Driver.

**Validates: Requirements 8.1, 8.2, 8.3**

Property 59: A Content Fingerprint is stable over unchanged bytes and changes when bytes change

For every File, two Node Metadata requests with no write to that File between them report equal Content Fingerprints; and for every pair of writes to one Contained Path Value recording byte sequences that are not equal, the Content Fingerprints the two Write Outcomes report are not equal.

**Validates: Requirements 8.4, 8.5**

Property 60: A conditional write is decided by the Content Fingerprint

For every File and every supplied Content Fingerprint: where the Content Fingerprint the Filesystem Surface reports for the target immediately before publication is not equal to the supplied one, the write is refused with a diagnostic naming the supplied Node Path and the File's bytes are unchanged; and where the two are equal, the File's bytes equal the supplied Byte Payload after the write.

**Validates: Requirements 8.6, 8.7**

Property 61: A Directory's Node Metadata carries no byte length

For every Directory, the Node Metadata the Filesystem Surface reports for it carries no byte length — not a zero, not the containing store's own notion of a Directory's size, which is defect 14's second half.

**Validates: Requirements 8.10**

Property 62: A Write Outcome's Content Fingerprint is the one a read reports

For every write, the Content Fingerprint that write's Write Outcome reports equals the Content Fingerprint a Node Metadata request for the same Contained Path Value reports immediately afterwards, with no write between.

**Validates: Requirements 8.9**

Property 63: A Temporary Access Reference is honoured before its expiry and refused after

For every Driver whose Capability Report records the Temporary Access Reference operation, every File and every expiry instant later than the instant the Clock reports, the returned Temporary Access Reference is honoured by that Driver at every instant the Clock reports before that expiry instant and refused at every instant at or after it; and a request for a Contained Path Value no Node exists at reports an Absence Outcome instead.

**Validates: Requirements 9.1, 9.8**

Property 64: An optional operation the Capability Report does not record is refused distinguishably

For every optional operation of the Filesystem Port Type and every Disk whose Capability Report does not record it, a request for that operation is refused with a Failure Identity not equal to the Absence Outcome's and a diagnostic naming the selected Key.

**Validates: Requirements 9.2, 9.9**

Property 65: The Capability Report matches what the Driver performs

For every Disk and every optional operation of the Filesystem Port Type, that Disk's Capability Report records that operation exactly when a request for it on that Disk is performed rather than refused under Property 64.

**Validates: Requirements 9.3**

Property 66: An expiry instant not in the future is refused

For every expiry instant not later than the instant the Clock reports, a Temporary Access Reference request supplied that instant is refused with a diagnostic naming that expiry instant, and no reference is returned.

**Validates: Requirements 9.4**

Property 67: A Temporary Access Reference discloses no host address

For every Temporary Access Reference the Filesystem Surface returns, the reference contains no substring equal to the Real Root, to any ancestor of it, or to any Host Path — so nothing a Consumer Author may hand onward carries the host's directory layout, which is defect 5 and defect 33 together.

**Validates: Requirements 9.5**

Property 68: Each Key applies its own Driver Configuration

For every pair of Keys of the Key Table recording one Driver and two Driver Configurations that are not equal, every operation issued through each Key behaves according to that Key's own Driver Configuration — its own Root Boundary, its own Maximum Buffered Read Size, its own Read Chunk Size, its own Listing Page Size and its own recorded encodings.

**Validates: Requirements 10.7**

Property 69: Two Root Boundaries are two Disks

For every pair of Keys recording one Driver and two Root Boundaries that are not equal, and for every Node Path, a write through one of the two is followed by an Absence Outcome for that Node Path through the other.

**Validates: Requirements 10.8**

Property 70: An inadmissible Driver Configuration fails Host construction

For every Key Entry for the Local Driver recording no Root Boundary, and for every Key Entry recording a Driver Configuration value the named Driver does not admit — a non-positive or non-integer size, a Root Boundary that is not a string, a Root Boundary naming no existing Directory, an encoding name outside the runtime's recorded set — Host construction is refused with a diagnostic naming that Key and, where a value was supplied, that value; and no Disk is produced.

**Validates: Requirements 10.9, 10.10**

Property 71: The root entry point binds nothing

For every symbol the Filesystem Package's `"."` entry point exports, that symbol is a type, a Token, an error class or a plain value, and none is a Provider Definition, a Keyed Provider Definition or a module declaration; where one is, the Workspace Quality Gate reports a failure naming that entry point.

**Validates: Requirements 10.12**

Property 72: A contributed Key Entry answers for its Key

For every module contributing a Key Entry for the Filesystem Package's Keyed Token, a Keyed Resolution Request naming that Key resolves to an instance produced by that Key Entry's Driver rather than by any Key Entry the Filesystem Package's own Key Table records.

**Validates: Requirements 10.13**

Property 73: No published class stands in a Driver's inheritance position

For every class the Filesystem Package publishes, no Driver the Filesystem Package ships extends it, and no Driver is required to; where a published class is named as a base for a shipped Driver, the Workspace Quality Gate reports a failure naming that class.

**Validates: Requirements 10.14**

Property 74: The excluded framework scope is absent from imports and from the manifest

For every module within the Filesystem Package and every dependency set of its manifest, no import specifier and no dependency name falls under the `@nestjs` scope; where one does, the Workspace Quality Gate reports a failure naming that module or that dependency.

**Validates: Requirements 10.15, 11.4**

Property 75: A credential is injected and never recorded

For every Driver requiring a credential, the credential value the Filesystem Package uses is obtained from the Secret Source at resolution; and for every module, test, fixture and example within the Filesystem Package, no file records a credential value — where one does, the Workspace Quality Gate reports a failure naming that file.

**Validates: Requirements 10.16, 10.17**

Property 76: The published surface names no storage backend

For every published symbol name, type name, diagnostic string and documentation example of the Filesystem Port Type, no name drawn from the backend vocabulary — the product, service and protocol names of remote object stores, and the names of specific local filesystem implementations — appears; where one does, a finding is reported naming the documentation or the symbol.

**Validates: Requirements 10.18**

Property 77: No module records a product, brand or project literal

For every module within the Filesystem Package, the module records no product name, brand name or project identifier; where one does, the Workspace Quality Gate reports a failure naming that module.

**Validates: Requirements 11.3**

Property 78: The current instant comes from the Clock

For every operation whose behaviour depends on the current instant — the Temporary Access Reference expiry comparison, and the Memory Driver's recorded modification instant — the instant used is the one the injected Clock reports, and no module in the Filesystem Package reads the runtime's own clock directly. A Node's last-modification instant is not the current instant and is read from the Node.

**Validates: Requirements 12.6**

Property 79: Every criterion of Requirements 1 through 9 holds on both Drivers

For every criterion of Requirements 1 through 9 except criteria 6.10, 9.6 and 9.7 — each of which names one Driver — the assertion that criterion requires holds when the suite is run against the Local Driver and when it is run against the Memory Driver, from one suite parameterised by Driver rather than two suites written separately.

**Validates: Requirements 12.10**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                  |
| ----------- | --------- | -------------- | ----------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                  |
| 1           | 1.2       | Universal      | Property 2                                                  |
| 1           | 1.3       | Universal      | Property 3                                                  |
| 1           | 1.4       | Universal      | Property 4                                                  |
| 1           | 1.5       | Universal      | Property 5                                                  |
| 1           | 1.6       | Universal      | Property 6                                                  |
| 1           | 1.7       | Universal      | Property 7                                                  |
| 1           | 1.8       | Universal      | Property 7                                                  |
| 1           | 1.9       | Universal      | Property 8                                                  |
| 1           | 1.10      | Universal      | Property 9                                                  |
| 1           | 1.11      | Universal      | Property 10                                                 |
| 2           | 2.1       | Universal      | Property 11                                                 |
| 2           | 2.2       | Universal      | Property 12                                                 |
| 2           | 2.3       | Universal      | Property 13                                                 |
| 2           | 2.4       | Universal      | Property 13                                                 |
| 2           | 2.5       | Universal      | Property 14                                                 |
| 2           | 2.6       | Universal      | Property 11                                                 |
| 2           | 2.7       | Universal      | Property 15                                                 |
| 2           | 2.8       | Universal      | Property 16                                                 |
| 2           | 2.9       | Universal      | Property 17                                                 |
| 2           | 2.10      | Universal      | Property 14                                                 |
| 2           | 2.11      | Universal      | Property 17                                                 |
| 3           | 3.1       | Universal      | Property 18                                                 |
| 3           | 3.2       | Universal      | Property 18                                                 |
| 3           | 3.3       | Universal      | Property 19                                                 |
| 3           | 3.4       | Universal      | Property 20                                                 |
| 3           | 3.5       | Universal      | Property 20                                                 |
| 3           | 3.6       | Universal      | Property 21                                                 |
| 3           | 3.7       | Universal      | Property 22                                                 |
| 3           | 3.8       | Universal      | Property 22                                                 |
| 3           | 3.9       | Universal      | Property 22                                                 |
| 3           | 3.10      | Universal      | Property 23                                                 |
| 3           | 3.11      | Universal      | Property 24                                                 |
| 3           | 3.12      | Universal      | Property 25                                                 |
| 4           | 4.1       | Universal      | Property 26                                                 |
| 4           | 4.2       | Universal      | Property 27                                                 |
| 4           | 4.3       | Universal      | Property 28                                                 |
| 4           | 4.4       | Universal      | Property 29                                                 |
| 4           | 4.5       | Universal      | Property 29                                                 |
| 4           | 4.6       | Universal      | Property 30                                                 |
| 4           | 4.7       | Universal      | Property 30                                                 |
| 4           | 4.8       | Universal      | Property 31                                                 |
| 4           | 4.9       | Universal      | Property 32                                                 |
| 4           | 4.10      | Universal      | Property 32                                                 |
| 4           | 4.11      | Universal      | Property 33                                                 |
| 4           | 4.12      | Example        | Testing Strategy, case `empty-payload-is-zero-length`       |
| 5           | 5.1       | Universal      | Property 34                                                 |
| 5           | 5.2       | Universal      | Property 34                                                 |
| 5           | 5.3       | Universal      | Property 35                                                 |
| 5           | 5.4       | Universal      | Property 36                                                 |
| 5           | 5.5       | Universal      | Property 37                                                 |
| 5           | 5.6       | Universal      | Property 38                                                 |
| 5           | 5.7       | Universal      | Property 39                                                 |
| 5           | 5.8       | Universal      | Property 40                                                 |
| 5           | 5.9       | Universal      | Property 41                                                 |
| 6           | 6.1       | Universal      | Property 42                                                 |
| 6           | 6.2       | Universal      | Property 42                                                 |
| 6           | 6.3       | Universal      | Property 43                                                 |
| 6           | 6.4       | Universal      | Property 44                                                 |
| 6           | 6.5       | Universal      | Property 45                                                 |
| 6           | 6.6       | Universal      | Property 44                                                 |
| 6           | 6.7       | Universal      | Property 46                                                 |
| 6           | 6.8       | Universal      | Property 47                                                 |
| 6           | 6.9       | Universal      | Property 48                                                 |
| 6           | 6.10      | Universal      | Property 49                                                 |
| 7           | 7.1       | Universal      | Property 50                                                 |
| 7           | 7.2       | Universal      | Property 51                                                 |
| 7           | 7.3       | Universal      | Property 52                                                 |
| 7           | 7.4       | Universal      | Property 53                                                 |
| 7           | 7.5       | Universal      | Property 54                                                 |
| 7           | 7.6       | Universal      | Property 54                                                 |
| 7           | 7.7       | Universal      | Property 50                                                 |
| 7           | 7.8       | Universal      | Property 55                                                 |
| 7           | 7.9       | Universal      | Property 56                                                 |
| 7           | 7.10      | Example        | Testing Strategy, case `empty-directory-listing`            |
| 7           | 7.11      | Universal      | Property 57                                                 |
| 8           | 8.1       | Universal      | Property 58                                                 |
| 8           | 8.2       | Universal      | Property 58                                                 |
| 8           | 8.3       | Universal      | Property 58                                                 |
| 8           | 8.4       | Universal      | Property 59                                                 |
| 8           | 8.5       | Universal      | Property 59                                                 |
| 8           | 8.6       | Universal      | Property 60                                                 |
| 8           | 8.7       | Universal      | Property 60                                                 |
| 8           | 8.8       | Universal      | Property 18                                                 |
| 8           | 8.9       | Universal      | Property 62                                                 |
| 8           | 8.10      | Universal      | Property 61                                                 |
| 9           | 9.1       | Universal      | Property 63                                                 |
| 9           | 9.2       | Universal      | Property 64                                                 |
| 9           | 9.3       | Universal      | Property 65                                                 |
| 9           | 9.4       | Universal      | Property 66                                                 |
| 9           | 9.5       | Universal      | Property 67                                                 |
| 9           | 9.6       | Example        | Testing Strategy, case `local-records-no-temporary-access`  |
| 9           | 9.7       | Example        | Testing Strategy, case `memory-records-no-temporary-access` |
| 9           | 9.8       | Universal      | Property 63                                                 |
| 9           | 9.9       | Universal      | Property 64                                                 |
| 10          | 10.1      | Example        | Testing Strategy, case `one-keyed-definition`               |
| 10          | 10.2      | Example        | Testing Strategy, case `port-declared-in-member`            |
| 10          | 10.3      | Example        | Testing Strategy, case `port-named-filesystem`              |
| 10          | 10.4      | Example        | Testing Strategy, case `drivers-directory`                  |
| 10          | 10.5      | Example        | Testing Strategy, case `key-table-holds-both-drivers`       |
| 10          | 10.6      | Example        | Testing Strategy, case `local-is-default-key`               |
| 10          | 10.7      | Universal      | Property 68                                                 |
| 10          | 10.8      | Universal      | Property 69                                                 |
| 10          | 10.9      | Universal      | Property 70                                                 |
| 10          | 10.10     | Universal      | Property 70                                                 |
| 10          | 10.11     | Example        | Testing Strategy, case `root-publishes-surface`             |
| 10          | 10.12     | Universal      | Property 71                                                 |
| 10          | 10.13     | Universal      | Property 72                                                 |
| 10          | 10.14     | Universal      | Property 73                                                 |
| 10          | 10.15     | Universal      | Property 74                                                 |
| 10          | 10.16     | Universal      | Property 75                                                 |
| 10          | 10.17     | Universal      | Property 75                                                 |
| 10          | 10.18     | Universal      | Property 76                                                 |
| 11          | 11.1      | Example        | Testing Strategy, case `member-conformance`                 |
| 11          | 11.2      | Example        | Testing Strategy, case `agents-records-storage-boundary`    |
| 11          | 11.3      | Universal      | Property 77                                                 |
| 11          | 11.4      | Universal      | Property 74                                                 |
| 11          | 11.5      | Example        | Testing Strategy, case `agents-records-key-contribution`    |
| 11          | 11.6      | Example        | Testing Strategy, case `agents-records-vocabulary`          |
| 12          | 12.1      | Example        | Testing Strategy, case `verify-green`                       |
| 12          | 12.2      | Example        | Testing Strategy, case `no-external-dependency`             |
| 12          | 12.3      | Example        | Testing Strategy, case `no-process-but-the-runner`          |
| 12          | 12.4      | Universal      | Property 2 (with Properties 3, 5 and 7)                     |
| 12          | 12.5      | Example        | Testing Strategy, case `suite-leaves-no-node`               |
| 12          | 12.6      | Universal      | Property 78                                                 |
| 12          | 12.7      | Example        | Testing Strategy, case `mid-write-observation`              |
| 12          | 12.8      | Example        | Testing Strategy, case `failure-arm-carries-no-payload`     |
| 12          | 12.9      | Example        | Testing Strategy, case `temporary-access-requires-expiry`   |
| 12          | 12.10     | Universal      | Property 79                                                 |
| 12          | 12.11     | Example        | Testing Strategy, case `defaults-recorded`                  |

130 rows: 107 universal criteria bound to 79 Properties, 23 example criteria bound to named cases.

## Error Handling

### Error hierarchy

```mermaid
graph TD
    FE["FilesystemError (abstract)<br/>code · path"]
    FE --> NA["NodeAbsentError<br/>NODE_ABSENT"]
    FE --> AD["AccessDeniedError<br/>ACCESS_DENIED"]
    FE --> UF["UnrecognisedFailureError<br/>UNRECOGNISED_FAILURE<br/>+ Sanitised Cause"]
    FE --> PE["PathEscapesRootError<br/>PATH_ESCAPES_ROOT<br/>+ reason"]
    FE --> AP["AbsolutePathError<br/>ABSOLUTE_PATH"]
    FE --> IP["InvalidNodePathError<br/>INVALID_NODE_PATH<br/>+ position"]
    FE --> KM["NodeKindMismatchError<br/>NODE_KIND_MISMATCH"]
    FE --> RC["ReadExceedsCeilingError<br/>READ_EXCEEDS_CEILING"]
    FE --> BR["InvalidByteRangeError<br/>INVALID_BYTE_RANGE"]
    FE --> UE["UnsupportedEncodingError<br/>UNSUPPORTED_ENCODING"]
    FE --> TE["TargetExistsError<br/>TARGET_EXISTS"]
    FE --> PA["ParentDirectoryAbsentError<br/>PARENT_DIRECTORY_ABSENT"]
    FE --> FM["FingerprintMismatchError<br/>FINGERPRINT_MISMATCH"]
    FE --> SN["SameNodeError<br/>SAME_NODE"]
    FE --> DS["DestinationInsideSourceError<br/>DESTINATION_INSIDE_SOURCE"]
    FE --> DN["DirectoryNotEmptyError<br/>DIRECTORY_NOT_EMPTY"]
    FE --> RN["RootBoundaryNotRemovableError<br/>ROOT_NOT_REMOVABLE"]
    FE --> PR["PartialRemovalError<br/>PARTIAL_REMOVAL<br/>+ removedCount · failedAt"]
    FE --> PC["PartialCopyError<br/>PARTIAL_COPY<br/>+ recorded · failedAt"]
    FE --> CA["CapabilityAbsentError<br/>CAPABILITY_ABSENT<br/>+ key · operation"]
    FE --> EX["ExpiryNotInFutureError<br/>EXPIRY_NOT_IN_FUTURE"]
    FE --> SE["StorageExhaustedError<br/>STORAGE_EXHAUSTED"]
    FE --> DC["InvalidDriverConfigError<br/>INVALID_DRIVER_CONFIG"]
```

Every code is prefixed `STACKRA_FILESYSTEM_`. Twenty-three identities; the three the risk class turns on are the first three, and Property 19 is what keeps them distinct as the set grows.

### The errno mapping, which is where the reference's defect 20 lived

| Runtime code                | Failure Identity       | Note                                                                                      |
| --------------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| `ENOENT`                    | `NODE_ABSENT`          | Criterion 3.1                                                                             |
| `EACCES`, `EPERM`           | `ACCESS_DENIED`        | Criterion 3.2 — never reported as absence, which is defect 17                             |
| `EISDIR`, `ENOTDIR`         | `NODE_KIND_MISMATCH`   | Criteria 3.6, 6.3, 7.9                                                                    |
| `EEXIST`                    | `TARGET_EXISTS`        | From the `link` publication in refuse mode — criterion 4.6                                |
| `ENOTEMPTY`                 | `DIRECTORY_NOT_EMPTY`  | Criterion 6.5                                                                             |
| `ELOOP`, `ENAMETOOLONG`     | `INVALID_NODE_PATH`    | A path the platform will not resolve; the position field is absent                        |
| `ENOSPC`, `EDQUOT`, `EFBIG` | `STORAGE_EXHAUSTED`    | The commonest cause of a failed publication; Property 28 is what makes it non-destructive |
| `EXDEV`                     | — never surfaced       | Handled inside `move`; surfacing it would be defect 10                                    |
| anything else               | `UNRECOGNISED_FAILURE` | Criterion 3.11, with the Sanitised Cause                                                  |

`catch (error: unknown)` with a narrowing guard, never `catch (error: Error | any)` — defect 21, where the union with `any` erased the annotation the signature appeared to provide.

### Decisions

| Failure                                       | Detected                                       | Response                                                                                      | Caller sees                                             | Retries                                    |
| --------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------ |
| Escaping Node Path                            | Lexical Stage, before any syscall              | Throw; nothing opened, nothing created                                                        | `PathEscapesRootError` naming the Node Path + operation | No — the request is a defect               |
| Absolute Node Path                            | Lexical Stage                                  | Throw; never reinterpreted as root-relative                                                   | `AbsolutePathError`                                     | No                                         |
| Blank or inadmissible-byte Node Path          | Lexical Stage                                  | Throw, naming the byte position                                                               | `InvalidNodePathError` with `position`                  | No                                         |
| Link target outside the Root Boundary         | Link Stage, before the operation's syscall     | Throw; and the final component is opened `O_NOFOLLOW` so a late link is refused by the kernel | `PathEscapesRootError` with `reason: "link-target"`     | No                                         |
| No Node at the Contained Path                 | the operation                                  | Return the failure arm on a read; report a zero count on a removal                            | `NodeAbsentError` as a value, or `removedCount: 0`      | Caller's choice                            |
| Process not permitted the operation           | the operation                                  | Return the failure arm on a read; throw elsewhere                                             | `AccessDeniedError`                                     | No — a retry refuses identically           |
| Buffered read beyond the ceiling              | `withLimits`, from the Node's byte length      | Throw before any byte is read                                                                 | `ReadExceedsCeilingError` naming both numbers           | No — use `openRead`                        |
| Byte Range outside the admitted domain        | `withLimits`, before the read                  | Throw naming the rejected value                                                               | `InvalidByteRangeError`                                 | No                                         |
| Unrecorded encoding                           | `withLimits`, before the read                  | Throw naming the encoding and the recorded set                                                | `UnsupportedEncodingError`                              | No                                         |
| Occupied target, disposition refuses          | `link` publication, atomically                 | Unlink the Temporary Node; the target is untouched                                            | `TargetExistsError` naming the Node Path                | No                                         |
| Content Fingerprint mismatch                  | immediately before publication                 | Unlink the Temporary Node; the target is untouched                                            | `FingerprintMismatchError`                              | Yes, after re-reading — the write is stale |
| Absent parent, no parent creation requested   | before the Temporary Node is created           | Throw naming the absent Directory                                                             | `ParentDirectoryAbsentError`                            | No                                         |
| Volume full during a write                    | the write or the durability step               | Unlink the Temporary Node; the previous bytes stay readable (Property 28)                     | `StorageExhaustedError`                                 | Yes, after space is reclaimed              |
| Source and destination one Contained Path     | `withContainment`, before either is touched    | Throw naming both supplied Node Paths                                                         | `SameNodeError`                                         | No                                         |
| Recursive copy into its own subtree           | `withContainment`, before any Node is recorded | Throw naming both Contained Path Values                                                       | `DestinationInsideSourceError`                          | No                                         |
| Recursive copy fails part-way                 | the copy walk                                  | Stop; report what was recorded and where it stopped — never `force`                           | `PartialCopyError` with `recorded` + `failedAt`         | Yes — the operation is resumable           |
| Non-empty Directory, no recursive request     | before any removal                             | Throw naming the Node Path and the contained count                                            | `DirectoryNotEmptyError`                                | No                                         |
| Recursive removal fails part-way              | the removal walk                               | Stop; report the count removed and where it stopped (Assumption 9)                            | `PartialRemovalError` with `removedCount` + `failedAt`  | Yes — removal is idempotent                |
| Removal addressing the Root Boundary          | `withContainment`                              | Throw; nothing removed                                                                        | `RootBoundaryNotRemovableError`                         | No                                         |
| Optional operation the Driver does not record | `withContainment`, from the Capability Report  | Throw naming the selected Key                                                                 | `CapabilityAbsentError`                                 | No                                         |
| Expiry instant not in the future              | `withContainment`, against the Clock           | Throw naming the supplied instant                                                             | `ExpiryNotInFutureError`                                | No                                         |
| Driver Configuration inadmissible             | Driver construction, at Host construction      | Throw; no Disk is produced                                                                    | `InvalidDriverConfigError` naming the Key and the value | No — Host construction fails               |
| Any other runtime failure                     | `map-errno.ts`                                 | Wrap under the reserved identity with the Sanitised Cause                                     | `UnrecognisedFailureError`                              | Caller's choice                            |

### Partial-failure ordering

Four orderings matter. Each is chosen so that **any prefix of it leaves a state a caller can reconcile**, and the asymmetry between the first and the third is `requirements.md` Assumption 9 made operational.

**A single-File write is atomic, and the ordering is what makes it so.** Validate options → verify the supplied Content Fingerprint → create the Temporary Node with `O_EXCL` in the target's own Directory → write every byte → `fsync` the Temporary Node → publish (`rename` to replace, `link`+`unlink` to refuse) → `fsync` the containing Directory → report. Every prefix before publication leaves the target's previous byte sequence readable by every reader, in this process and in any other, because publication is one atomic system call and nothing before it names the target. The Temporary Node is unlinked on every failure path; only a killed process leaves one, and its name — `.<basename>.<random>.partial` — is what makes an orphan recognisable.

**A recursive Directory removal is not atomic, and is required to say so.** Depth-first, children before parents, counting as it goes; on failure it stops and raises `PartialRemovalError` carrying the count removed and the Node Path it failed at. No backend offers an atomic recursive delete, so requiring one would be a criterion no Driver can satisfy — and `requirements.md` Assumption 9 records what that produces: a suite that quietly asserts something weaker under the same name. Any prefix leaves a smaller tree, which re-running the removal reconciles, because removal is idempotent. This is the exact inverse of the reference's `rm(path, { recursive: true, force: true })`, where `force` made a missing Directory a success and nothing reported how much of the tree had gone.

**A recursive copy is not atomic either, and reports the same way.** Both Contained Path Values and the containment relation between them are checked before any Node is recorded, so the refusals of criteria 5.6 and 5.8 cost nothing; then the walk records Nodes depth-first, parents before children, accumulating recorded Node Paths. On failure it raises `PartialCopyError` with the recorded set and the failure point, so the caller may remove the partial destination or resume from it. Parents before children means every recorded Node Path in the report addresses a Node whose ancestors exist, which is what makes the report resumable rather than merely informative.

**A move publishes before it unlinks.** `rename` where the volume permits; otherwise stream to a Temporary Node beside the destination, publish it, and only then unlink the source. Every prefix leaves the source readable (criterion 5.5, Property 37); the worst outcome is both addresses holding the bytes, which is reconcilable, whereas the reverse ordering's worst outcome is neither holding them, which is not.

**There is no distributed transaction anywhere in this member,** and nothing needs one: every operation addresses one Disk, and the two multi-Node operations report their partial state rather than pretending to atomicity they cannot have.

## Testing Strategy

Every test runs under `vitest`, in the member, with no process but the runner (criterion 12.3). The Local Driver's tests write inside a Directory created by the suite and removed in a teardown that runs on the failure path too (criterion 12.5). Time is the injected `Clock`; no test suspends on wall-clock time.

**One suite, two Drivers.** Property 79 is structural: the conformance suite takes a Driver factory and runs every assertion of Requirements 1 through 9 against each, so a behaviour that holds for one Driver and not the other is a failure rather than an omission. This is the direct answer to defects 3, 14 and 25, where the reference's two Drivers disagreed about the path model, the byte length and the existence of a Directory, and a suite written against one passed while the other was wrong.

### Property-based tests

| Property           | Generator / domain                                                                                                                                                                                                                                                                    | Assertion                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1                  | source-level: every call site of every Driver Operation                                                                                                                                                                                                                               | each path argument's type is `ContainedPath`; a `string` argument fails `typecheck` (a `.test-d.ts` assertion)                                                                                        |
| 2, 3, 5, 7         | **the Escaping Path Corpus** × 16 operations × 2 Drivers: `..`, `../..`, `a/../..`, deep `..` runs, leading `/`, `C:\`, `\\host\share`, `\` separators, mixed separators, trailing `..`, `.`-only, blank, whitespace-only, embedded NUL, and each of the above reached through a link | every case refused; the identity is the containment identity, never the Absence one; the diagnostic names the supplied Node Path and the operation; the Disk is byte-identical afterwards             |
| 4, 8               | random segment sequences whose running stack never underflows × equivalent spellings of each                                                                                                                                                                                          | the operation is performed; equivalent spellings address one Node                                                                                                                                     |
| 6                  | random pairs of Node Paths, each drawn from the corpus and from the legal set                                                                                                                                                                                                         | both resolved before any effect; one bad path refuses the whole operation                                                                                                                             |
| 9                  | the corpus, with a full Disk snapshot before and after each refusal                                                                                                                                                                                                                   | the snapshots are equal                                                                                                                                                                               |
| 10                 | random Root Boundaries, including ones whose string appears inside a Node Path × every error the member raises                                                                                                                                                                        | no message, field, cause or Continuation Reference contains the Root Boundary or the Real Root                                                                                                        |
| 11, 13, 14, 17     | random byte sequences (including invalid UTF-8, NUL-bearing and empty) × random chunk sizes × random Byte Ranges including out-of-domain values                                                                                                                                       | round-trip equality; chunk bound respected; range equality with end clamping; out-of-domain refusals name the value                                                                                   |
| 12                 | Files straddling the Maximum Buffered Read Size × instrumented allocation                                                                                                                                                                                                             | refusal names both numbers; allocation stays within one chunk                                                                                                                                         |
| 15, 16             | random texts × the recorded encoding set, plus random unrecorded encoding names                                                                                                                                                                                                       | decoding agrees with decoding the Byte Payload; an unrecorded name refuses and enumerates the set                                                                                                     |
| 18, 20, 22, 23     | random Disk states × permission states injected through a failing Driver seam × every operation                                                                                                                                                                                       | absence and denial track the condition that holds; every outcome carries an identity and the supplied Node Path                                                                                       |
| 19                 | the published error set                                                                                                                                                                                                                                                               | pairwise distinct codes; 23 codes, 23 types                                                                                                                                                           |
| 21, 43, 56         | random Disks with a File and a Directory at the same relative position × the File-subject and Directory-subject operations                                                                                                                                                            | each refuses by kind and names the kind                                                                                                                                                               |
| 24, 25             | injected runtime codes, including unmapped ones × both Drivers                                                                                                                                                                                                                        | the mapping table holds; unmapped codes reach the reserved identity with a Sanitised Cause; the two Drivers agree                                                                                     |
| 26, 30, 31, 32, 33 | random write sequences × both Overwrite Dispositions × both parent-creation requests × occupied and empty targets, against write, copy and move                                                                                                                                       | outcomes state prior occupancy; the disposition decides; appends concatenate; the three operations admit one domain                                                                                   |
| 27                 | **an interleaving harness**: a reader loop in the same process, plus a second operating-system process reading the same Contained Path, during random writes                                                                                                                          | every observation is one of exactly two byte sequences — the instrument criterion 12.7 requires                                                                                                       |
| 28, 37             | failures injected at each of the five write stages and each of the two move stages                                                                                                                                                                                                    | the previous bytes, or the source bytes, are readable after every injected failure                                                                                                                    |
| 29                 | random chunk sequences to a Write Stream, read concurrently                                                                                                                                                                                                                           | the previous sequence until closure; the concatenation after                                                                                                                                          |
| 34, 35, 36         | random Files × same-volume and `EXDEV`-injected destinations                                                                                                                                                                                                                          | copy duplicates and preserves; move relocates; the cross-volume case is indistinguishable from the same-volume one                                                                                    |
| 38, 40, 47         | random pairs resolving to one Contained Path Value; destinations inside their source; the Root Boundary itself                                                                                                                                                                        | each refused, naming both paths where two exist; nothing changed                                                                                                                                      |
| 39, 41             | random Directory trees of depth 1–4 × failures injected at random points of the copy walk                                                                                                                                                                                             | the subtree is reproduced; a partial copy reports its recorded set and its failure point, and each recorded path exists                                                                               |
| 42, 44, 45, 46, 48 | random trees × recursive and non-recursive removals × failures injected at random points of the removal walk, with an independently modelled Node count                                                                                                                               | created and removed counts equal the model's; a non-empty refusal names the contained count; a partial removal's count equals the model's difference                                                  |
| 49                 | random Contained Path Values on the Memory Driver                                                                                                                                                                                                                                     | an empty Directory exists and is listed                                                                                                                                                               |
| 50, 51, 52, 53, 57 | random trees × recursive and non-recursive listings, including a listing of the Root Boundary                                                                                                                                                                                         | the entry set equals the model's; every entry's Node Path reads back; every kind agrees with a probe; two listings agree                                                                              |
| 54                 | random trees × Listing Page Sizes of 1, 2 and random N, following every Continuation Reference                                                                                                                                                                                        | each page is bounded; concatenation contains each entry exactly once; a continuation exists exactly when entries remain                                                                               |
| 55                 | trees containing a link to an ancestor, a link to a reported sibling, and a two-link cycle                                                                                                                                                                                            | the listing terminates and reports no entry below an already-reported Directory                                                                                                                       |
| 58, 59, 61, 62     | random Nodes × repeated metadata requests × writes that change and do not change length                                                                                                                                                                                               | metadata agrees with the Node; fingerprints are stable over unchanged bytes and differ over changed bytes; a Directory carries no length; the Write Outcome's fingerprint matches a subsequent read's |
| 60                 | random interleavings of a conditional write with a foreign write between the read and the publish                                                                                                                                                                                     | a stale fingerprint refuses and leaves the bytes; a current one publishes                                                                                                                             |
| 63, 65, 66         | the **Capability Fixture Driver** × random expiry instants either side of the Clock's instant × random advances of the Clock                                                                                                                                                          | honoured before expiry, refused at and after it; the Capability Report agrees with what is performed; a non-future expiry refuses naming the instant                                                  |
| 64                 | every optional operation × both shipped Drivers and the fixture                                                                                                                                                                                                                       | refusal names the Key and carries an identity distinct from the Absence one                                                                                                                           |
| 67                 | random Root Boundaries × the fixture's references                                                                                                                                                                                                                                     | no reference contains the Real Root, an ancestor of it, or a Host Path                                                                                                                                |
| 68, 69, 72         | random pairs of Key Entries over one Driver with differing configurations and roots; a second module contributing a Key Entry                                                                                                                                                         | each Key applies its own configuration; a write through one Key is absent through the other; a contribution answers for its Key — **blocked with Requirement 10**                                     |
| 70                 | non-strings, empty strings, non-existent Directories, non-integer and non-positive sizes, unrecorded encoding names                                                                                                                                                                   | Host construction refuses naming the Key and the value; no Disk is produced                                                                                                                           |
| 71, 73, 77         | source-reading over the root barrel, the published class set and every module                                                                                                                                                                                                         | the root exports no binding; no published class is a Driver base; no module records a product, brand or project literal                                                                               |
| 74                 | source-reading over every import specifier and every manifest dependency set                                                                                                                                                                                                          | no `@nestjs` specifier and no `@nestjs` dependency                                                                                                                                                    |
| 75                 | source-reading over every file, plus the fixture Driver's credential seam                                                                                                                                                                                                             | no credential value in any file; the fixture's credential arrives by injection                                                                                                                        |
| 76                 | source-reading over every published symbol name, diagnostic string and TSDoc example against a backend vocabulary list                                                                                                                                                                | no match — the mechanical half of criterion 10.18; prose beyond the vocabulary stays a Reviewer obligation (Open Question 8)                                                                          |
| 78                 | source-reading for direct runtime clock reads, plus behavioural tests driven by an injected test clock                                                                                                                                                                                | no direct read; every instant-dependent behaviour moves with the injected Clock                                                                                                                       |
| 79                 | the whole conformance suite, parameterised by Driver factory                                                                                                                                                                                                                          | every assertion of Requirements 1–9 passes for both Drivers, excepting criteria 6.10, 9.6 and 9.7                                                                                                     |

Three generators carry more weight than the rest and are named so a reviewer checks them first. **The Escaping Path Corpus** is a shared module, not a per-test literal list, so a form added to it is asserted against every operation and both Drivers at once — criterion 12.4's instrument. **The interleaving harness for Property 27** must include a reader in a second operating-system process, because `requirements.md` Assumption 15 widens criterion 4.2 beyond one event loop and a same-process reader cannot observe a truncating open. **The independently modelled Node count** for Properties 44 and 46 is a plain structure the test maintains; asserting a removal's count against the implementation's own counter would make the test agree with the code by construction — the same trap spec 014's design names for its recency list.

`@stackra/testing` publishes `createTestClock(start?: Date): TestClock` with `now`, `advance` and `set`, read this session at `packages/os/testing/src/core/create-test-clock.ts`. `TestClock` structurally satisfies the narrower `Clock` this member declares, so a test passes `createTestClock()` where production passes `systemClock`, with no adapter — exactly as spec 014's design records.

### Example-level test cases

| Case                                 | Derived from | Setup                                                                        | Expected                                                                                                                    |
| ------------------------------------ | ------------ | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `empty-payload-is-zero-length`       | 4.12         | write a `Uint8Array` of length 0                                             | a File exists; its byte length is 0; a read reports an empty Byte Payload                                                   |
| `empty-directory-listing`            | 7.10         | create a Directory, list it                                                  | one Listing Page, no Directory Entry, no Continuation Reference                                                             |
| `local-records-no-temporary-access`  | 9.6          | read the Local Driver's Capability Report                                    | it records no `temporaryAccess`                                                                                             |
| `memory-records-no-temporary-access` | 9.7          | read the Memory Driver's Capability Report                                   | it records no `temporaryAccess`                                                                                             |
| `one-keyed-definition`               | 10.1         | read the member's exported keyed definitions                                 | exactly one; its Keyed Token is `FILESYSTEM`, resolving to `Filesystem`                                                     |
| `port-declared-in-member`            | 10.2         | resolve `Filesystem`'s declaration site                                      | a file under `packages/os/filesystem/src`, not an import from another member                                                |
| `port-named-filesystem`              | 10.3         | read the Port Type's name                                                    | `Filesystem` — not `IFilesystemDriver`, not `FilesystemDriver`                                                              |
| `drivers-directory`                  | 10.4         | list the member's `src/`                                                     | a directory named `drivers` holds both Drivers                                                                              |
| `key-table-holds-both-drivers`       | 10.5         | read the Key Table                                                           | Keys `local` and `memory` are present                                                                                       |
| `local-is-default-key`               | 10.6         | read the Default Key                                                         | `"local"`                                                                                                                   |
| `root-publishes-surface`             | 10.11        | read `src/index.ts`'s export list against `surface.json`                     | the Port Type, the Keyed Token, the published types and every error class present                                           |
| `member-conformance`                 | 11.1         | the seven assertions of spec 014 Requirement 10, with this member as subject | task names, catalog references, `platform` archetype, `tier:lib`, `"."` entry point, no literal version, no product literal |
| `agents-records-storage-boundary`    | 11.2         | read `AGENTS.md`                                                             | it records the path-addressed / object-storage boundary                                                                     |
| `agents-records-key-contribution`    | 11.5         | read `AGENTS.md`                                                             | it records that a remote-backend Driver is a Key Contribution, not a port change                                            |
| `agents-records-vocabulary`          | 11.6         | read `AGENTS.md`                                                             | it records the word `drivers` and the Port Type name `Filesystem`                                                           |
| `verify-green`                       | 12.1         | run the repository's verify command                                          | the member's `format:check`, `lint`, `typecheck`, `test` and `build` pass                                                   |
| `no-external-dependency`             | 12.2         | read the manifest                                                            | `dependencies` holds no package outside `@stackra/*`                                                                        |
| `no-process-but-the-runner`          | 12.3         | run the member's test task                                                   | it completes with no server, container, database or second service                                                          |
| `suite-leaves-no-node`               | 12.5         | run the suite, then inspect the suite's own Directory                        | no Node the suite recorded remains, including on the failure path                                                           |
| `mid-write-observation`              | 12.7         | Property 27's interleaving harness, with a second-process reader             | every observation is the previous or the new byte sequence — never a third                                                  |
| `failure-arm-carries-no-payload`     | 12.8         | `.test-d.ts` reading `result.bytes` without narrowing on `reached`           | `@ts-expect-error` is satisfied                                                                                             |
| `temporary-access-requires-expiry`   | 12.9         | `.test-d.ts` calling `temporaryAccess(path, {})`                             | `@ts-expect-error` is satisfied — the expiry is a required property                                                         |
| `defaults-recorded`                  | 12.11        | construct each Driver with no sizes recorded                                 | the effective bounds are 8 MiB, 64 KiB and 1000                                                                             |

### Out of scope for automated testing

- **Criteria 10.7, 10.8 and 10.13** need `defineKeyed` and `contributeKeys`. Blocked with Requirement 10; Open Question 2.
- **Criterion 10.18's prose half.** Property 76's vocabulary scan covers symbol names, diagnostics and TSDoc examples; arbitrary prose in `README.md` remains the Reviewer obligation `requirements.md` Assumption 17 records. Open Question 8 names the check that would close it.
- **The intermediate-Directory swap race.** No test can distinguish a resolver that closes it from one that does not, because neither closes it; Open Question 5 records the bound instead of a test that would assert a false guarantee.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Blocking?                                 | Assumed for now                                                                                                                                                                                                                                                                            | Resolved by                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 1   | **Is `filesystem` a `packages/os/*` member?** ADR-0007's Wave 2 table names `storage` — "Object storage" — at line 76, and the word `filesystem` does not appear in it. `requirements.md` Assumption 2 takes the reading that `filesystem` is its own member and that ADR-0007 omits it. Nothing in the tree resolves the disagreement.                                                                                                                                                             | **Yes — for creating the directory only** | The member is `packages/os/filesystem`, scope `@stackra/filesystem`, tag `tier:lib`, archetype `platform`, and `storage` keeps object storage under the boundary `requirements.md` draws. Every other decision in this design is independent of the answer.                                | `architecture-guardian`, amending ADR-0007                                                    |
| 2   | **`defineKeyed`, `defineDriver` and `contributeKeys` do not exist**, so `filesystem-core.module.ts` and the two `define-*-filesystem.ts` files cannot be written. `packages/os/container/src/` has no `keyed/`.                                                                                                                                                                                                                                                                                     | **Yes — for Requirement 10 only**         | Requirements 1–9, 11 and 12 are built and green first against `createLocalFilesystem(config, clock)` and `createMemoryFilesystem(config, clock)`. Criteria 1.1, 2.2, 2.3 and 7.5 read their values from a constructor argument meanwhile, and move to a Key Entry unchanged.               | Spec 013's implementation                                                                     |
| 3   | **Are 8 MiB, 64 KiB and 1000 the right defaults?** The reference offers no precedent for any of the three, having no ceiling, no chunking and no paging.                                                                                                                                                                                                                                                                                                                                            | No                                        | 8 MiB · 64 KiB · 1000, argued in the Limit Decorator section. Criterion 12.11 requires a default to exist and names no number.                                                                                                                                                             | The repository owner                                                                          |
| 4   | **Is the Validator Tuple a strong enough Content Fingerprint for criterion 8.6?** It is not a content digest, so two byte sequences can share one fingerprint if a foreign writer reproduces an identical inode, byte length and nanosecond instant. A full content digest closes it and costs a read of the whole File per metadata request.                                                                                                                                                       | No                                        | The digested Validator Tuple. Every write through this member changes the inode by construction, so the residual is confined to a foreign in-place writer. The conditional write's fingerprint is verified immediately before publication, not atomically with it.                         | The repository owner with `test-engineer`                                                     |
| 5   | **An intermediate Directory replaced by a link between the resolver's check and the operation's syscall is not refused.** No userland resolver closes this without an `openat`-relative primitive the runtime does not publish; the final component is covered by `O_NOFOLLOW`.                                                                                                                                                                                                                     | No                                        | The Root Boundary and its ancestors are writable only by the process's own user. **Revival trigger:** a runtime publishing `openat`, `resolveBeneath` or an equivalent, at which point the Link Stage is rewritten in one file.                                                            | `architecture-guardian` with the repository owner                                             |
| 6   | **Who owns `Clock` and the Token Identity `"Clock"`?** Spec 014 declares it locally and records the question as its Open Question 1. This member is the second claimant, and Token Identity is the description string, so two members each writing `defineToken<Clock>("Clock")` resolve to one binding by accident.                                                                                                                                                                                | No                                        | This member declares `Clock` and `CLOCK` locally with identity `"Clock"`, exactly as spec 014's design does. If `@stackra/contracts` later owns it, both members re-export and no call site changes. The second claimant strengthens the question.                                         | `architecture-guardian`, against ADR-0035                                                     |
| 7   | **Should a listing report a Temporary Node?** A `.<basename>.<random>.partial` File in a Directory is a File, and criterion 7.1 requires one Directory Entry per Node the Directory directly contains. Hiding it would make the listing disagree with the Node set; reporting it exposes an implementation artefact to every caller.                                                                                                                                                                | No                                        | It is reported. Criterion 7.1 admits no exception, and a filtered listing is a listing whose count does not match the Directory's. A caller that must ignore it has the name convention.                                                                                                   | The repository owner                                                                          |
| 8   | **Six real gates are switched off for this member.** `validate-repository.mjs:522-527` scopes `STRUCT_*` to four members; criteria 10.12, 10.14, 11.3 and 11.4 each name a gate that exists and does not run here. Separately, criterion 10.18's prose half has no check at all.                                                                                                                                                                                                                    | No                                        | The member is added to `STRUCT_SCOPE` and ships a `surface.json`; until then the member-local source-reading tests of Properties 71, 73, 74, 76 and 77 stand in. The prose half of 10.18 stays a Reviewer obligation, with `driver-vocabulary.mjs` the natural home for a `backend` scope. | `release-operations` with `package-steward`                                                   |
| 9   | **Is a non-snapshot Listing Page acceptable for criterion 7.6?** A Node created or removed between two pages may be missed or reported twice across the boundary. A snapshot would need a held handle or a copied index, both of which are unbounded state per abandoned listing.                                                                                                                                                                                                                   | No                                        | No snapshot. Criterion 7.6 requires the entries _following_ the last one reported, which byte-wise ordered resumption satisfies exactly; Property 54 quantifies over a Directory whose contents do not change during the listing.                                                          | The repository owner                                                                          |
| 10  | **`requirements.md`'s defect table heading says "Twenty-six defects" and its rows are numbered 1 through 37, contiguously.** Counted this session: 5 + 6 + 3 + 7 + 8 + 8 = 37 rows. The figure in the heading, and the figure of 29 in this task's own framing, are both wrong; the design was written against all 37 rows.                                                                                                                                                                         | No                                        | 37 defects. Every criterion citation in the tables was taken as authoritative and each one is closed by the component named against it in this document.                                                                                                                                   | `spec-author`, on the next revision of `requirements.md` — this skill does not edit that file |
| 11  | **Two criteria are narrower or wider than their words.** Criterion 10.14 reads literally as "every published class no shipped Driver extends is a failure", which would make every error class a failure; Property 73 takes it as the base-class prohibition ADR-0038 is about. Criterion 9.5 forbids a host address "outside the Root Boundary", which implies one inside it is admissible; Property 67 forbids every host address, since criterion 1.11 already forbids the Root Boundary itself. | No                                        | The readings Properties 73 and 67 state. Both are recorded here rather than fixed, because `requirements.md` is not this skill's to edit.                                                                                                                                                  | `spec-author`, on the next revision of `requirements.md`                                      |

## Self-check

- [x] `requirements.md` read in full; all 12 requirements and 130 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (130 rows, counted per requirement as 11 · 11 · 12 · 12 · 9 · 10 · 11 · 10 · 9 · 18 · 6 · 11)
- [x] every universal criterion bound to a Property; every example criterion bound to a named test case
- [x] every Property universally quantified over a concretely named domain and falsifiable
- [x] every Property carries `**Validates: Requirements …**` with numeric references only
- [x] Property numbering contiguous from 1 to 79
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid — one `graph TD`, one `sequenceDiagram`, one `stateDiagram-v2`, one `erDiagram`, one error-hierarchy `graph TD`
- [x] the Port Type and every published interface are real TypeScript with TSDoc; pseudocode reserved for the resolver, the write pipeline and the cross-volume move
- [x] no component, declaration, diagram or example names a storage backend
- [x] no secret value appears in any declaration, example, diagram, fixture or default
- [x] research findings inline; no separate research, notes or findings file created
- [x] `requirements.md` not modified — two defects in it are reported as Open Questions 10 and 11
