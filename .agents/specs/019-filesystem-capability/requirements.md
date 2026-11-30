# Requirements Document

## Intake

**Problem:** Nothing in this repository can read or write a file under a bounded root, and nothing can move that work to a different backend without rewriting the call site. The previous-generation answer exists on disk and cannot be ported: it resolves a caller's path with `join(root, path)` and no containment check, so a caller-supplied `../..` reaches — and with its recursive delete, removes — anything the process can reach; its only read buffers a whole file as UTF-8 text, so a large upload is the process's heap and a JPEG does not survive a round trip; its single write truncates the destination before writing, so a crash leaves a half-file; a missing file, a permission refusal and a broken driver are one `FilesystemError` whose message is the only thing that tells them apart; and it is built on the `Manager` base class ADR-0038 removed.

**Risk class:** critical. Three of the four qualifying conditions apply at once. **Data loss:** a non-atomic write and a recursive directory delete are the two operations whose failure mode is destruction rather than an error, and the reference has both. **Permissions:** the Root Boundary is the only thing standing between a caller-supplied string and the host's filesystem, which makes path containment an authorisation decision written as string handling — the class the intake table reserves for exactly this. **An externally visible contract:** a Temporary Access Reference handed to a browser, and a path leaked in a diagnostic, both cross the process boundary. The reference's `temporaryUrl` returns a permanent unsigned absolute host path from both shipped drivers, which is each of those three failures in one method.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run. No criterion below may be implemented from this document without the design gate: Requirement 1's containment and Requirement 4's write atomicity are precisely the requirements an implementation satisfies in letter and violates in fact — a containment check that normalises before resolving symbolic links passes a test suite written against `../` and fails against a link — and the design document's Correctness Properties are where that gap is closed.

## Discovery

Every claim under **Current behaviour** carries a Sources row, as the critical class requires.

### Current behaviour

**Nothing in this repository reads or writes a file through a shared capability.** `packages/os/` contains `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `pipeline`, `registry`, `schema` and `testing`. There is no `filesystem` member and no `storage` member, and no member consumes either.

**ADR-0007's authoritative member list names no `filesystem` member.** Its Wave 2 table names `storage` — "Object storage" — and the word "filesystem" does not appear in that table. `apps/academorix/docs/src/plans/os-package-roadmap.mdx:208` records the same absence from the other direction: `filesystem` is listed among the members that "**do** extend the base" while being "— (not listed)" in ADR-0007. Two governing documents therefore disagree about whether this capability is its own member, part of `storage`, or unlisted, and nothing in the tree resolves it because neither member exists. This is a finding rather than a formatting difference: it decides where the code lands and it decides which member owns object storage. Assumption 2 records how this spec proceeds, and the **Out of scope** section below draws the `filesystem`/`storage` line explicitly so the two members do not both claim it.

**The container publishes no keyed binding.** `packages/os/container/src/index.ts` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, the definition types and the decorators. `packages/os/container/src/` contains `decorators`, `deferred`, `definition`, `engine`, `errors`, `identity`, `interception` and `structure`; there is no `keyed/` directory, and neither `defineKeyed` nor `contributeKeys` exists. Spec 013 owns both and is unimplemented. Assumption 1 records exactly which requirements depend on them.

**The workspace declares no `@nestjs` catalog entry.** `pnpm-workspace.yaml` contains no occurrence of `nestjs` in any catalog. This is the in-repository ground on which criteria 10.12 and 11.4 exclude that scope: adding a dependency requires a catalog entry first under `.agents/rules/versions.md`, so a `@nestjs` import in this member would arrive with an invented catalog entry for a single consumer.

**The reference implementation is a complete, working Nest package with a driver set and one active driver at a time.** `/Users/akouta/Projects/old/!New Folder With Items/filesystem` was read in full for this document — every file under `src/`, plus `config/filesystem.config.ts`, its manifest and its two placeholder tests. Its shape: a `drivers/` directory holding `LocalDriver` and `MemoryDriver`, each `implements IFilesystemDriver` with fourteen operations; a `FilesystemManager extends Manager<IFilesystemDriver>` resolving one named disk at a time through `create{Name}Driver()` string dispatch, with `getDefaultDriver()` reading `config.default`; a `FilesystemModule.forRoot` registering the manager as a global singleton; two console commands; and an identity `IdefineConfig` helper. Its two tests assert `true`.

### Twenty-six defects found in the reference, each of which a criterion below closes

Each was read in the source at the cited line, not inferred. They are grouped by the five questions this spec was asked to answer, then by driver selection.

**Can a caller escape a configured root?**

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                               | Where                                                                                  | Closed by     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------- |
| 1   | **Yes. There is no containment check anywhere.** `resolvePath` is the single line `return join(this.root, path)`, and `join('/srv/data', '../../etc/passwd')` resolves to `/etc/passwd`. Every one of the fourteen operations routes through it, including `deleteDirectory`'s recursive removal — so one caller-supplied string is an arbitrary recursive delete on anything the process can reach. | `local.driver.ts:218-220`, used at `:59,75,88,102,116,126,136,147,158,169,179,188,198` | 1.1, 1.2, 1.6 |
| 2   | **A symbolic link inside the root is followed out of it.** Nothing inspects a link target, so `readFile`, `writeFile` and `rm` each act on whatever a link inside the root points at. This is the second-order form of defect 1 and it survives any check performed on the string alone.                                                                                                             | `local.driver.ts:73-79, 87-92, 187-189`                                                | 1.5           |
| 3   | **The two shipped drivers have two different path models.** The Memory Driver's `normalize` strips leading and trailing slashes and nothing else, so `../` survives as a literal key segment and `a/./b` and `a/b` are two distinct entries that `exists` reports differently after one `put`.                                                                                                       | `memory.driver.ts:228-230` against `local.driver.ts:218-220`                           | 1.9           |
| 4   | **The root is a silent default.** `resolve(String(config.root ?? './storage'))` — a disk configured with no root writes into `./storage` relative to whatever the process working directory happens to be, and nothing reports that a root was never configured.                                                                                                                                     | `local.driver.ts:48`                                                                   | 10.7          |
| 5   | **`url()` returns the resolved absolute host path.** A caller — and anything that caller serves — receives the server's directory layout under a method named for a URL.                                                                                                                                                                                                                             | `local.driver.ts:197-199`                                                              | 9.5           |

**Can a partial write leave a half-file?**

| #   | Defect                                                                                                                                                                                                                                                                                                    | Where                                                  | Closed by |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | --------- |
| 6   | **Yes. `put` writes straight to the destination**, and that write truncates the destination first. A crash, a full volume or a cancelled request leaves a truncated file, and a concurrent reader observes the truncated state as if it were the content.                                                 | `local.driver.ts:87-92`                                | 4.2, 4.3  |
| 7   | **The parent directory is derived by string surgery on a separator `join` does not guarantee.** `fullPath.substring(0, fullPath.lastIndexOf('/'))` yields `''` when the joined path contains no `/`, and `mkdir('')` then fails with an error about the empty string rather than about the caller's path. | `local.driver.ts:89`                                   | 4.8       |
| 8   | **Three writes, two parent-directory rules.** `put` creates absent parents; `copy` and `move` do not, so the same nested destination succeeds through one operation and fails through the other two.                                                                                                      | `local.driver.ts:87-92` against `:115-117, 125-127`    | 4.9       |
| 9   | **No operation can refuse to overwrite.** `put`, `copy` and `move` each replace an existing destination silently, in both drivers, and no parameter exists to ask for exclusive creation.                                                                                                                 | `local.driver.ts:87,115,125`; `memory.driver.ts:73,96` | 4.5, 4.6  |
| 10  | **`move` is `rename`, with no fallback.** A move whose source and destination sit on two storage volumes — a temporary upload directory and a mounted data volume, the commonest case there is — fails at runtime and passes every test written on one volume.                                            | `local.driver.ts:125-127`                              | 5.4       |
| 11  | **There is no append.** A caller that must add to a file reads the whole file, concatenates in memory and rewrites it, which is defect 6 and defect 12 composed.                                                                                                                                          | `filesystem-driver.interface.ts:17-58`                 | 4.7       |

**Is any read unbounded in memory, and is a stream distinguishable from a buffer?**

| #   | Defect                                                                                                                                                                                                                                                                                 | Where                                                        | Closed by     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------- |
| 12  | **Every read is unbounded. `get(path): Promise<string>` is the only read on the port** — no stream, no byte range, no size ceiling. One request for a large file is the process's heap, and the port offers no way to express the streaming case at all.                               | `filesystem-driver.interface.ts:22`                          | Requirement 2 |
| 13  | **That read is `readFile(path, 'utf-8')`, so binary content is corrupted silently.** Invalid byte sequences become replacement characters, and `put(await get(x))` does not round-trip a JPEG. The failure produces a plausible string rather than an error.                           | `local.driver.ts:75`                                         | 2.6           |
| 14  | **The two drivers disagree about what a size is.** The Memory Driver returns `Buffer.byteLength(contents, 'utf-8')`; the Local Driver returns `stats.size`, and for a path addressing a directory returns the directory inode's size instead of reporting that the node is not a file. | `memory.driver.ts:119-123` against `local.driver.ts:135-138` | 8.1, 3.6      |

**Is a missing file distinguishable from a permission failure?**

| #   | Defect                                                                                                                                                                                                                                                                                    | Where                              | Closed by     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------- |
| 15  | **No. `get` collapses every failure into one message string.** `catch { throw new FilesystemError('Cannot read file: ' + path + ' — ' + error.message) }` — a missing file and a permission refusal differ only by an operating-system message substring a caller would have to match on. | `local.driver.ts:73-79`            | 3.1, 3.2, 3.3 |
| 16  | **`FilesystemError` carries a message and nothing else** — no failure identity, no path, no cause. String matching is the only discrimination the type makes available, which is why defect 15 has no workaround at the call site.                                                        | `errors/filesystem.error.ts:19-27` | 3.10          |
| 17  | **`exists` swallows every error and answers `false`.** A permission refusal reads as absence, which is the failure that leads a caller to overwrite a file it was not allowed to read.                                                                                                    | `local.driver.ts:57-64`            | 3.4           |
| 18  | **`exists` calls `stat`, so a directory answers `true` to "does this file exist".** The method's own documentation says "Check if a file exists".                                                                                                                                         | `local.driver.ts:57-64`            | 3.5           |
| 19  | **`delete` answers `false` for both "no such file" and "permission denied"**, from a bare `catch {}` with no branch between the two.                                                                                                                                                      | `local.driver.ts:100-107`          | 3.7, 3.8      |
| 20  | **Seven operations let the raw runtime error escape unwrapped**, so one package raises its own error type from `get` and a foreign system error from `size`, `lastModified`, `files`, `directories`, `copy`, `move` and `makeDirectory`.                                                  | `local.driver.ts:115-189`          | 3.10          |
| 21  | **`catch (error: Error \| any)`** — the union with `any` erases the annotation, so the narrowing the signature appears to provide is absent.                                                                                                                                              | `local.driver.ts:76`               | 3.10          |

**Are directory operations atomic, and do they report what they did?**

| #   | Defect                                                                                                                                                                                                                                                                                                                                    | Where                                                 | Closed by     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------- |
| 22  | **No, and nothing is reported.** `deleteDirectory` is `rm(path, { recursive: true, force: true })`: `force` makes a non-existent directory a success, nothing reports how many nodes were removed, and a failure part-way leaves a partly deleted tree with no record of which part. Combined with defect 1, the argument may be `../..`. | `local.driver.ts:187-189`                             | Requirement 6 |
| 23  | **`makeDirectory` cannot report what it did either.** `mkdir(recursive: true)` succeeds identically whether the directory was created or already existed, and where a file already occupies the path it throws a raw `EEXIST` describing the path rather than the collision.                                                              | `local.driver.ts:178-180`                             | 6.2, 6.3      |
| 24  | **The Memory Driver deletes from the map while iterating its own keys.** `for (const key of this.store.keys()) { … this.store.delete(key) }` mutates the collection being iterated.                                                                                                                                                       | `memory.driver.ts:192-199`                            | 6.4           |
| 25  | **A directory has no existence in the Memory Driver at all.** `makeDirectory` is a documented no-op, so an empty directory cannot be created, and `directories()` reports only directories inferred from some file's key. Two drivers, two directory models.                                                                              | `memory.driver.ts:183-185, 163-176`                   | 6.1           |
| 26  | **A listing returns bare entry names, not paths.** A caller cannot feed a listing back into `get` without re-joining the path itself — and the re-join is exactly where defect 1 is reintroduced, at every call site.                                                                                                                     | `local.driver.ts:157-171`; `memory.driver.ts:143-176` | 7.2           |
| 27  | **No listing is recursive and no listing is paged.** A directory of a million entries is one array, built before the caller sees the first entry.                                                                                                                                                                                         | `local.driver.ts:157-171`                             | 7.4, 7.5      |
| 28  | **Listing a disk's root returns nothing.** `files('')` computes the prefix `'/'` and matches no stored key, so a Memory Driver holding files reports an empty root.                                                                                                                                                                       | `memory.driver.ts:143-155`                            | 7.7           |
| 29  | **No listing reports a node's kind.** `files` and `directories` are two calls that each read the directory and discard half of the result, so a caller wanting both makes two round trips and can observe a node in neither.                                                                                                              | `local.driver.ts:157-171`                             | 7.3           |

**Driver selection, configuration and the archetype**

| #   | Defect                                                                                                                                                                                                                                                                                                  | Where                                                       | Closed by               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------- |
| 30  | **A disk's configuration is looked up by driver name, not by disk name.** `createLocalDriver()` reads `this.config.disks?.local`, so a disk named `uploads` with `driver: 'local'` and its own root silently receives the `local` disk's configuration — or `{}`, and therefore defect 4's `./storage`. | `filesystem-manager.service.ts:84-87`                       | 10.4                    |
| 31  | **Two disks on one driver are one instance.** `createMemoryDriver()` accepts no configuration, and the base class caches by driver name, so two named memory disks share one store and one namespace.                                                                                                   | `filesystem-manager.service.ts:94-96`                       | 10.5, 10.6              |
| 32  | **Nothing validates the configuration.** An unknown `driver` string fails inside the base class at first use — on the first request that needs a file — rather than at composition time.                                                                                                                | `filesystem-manager.service.ts:71-73`                       | 10.8                    |
| 33  | **`temporaryUrl(path, _expiration)` ignores the expiry in both drivers and returns a permanent, unsigned reference.** The one method whose name is a security promise keeps none of it, and a driver that cannot offer the capability has no way to say so.                                             | `local.driver.ts:208-210`; `memory.driver.ts:218-220`       | Requirement 9           |
| 34  | **`FilesystemManager extends Manager<IFilesystemDriver>`** — the base class ADR-0038 removed, in one of the six packages ADR-0038's own reference table omits from the list that extends it.                                                                                                            | `filesystem-manager.service.ts:34`                          | Requirement 10          |
| 35  | **The port type is `IFilesystemDriver`** — both spellings spec 013 criterion 7.7 rejects, in one name.                                                                                                                                                                                                  | `filesystem-driver.interface.ts:17`                         | 10.3                    |
| 36  | **`forRoot` registers the manager as a global singleton at import.**                                                                                                                                                                                                                                    | `filesystem.module.ts:39-58`                                | 10.10, 10.11            |
| 37  | **Both console commands import `IInjectable` from `@nestjs/common`, never apply it, and report success having done nothing.** `fs:prune` prints `Files removed: 0` and `Space freed: 0 MB` from literals beside the comment `// In production: await filesystemService.pruneTempFiles(disk)`.           | `fs-prune.command.ts:7,46-53`; `fs-list.command.ts:7,25-32` | 10.12, and Out of scope |

Defect 1 is the one worth naming twice. It is not a missing feature: the package's own documentation presents `LocalDriver` as resolving "all paths … relative to the configured root directory", and the root is configurable precisely so that a caller's path is untrusted. The containment the documentation asserts was never written, so the security property the whole design rests on is the one thing absent — which is why Requirement 1 comes first and why criterion 12.4 requires the escaping-path corpus rather than trusting a review to notice.

### Repository topology

- `packages/os/filesystem/` — this member, scope `@stackra/filesystem`, tag `tier:lib`, archetype `platform`. Does not exist; its creation is subject to Assumption 2's ADR-0007 question.
- `packages/os/cache/` — the worked instance of the same driver structure; spec 014 is this document's shape reference, and Requirements 10 and 11 cite it rather than restate it.
- `packages/os/container/` — publishes the definition verbs this member composes with, and owes it `defineKeyed`.
- `packages/os/contracts/` — subject-grouped, holding `container`, `di`, `diagnostics`, `discovery`, `lifecycle` and `token`. No filesystem subject, and criterion 10.2 keeps it that way under ADR-0035.
- `packages/os/console/` — exists as a member, which is why the command exclusion below is argued on its own grounds rather than on the absence of a console.
- A `storage` member — named by ADR-0007, does not exist. The **Out of scope** boundary below is what keeps this member from claiming its subject.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, the decorators and the definition types **today**.
- `defineKeyed` and `contributeKeys` **do not exist**. Spec 013 owns both and is unimplemented. Assumption 1 names the requirements that depend on them.
- The Local Driver and the Memory Driver require no package outside the runtime's own library, so this member adds no catalog entry. `.agents/rules/versions.md` is the reason that is stated rather than assumed: a dependency arrives through a catalog entry, and a catalog entry for a single speculative consumer is itself a finding.
- No external service, and no generated artefact.

### Ownership

| Thing                                                             | Owner                                   |
| ----------------------------------------------------------------- | --------------------------------------- |
| The member's layout, barrels, archetype and export subpaths       | `package-steward`                       |
| The ADR-0035 placement in criterion 10.2, and the tier boundary   | `architecture-guardian`                 |
| Requirement 12, and the escaping-path corpus criterion 12.4 names | `test-engineer`                         |
| The ADR-0007 membership question in Assumption 2                  | The repository owner                    |
| The `filesystem` / `storage` boundary recorded in Out of scope    | The repository owner                    |
| Any credential a Driver outside this spec's scope would carry     | A human, per `.agents/rules/secrets.md` |

### Constraints

- ADR-0038 and its Amendment 1 — driver resolution is a keyed binding, the set is called `drivers`, and the Port Type is named for the capability. `apps/academorix/docs/src/plans/os-package-roadmap.mdx:315` is the authority for this member's membership in the group that extends the removed base class, because ADR-0038's own table omits it.
- Spec 013 criteria 7.1–7.7 — the vocabulary Requirement 10 uses. Spec 013 Requirement 5 — a Key Contribution is how a Driver outside this package is added, and it is the mechanism the Out of scope revival trigger below relies on.
- Spec 014 Requirements 6, 10 and 11 — the worked instance of this archetype and of the workspace-conformance criteria. Cited, not restated.
- ADR-0036 — the `platform` archetype: `core/` plus ecosystem entry points.
- ADR-0037 Decision 5 — the root export binds nothing; a runtime adapter imports core rather than repeating it.
- ADR-0035 — a type belongs to the package that owns it.
- ADR-0007 — the `packages/os/*` member list, which names no `filesystem`. ADR-0024 — the admission test for a `packages/os/*` member is "would a different product need this verbatim?", which is the authority for criterion 11.3's exclusion of a product or brand literal.
- `.agents/rules/secrets.md` — a value is never written into a file, test, fixture, log or message; criterion 10.13 requires a credential to be **declared** and taken from an injected source, and nothing more.
- `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`.
- **Two rules are deliberately not cited.** `not-built-yet.md` and `module-boundary.md` are absent from `.agents/rules/`, which holds only `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md`. `os-package-roadmap.mdx:317-324` records that both are operator-level globals governing a different repository, and that three prohibitions — including "no storage SDK" — were removed from this repository's plan on that basis. Every prohibition in this document is therefore stated as this spec's own decision with its own reasoning. Assumption 14 records the two places that matters.

### Sources

| Source                                                                              | Fact it established                                                                                                           |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                   | Eleven members; no `filesystem`, no `storage`; `console` and `cache` both exist                                               |
| `packages/os/container/src/index.ts`, `ls packages/os/container/src/`               | The verbs published today; no `keyed/` directory; `defineKeyed` and `contributeKeys` absent                                   |
| `apps/academorix/docs/src/adr/0007-os-package-family.md:76`                                    | Wave 2 names `storage` — "Object storage" — and names no `filesystem`                                                         |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:208, 315`                               | `filesystem` is unlisted in ADR-0007 and omitted from ADR-0038's table while extending the base class                         |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:224, 325-329`                           | `storage` is greenfield — 16 files of `commands/` and `interfaces/`, no drivers — and its backend is a spec's to choose       |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:317-324`                                | `not-built-yet.md` and `module-boundary.md` govern a different repository; "no storage SDK" was removed as a prohibition here |
| `grep -n nestjs pnpm-workspace.yaml`                                                | No `@nestjs` catalog entry exists — the in-repository ground for criteria 10.12 and 11.4                                      |
| `apps/academorix/docs/src/adr/0038-…:225` (Amendment 1)                                        | The Port Type naming remedy Requirement 10 applies                                                                            |
| `apps/academorix/docs/src/adr/0037-…:201` (Decision 5)                                         | The root export binds nothing — criteria 10.10 and 10.11                                                                      |
| `.agents/specs/013-keyed-provider-resolution/requirements.md` R5, R7                | Key Contribution as the extension mechanism; the word `drivers`; the Port Type naming rule                                    |
| `.agents/specs/014-cache-capability/requirements.md` R6, R10, R11                   | The worked archetype instance and the workspace-conformance criteria, cited by 10.1 and 11.1                                  |
| `ls .agents/rules/`                                                                 | Six files; `not-built-yet.md` and `module-boundary.md` are not among them                                                     |
| Reference `src/interfaces/filesystem-driver.interface.ts:17-58`                     | The fourteen port operations; one string-returning read; no stream, no range, no append, no fingerprint                       |
| Reference `src/drivers/local.driver.ts` (read in full, 221 lines)                   | Defects 1, 2, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 26, 27, 29 at the lines cited                     |
| Reference `src/drivers/memory.driver.ts` (read in full, 231 lines)                  | Defects 3, 9, 14, 24, 25, 26, 28, 33 at the lines cited                                                                       |
| Reference `src/services/filesystem-manager.service.ts` (read in full)               | `extends Manager<IFilesystemDriver>`; `create{Local,Memory}Driver`; defects 30, 31, 32, 34                                    |
| Reference `src/errors/filesystem.error.ts:19-27`                                    | One error class carrying a message and nothing else                                                                           |
| Reference `src/filesystem.module.ts:39-58`                                          | `forRoot` registers the manager globally at import                                                                            |
| Reference `src/commands/fs-prune.command.ts`, `fs-list.command.ts`                  | `@nestjs/common` imports; both handlers print literals beside `// In production:` comments                                    |
| Reference `src/constants/defaults.constant.ts:14-19`, `config/filesystem.config.ts` | `default: 'local'`, `root: './storage'`, and a `temp` memory disk — the shape of a Key Table, hand-rolled                     |

## Introduction

The Filesystem Package gives a caller one way to read, write, move, list and remove a node inside a bounded root, and one way to change where those nodes live without changing a call site. Its central obligation is not any of those operations: it is that a path supplied by a caller addresses a node inside that root and cannot be made to address one outside it. Everything else in this document is ordinary capability work; that one property is the reason the spec is critical-class.

**Commands MUST be defined using defineConsoleCommand from @stackra/console.** Each capability publishes a Command Table (spec 030), and every CLI command the Filesystem Package contributes uses that registration mechanism. The reference shipped `fs:prune` and `fs:list` as NestJS commands; those are out of scope, but the pattern they demonstrate — console commands live in the console package, not in the capability — is the pattern this member follows when it later contributes its own commands.

It is a further member built on the driver structure ADR-0038 decided, and the first whose Port Type must stay honest about a capability its shipped Drivers do not have. A signed, expiring reference to a node is meaningful for a remote backend and meaningless for a local directory, and the reference implementation answered that by returning a permanent absolute host path from both — a promise silently unkept. Requirement 9 answers it instead by making the capability reportable and its absence a refusal.

The Port Type is backend-neutral and stable: no criterion below names a backend, because the moment the port mentions one, every future Driver is a change to the port and the payoff of the keyed binding is gone. Which Drivers ship is a separate, revisable question, answered in **Out of scope** and revisable by one Key Entry.

**Users.**

- **Consumer Author** — writes the code that reads, writes and lists nodes.
- **Composition Author** — declares which Driver answers for each Disk, and its Driver Configuration including its Root Boundary.
- **Driver Author** — writes a Driver for a backend this spec does not ship.
- **Reviewer** — checks this member against the archetype and against the containment obligation before anything depends on it.

**Business outcome.** A caller-supplied path stops being a way to reach the host's filesystem, a large file stops being the process's heap, and a failed write stops destroying the file it was replacing.

**In scope.** Path containment against a Root Boundary, including the symbolic-link case; buffered reads with a ceiling, byte-range reads and streaming reads; binary-safe payloads with optional text decoding; absence, access denial and every other failure as distinguishable outcomes carrying a failure identity; whole-or-nothing single-node writes, append, streaming writes and an Overwrite Disposition; copy and move including across a storage volume boundary; directory creation and removal that report what they did; paged, recursive, kind-reporting, path-carrying listings; node metadata and a Content Fingerprint supporting a conditional write; a Temporary Access Reference that either expires or is refused; the Local Driver and the Memory Driver; per-Disk Driver Configuration through the keyed binding; console command registration and the Command Table; the member's conformance to this repository's terms.

**Out of scope.**

- **An S3 Driver, an R2 Driver and a GCS Driver.** Each needs a network dependency, a catalog entry, a credential and a reachable endpoint, and criterion 12.3 requires the suite to complete with no process but the runner. **These are deferred, not forbidden** — and that distinction is the point of the structure this member adopts. Adding one later is a Key Contribution in the sense of spec 013 Requirement 5: one Key Entry in the contributing module's own composition, no change to the Filesystem Port Type, and no change to any call site that already reads and writes through it. That is the payoff ADR-0038 was decided for, and it is why no criterion below names a backend. **Revival trigger:** the first consumer that must read or write a node the process does not hold locally, once the boundary in the next item is settled.
- **Object storage, which belongs to `storage`.** The two members read as synonyms in English and are not the same capability, so the line is drawn here rather than left to whoever writes the second one. **The Filesystem Package owns a path-addressed, mutable, hierarchical node space bounded by a Root Boundary**: a node has a parent Directory, a path is its identity, and appending to it, reading a byte range of it and renaming its Directory are all single operations. **ADR-0007's `storage` owns object storage**: a flat space of whole objects under opaque keys, where a key is the identity, an object is replaced rather than edited, a "directory rename" is N copies and N deletes, and versioning and public addressability are first-class. Concretely: **this member claims no bucket, no object version and no publicly addressable URL; `storage` claims no Directory, no append and no byte-range write.** An S3-backed Driver for _this_ port is admissible because it emulates a path space over a key space; it is not how this repository reaches object storage, and the presence of one would not make this member `storage`.
- **Console commands (`fs:list`, `fs:prune`).** `packages/os/console` exists, so the absence of a console is not the reason. The reason is that `fs:prune`'s subject — which nodes are temporary and when they may be destroyed — is a retention policy, and a package whose admission test is "would a different product need this verbatim?" has no basis to decide one. The reference's two commands are the evidence: both print literals and neither touches a filesystem. **Revival trigger:** a spec that defines a retention policy, which then owns the command.
- **Change notification and file watching.** A watcher's output is an event stream, which makes this member depend on an events capability that does not exist. **Revival trigger:** the `events` member ADR-0007 names.
- **Media-type detection.** Deriving a type from a node's bytes is a content-inspection capability with its own correctness question, and no consumer in this repository needs it. **Revival trigger:** a consumer that must reject an upload by type.
- **Visibility and POSIX permission modes.** A Unix mode and an object ACL are not one concept, and a port that pretends they are would either lose information or leak a backend into the Port Type — the exact defect Requirement 9 exists to prevent in the adjacent case. **Revival trigger:** a Driver whose backend makes the two expressible as one.
- **Archive and compression operations**, and **encryption at rest** — the second is spec 020's subject and composing it here would put a key in this member.
- **A browser-backed Driver and a React entry point.** ADR-0037 Decision 5 admits both shapes; neither has a consumer here.
- **Setting or rotating any secret value.** `.agents/rules/secrets.md`. Criterion 10.13 requires a credential to be declared and injected; a value is a human's to set.

**Measurable success.** Four criteria, and they are the same statements as the criteria rather than a second version of them. **Criterion 1.2** — an escaping Node Path is rejected — is the one the risk class is about, and criterion 12.4 is how it is checked rather than asserted. **Criterion 4.3** — a failed write leaves the bytes that were there readable — is the second, because the reference's alternative is destruction. **Criterion 3.3** — absence and access denial are distinguishable without matching a diagnostic message — is the third, because a caller that cannot tell them apart takes the wrong recovery. **Criterion 2.2** — a buffered read beyond the ceiling is refused — is the fourth, because its absence is an outage under load rather than an error.

## Glossary

| Term                       | Definition                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filesystem Package         | The workspace member at `packages/os/filesystem`, published as `@stackra/filesystem`.                                                                                                             |
| Filesystem Port Type       | The type the Filesystem Package's Keyed Token resolves to — the contract each Driver satisfies and each Consumer Author programs against. Spec 013's Port Type, for this capability.              |
| Filesystem Surface         | The part of the Filesystem Package's published surface through which a Consumer Author reads, writes, moves, lists and removes. The exact string used after `THE` for operation behaviour below.  |
| Disk                       | The instance one Key of the Filesystem Package's Keyed Provider Definition selects, within one resolver, together with that Key's Root Boundary. Spec 013's Keyed Instance, for this capability.  |
| Node                       | A File or a Directory addressable within one Disk.                                                                                                                                                |
| File                       | A Node recording an ordered sequence of bytes.                                                                                                                                                    |
| Directory                  | A Node containing zero or more Nodes.                                                                                                                                                             |
| Node Kind                  | Which of File or Directory a Node is.                                                                                                                                                             |
| Node Path                  | The string a Consumer Author supplies to address a Node, interpreted relative to the addressed Disk's Root Boundary.                                                                              |
| Root Boundary              | The Node of a Disk that contains each Node that Disk addresses, recorded in that Disk's Driver Configuration.                                                                                     |
| Contained Path             | The single canonical address a Node Path resolves to within a Disk's Root Boundary. Two Node Paths resolving to one Contained Path address one Node.                                              |
| Escaping Path              | A Node Path that resolves to an address the Disk's Root Boundary does not contain.                                                                                                                |
| Byte Payload               | An ordered sequence of bytes a Consumer Author supplies to a write or receives from a read, carrying no character encoding of its own.                                                            |
| Byte Range                 | A start offset in bytes and a length in bytes, identifying part of a File.                                                                                                                        |
| Maximum Buffered Read Size | The greatest number of bytes a single buffered read returns, recorded in a Disk's Driver Configuration.                                                                                           |
| Read Chunk Size            | The greatest number of bytes a Read Stream holds in the reading process at one time, recorded in a Disk's Driver Configuration.                                                                   |
| Read Stream                | The value a Consumer Author receives to consume a File's bytes in order without the Filesystem Surface holding more than the Read Chunk Size at one time.                                         |
| Write Stream               | The value a Consumer Author receives to supply a File's bytes in order, whose closure is the instant the written bytes become readable at the target Node Path.                                   |
| Overwrite Disposition      | Which of two behaviours a write, copy or move applies when a Node already exists at the target Node Path: replace, or refuse.                                                                     |
| Write Outcome              | What a write reports: whether a Node existed at the target Node Path before the write, and the Content Fingerprint the write recorded.                                                            |
| Read Result                | What a read reports: whether the Filesystem Surface reached a Node, the Byte Payload where one was reached, and the Failure Outcome where none was.                                               |
| Failure Outcome            | What the Filesystem Surface reports in place of a result: an Absence Outcome, an Access Denial Outcome, or another outcome carrying its own Failure Identity.                                     |
| Absence Outcome            | The Failure Outcome reporting that no Node exists at the addressed Contained Path.                                                                                                                |
| Access Denial Outcome      | The Failure Outcome reporting that a Node exists at the addressed Contained Path and the process is not permitted the requested operation on that Node.                                           |
| Failure Identity           | The value a Consumer Author matches to distinguish one Failure Outcome from another, without inspecting a diagnostic message.                                                                     |
| Node Metadata              | What the Filesystem Surface reports about one Node: the Node Kind, the byte length where the Node is a File, the last-modification instant, and the Content Fingerprint where the Node is a File. |
| Content Fingerprint        | A value the Filesystem Surface reports for a File, equal across two reads of a File whose bytes have not changed, and supplied back to a write to make that write conditional.                    |
| Directory Entry            | One Node a listing reports: its Node Path within the Disk, and its Node Kind.                                                                                                                     |
| Listing Page               | One response to a listing request: an ordered sequence of Directory Entries of at most the Listing Page Size, and a Continuation Reference where further entries remain.                          |
| Listing Page Size          | The greatest number of Directory Entries one Listing Page carries, recorded in a Disk's Driver Configuration.                                                                                     |
| Continuation Reference     | The value a Consumer Author supplies to receive the Listing Page following a Listing Page already received.                                                                                       |
| Temporary Access Reference | A reference to one File that a Driver honours until a stated expiry instant and refuses after that instant.                                                                                       |
| Capability Report          | What the Filesystem Surface reports about the selected Disk's Driver: which optional operations of the Filesystem Port Type that Driver performs.                                                 |
| Local Driver               | The Driver the Filesystem Package ships that records each Node in the filesystem of the host running the process.                                                                                 |
| Memory Driver              | The Driver the Filesystem Package ships that records each Node in the memory of the process that wrote it.                                                                                        |
| Secret Source              | The injected dependency from which the Filesystem Package obtains a credential value, per `.agents/rules/secrets.md`.                                                                             |
| Clock                      | The injected dependency from which the Filesystem Package obtains the current instant.                                                                                                            |
| Driver                     | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                          |
| Driver Configuration       | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                              |
| Key Entry                  | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                              |
| Key Table                  | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                |
| Key Contribution           | Spec 013's term: a declaration in one module recording a Key Entry for a Keyed Token another module declares.                                                                                     |
| Default Key                | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                       |
| Keyed Token                | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                       |
| Keyed Provider Definition  | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                   |
| Host                       | Spec 004's term, reused unchanged: the constructed application that resolves a composition's providers.                                                                                           |
| Consumer Author            | The engineer or agent who reads and writes Nodes at a call site.                                                                                                                                  |
| Composition Author         | The engineer or agent who declares which Driver answers for each Disk and supplies its Driver Configuration.                                                                                      |
| Driver Author              | The engineer or agent who writes a Driver the Filesystem Package does not ship.                                                                                                                   |
| Reviewer                   | The engineer or agent who checks this member against the archetype and this document before anything depends on it.                                                                               |
| Workspace Quality Gate     | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                     |
| Type Checker               | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                |

## Requirements

### Requirement 1: A Node Path addresses a Node inside the Root Boundary, or it is refused

**User Story:** As a Consumer Author handling a path that came from a request, I want a path that would leave the Disk's Root Boundary to be refused rather than followed, so that an untrusted string cannot reach the host's filesystem.

#### Acceptance Criteria

1. WHEN a Consumer Author supplies a Node Path to an operation of the Filesystem Surface, THE Filesystem Surface SHALL resolve that Node Path to one Contained Path within the addressed Disk's Root Boundary before performing that operation.
2. IF a supplied Node Path is an Escaping Path, THEN THE Filesystem Surface SHALL reject the operation with a Failure Identity distinct from the Absence Outcome's and a diagnostic naming the supplied Node Path and the operation.
3. IF a supplied Node Path names an absolute address, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the supplied Node Path.
4. WHEN a supplied Node Path records a parent-directory segment and resolves within the addressed Disk's Root Boundary, THE Filesystem Surface SHALL perform the operation on the Node at the resulting Contained Path.
5. IF resolving a supplied Node Path reaches a Node whose link target lies outside the addressed Disk's Root Boundary, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the supplied Node Path.
6. WHEN a Consumer Author supplies two Node Paths to one operation of the Filesystem Surface, THE Filesystem Surface SHALL apply criteria 1.1 through 1.5 to each of the two supplied Node Paths.
7. IF a supplied Node Path is empty or consists only of whitespace, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the operation.
8. IF a supplied Node Path records a byte the addressed Disk's Driver does not admit in a Node Path, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the position of that byte in the supplied Node Path.
9. WHEN a Consumer Author supplies two Node Paths that resolve to one Contained Path, THE Filesystem Surface SHALL perform each operation on one Node.
10. THE Filesystem Surface SHALL report each rejection required by criteria 1.2, 1.3, 1.5, 1.7 and 1.8 without performing the requested read, write, removal or listing.
11. THE Filesystem Surface SHALL exclude the addressed Disk's Root Boundary from each diagnostic the Filesystem Surface reports to a Consumer Author.

### Requirement 2: A read is bounded, binary-safe, streamable and rangeable

**User Story:** As a Consumer Author reading a File whose size I do not control, I want the size to bound the read rather than the process, so that one large File is an error I handle rather than an outage.

#### Acceptance Criteria

1. WHEN a Consumer Author requests a buffered read of a File whose byte length is at most the addressed Disk's Maximum Buffered Read Size, THE Filesystem Surface SHALL return a Read Result carrying a Byte Payload whose bytes equal the bytes recorded at that File.
2. IF a Consumer Author requests a buffered read of a File whose byte length exceeds the addressed Disk's Maximum Buffered Read Size, THEN THE Filesystem Surface SHALL reject the read with a diagnostic naming that File's byte length and that Maximum Buffered Read Size.
3. WHILE a Consumer Author consumes a Read Stream for a File, THE Filesystem Surface SHALL hold at most the addressed Disk's Read Chunk Size of that File's bytes in the reading process.
4. WHEN a Consumer Author consumes a Read Stream for a File to completion, THE Filesystem Surface SHALL deliver the bytes recorded at that File in the order those bytes are recorded.
5. WHEN a Consumer Author requests a Byte Range of a File, THE Filesystem Surface SHALL return a Byte Payload whose bytes equal the bytes that Byte Range identifies.
6. WHEN a Consumer Author writes a Byte Payload recording a byte sequence that decodes to no valid text and reads that File, THE Filesystem Surface SHALL return a Byte Payload whose bytes equal the written bytes.
7. WHERE a Consumer Author names a character encoding for a read, THE Filesystem Surface SHALL return the text the read Byte Payload decodes to under that character encoding.
8. IF a Consumer Author names a character encoding the addressed Disk's Driver does not record, THEN THE Filesystem Surface SHALL reject the read with a diagnostic naming that character encoding and the character encodings that Driver records.
9. IF a Consumer Author requests a Byte Range whose start offset is at or beyond a File's byte length, THEN THE Filesystem Surface SHALL reject the read with a diagnostic naming that start offset and that File's byte length.
10. WHEN a Consumer Author requests a Byte Range whose length exceeds the bytes remaining after that Byte Range's start offset, THE Filesystem Surface SHALL return a Byte Payload carrying the bytes remaining after that start offset.
11. IF a Consumer Author requests a Byte Range whose start offset or length is negative or is not a whole number, THEN THE Filesystem Surface SHALL reject the read with a diagnostic naming the rejected value.

### Requirement 3: Absence, access denial and each other failure are outcomes a Consumer Author tells apart

**User Story:** As a Consumer Author recovering from a failed read, I want to know whether the Node was missing or whether I was refused, so that I do not create a File over one I was merely not allowed to read.

#### Acceptance Criteria

1. WHEN a Consumer Author requests an operation on a Contained Path no Node exists at, THE Filesystem Surface SHALL report an Absence Outcome naming the supplied Node Path.
2. WHEN a Consumer Author requests an operation on a Node the process is not permitted that operation on, THE Filesystem Surface SHALL report an Access Denial Outcome naming the supplied Node Path.
3. THE Filesystem Surface SHALL report the Absence Outcome and the Access Denial Outcome with two Failure Identities that are not equal.
4. WHEN a Consumer Author requests an existence check on a Node the process is not permitted to inspect, THE Filesystem Surface SHALL report an Access Denial Outcome.
5. WHEN a Consumer Author requests an existence check that reaches a Node, THE Filesystem Surface SHALL report that Node's Node Kind.
6. IF a Consumer Author requests a File operation on a Contained Path a Directory exists at, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming that Contained Path's Node Kind and the requested operation.
7. WHEN a Consumer Author removes a Contained Path a Node exists at, THE Filesystem Surface SHALL report that one Node was removed.
8. WHEN a Consumer Author removes a Contained Path no Node exists at, THE Filesystem Surface SHALL report that no Node was removed.
9. IF a Consumer Author removes a Node the process is not permitted to remove, THEN THE Filesystem Surface SHALL report an Access Denial Outcome.
10. THE Filesystem Surface SHALL report each Failure Outcome carrying a Failure Identity and the supplied Node Path.
11. WHEN the addressed Disk's Driver reports a failure the Filesystem Surface records no Failure Identity for, THE Filesystem Surface SHALL report a Failure Outcome carrying the reserved Failure Identity for an unrecognised failure and the reported failure as that Failure Outcome's cause.
12. THE Filesystem Surface SHALL report the same Failure Identity for one condition across the Local Driver and the Memory Driver.

### Requirement 4: A write is readable whole or not at all

**User Story:** As a Consumer Author replacing a File, I want a write that fails to leave the previous bytes readable, so that a crash costs me the new content rather than the old.

#### Acceptance Criteria

1. WHEN a Consumer Author writes a Byte Payload to a Contained Path no Node exists at, THE Filesystem Surface SHALL record a File whose bytes equal that Byte Payload and report a Write Outcome stating that no Node existed at that Contained Path.
2. WHILE a write to a Contained Path is in progress, THE Filesystem Surface SHALL report for that Contained Path either the byte sequence recorded before that write began or the byte sequence that write records, and no other byte sequence.
3. IF a write fails before recording each byte of the supplied Byte Payload, THEN THE Filesystem Surface SHALL report for that Contained Path the byte sequence recorded before that write began.
4. WHILE a Write Stream to a Contained Path is open, THE Filesystem Surface SHALL report for that Contained Path the byte sequence recorded before that Write Stream was opened.
5. WHEN a Consumer Author closes a Write Stream, THE Filesystem Surface SHALL report for that Write Stream's Contained Path a byte sequence equal to the bytes supplied to that Write Stream.
6. WHERE the Overwrite Disposition refuses an existing Node, IF a Node exists at the target Contained Path, THEN THE Filesystem Surface SHALL reject the write with a diagnostic naming the supplied Node Path.
7. WHERE the Overwrite Disposition replaces an existing Node, WHEN a Node exists at the target Contained Path, THE Filesystem Surface SHALL record the supplied Byte Payload as that Node's bytes and report a Write Outcome stating that a Node existed at that Contained Path.
8. WHEN a Consumer Author appends a Byte Payload to a File, THE Filesystem Surface SHALL record that Byte Payload's bytes after the bytes already recorded at that File.
9. WHERE a Consumer Author requests parent creation, WHEN the Directory containing the target Contained Path does not exist, THE Filesystem Surface SHALL create each absent containing Directory and record the supplied Byte Payload.
10. IF the Directory containing a target Contained Path does not exist and the Consumer Author requests no parent creation, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the absent Directory's Node Path.
11. THE Filesystem Surface SHALL admit the same Overwrite Disposition values and the same parent-creation request for the write operation, the copy operation and the move operation.
12. WHEN a Consumer Author writes a Byte Payload recording no bytes, THE Filesystem Surface SHALL record a File whose byte length is zero.

### Requirement 5: Copy and move settle, including across a storage volume boundary

**User Story:** As a Consumer Author moving a completed upload out of a scratch Directory, I want the move to succeed when the destination sits on a different volume, so that the operation does not fail in production having passed every test on one volume.

#### Acceptance Criteria

1. WHEN a Consumer Author copies a File, THE Filesystem Surface SHALL record at the destination Contained Path a byte sequence equal to the source File's bytes.
2. WHEN a Consumer Author copies a File, THE Filesystem Surface SHALL report for the source Contained Path the byte sequence recorded before the copy.
3. WHEN a Consumer Author moves a File, THE Filesystem Surface SHALL record at the destination Contained Path a byte sequence equal to the source File's bytes and report an Absence Outcome for the source Contained Path.
4. WHEN a Consumer Author moves a File to a destination Contained Path the addressed Disk's Driver records on a different storage volume from the source Contained Path, THE Filesystem Surface SHALL satisfy criterion 5.3.
5. IF a move fails after recording part of the destination, THEN THE Filesystem Surface SHALL report for the source Contained Path the byte sequence recorded before the move.
6. IF a copy or a move resolves its source Node Path and its destination Node Path to one Contained Path, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming that supplied source Node Path and that supplied destination Node Path.
7. WHERE a Consumer Author requests a recursive copy, WHEN the source Contained Path addresses a Directory, THE Filesystem Surface SHALL record at the destination Contained Path one Node per Node reached from that Directory.
8. IF a recursive copy's destination Contained Path is contained by its source Contained Path, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming both Contained Paths.
9. IF a recursive copy fails after recording part of the destination, THEN THE Filesystem Surface SHALL report the Node Paths the recursive copy recorded and the Node Path at which the recursive copy failed.

### Requirement 6: A Directory operation reports what it did, and a removal is bounded by an explicit request

**User Story:** As a Consumer Author removing a Directory, I want a non-empty Directory to be refused unless I asked for a recursive removal, so that a mistaken path costs me an error rather than a subtree.

#### Acceptance Criteria

1. WHEN a Consumer Author creates a Directory at a Contained Path no Node exists at, THE Filesystem Surface SHALL report that one Directory was created and report an existence check on that Contained Path as reaching a Directory.
2. WHEN a Consumer Author creates a Directory at a Contained Path a Directory exists at, THE Filesystem Surface SHALL report that no Directory was created.
3. IF a Consumer Author creates a Directory at a Contained Path a File exists at, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming that Contained Path's Node Kind.
4. WHEN a Consumer Author removes a Directory, THE Filesystem Surface SHALL report the count of Nodes the removal removed.
5. IF a Consumer Author removes a Directory containing at least one Node and requests no recursive removal, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the supplied Node Path and the count of Nodes that Directory contains.
6. WHEN a Consumer Author removes a Directory at a Contained Path no Node exists at, THE Filesystem Surface SHALL report that no Node was removed.
7. IF a recursive Directory removal fails after removing at least one Node, THEN THE Filesystem Surface SHALL report the count of Nodes the removal removed and the Node Path at which the removal failed.
8. IF a Consumer Author removes a Directory whose Contained Path is the addressed Disk's Root Boundary, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the supplied Node Path.
9. WHEN a Consumer Author creates a Directory whose containing Directory does not exist and requests parent creation, THE Filesystem Surface SHALL create each absent containing Directory and report the count of Directories created.
10. WHEN a Consumer Author creates a Directory containing no Node on the Memory Driver, THE Filesystem Surface SHALL report an existence check on that Contained Path as reaching a Directory.

### Requirement 7: A listing is paged, reports each Node's kind, and carries a Node Path the Consumer Author can read

**User Story:** As a Consumer Author listing a Directory, I want each entry to carry a Node Path I can pass straight back to a read, so that I am not rebuilding paths by hand at every call site.

#### Acceptance Criteria

1. WHEN a Consumer Author lists a Directory, THE Filesystem Surface SHALL return one Directory Entry per Node that Directory directly contains.
2. THE Filesystem Surface SHALL record on each Directory Entry a Node Path that, supplied to a read operation on the same Disk, addresses that Directory Entry's Node.
3. THE Filesystem Surface SHALL record each Directory Entry's Node Kind on that Directory Entry.
4. WHERE a Consumer Author requests a recursive listing, THE Filesystem Surface SHALL return one Directory Entry per Node reached from the listed Directory.
5. WHEN a listed Directory contains more Nodes than the addressed Disk's Listing Page Size, THE Filesystem Surface SHALL return one Listing Page carrying at most that Listing Page Size of Directory Entries and a Continuation Reference.
6. WHEN a Consumer Author supplies a Continuation Reference, THE Filesystem Surface SHALL return the Directory Entries following the last Directory Entry of the Listing Page that Continuation Reference was returned with.
7. WHEN a Consumer Author lists the addressed Disk's Root Boundary, THE Filesystem Surface SHALL return one Directory Entry per Node the Root Boundary directly contains.
8. IF a recursive listing reaches a Node whose link target is a Directory that listing has already reported a Directory Entry for, THEN THE Filesystem Surface SHALL return no further Directory Entry for the Nodes that Directory contains.
9. IF a Consumer Author lists a Contained Path a File exists at, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming that Contained Path's Node Kind.
10. WHEN a Consumer Author lists a Directory containing no Node, THE Filesystem Surface SHALL return a Listing Page carrying no Directory Entry and no Continuation Reference.
11. THE Filesystem Surface SHALL return each Listing Page's Directory Entries in one order across two listings of a Directory whose contained Nodes have not changed.

### Requirement 8: Node Metadata is reported from the Node, and a Content Fingerprint makes a write conditional

**User Story:** As a Consumer Author writing a File another writer may have changed since I read it, I want the write to be refused when the File has changed, so that I do not silently discard the other writer's bytes.

#### Acceptance Criteria

1. WHEN a Consumer Author requests Node Metadata for a File, THE Filesystem Surface SHALL report that File's byte length.
2. WHEN a Consumer Author requests Node Metadata for a Node, THE Filesystem Surface SHALL report that Node's Node Kind.
3. WHEN a Consumer Author requests Node Metadata for a Node, THE Filesystem Surface SHALL report that Node's last-modification instant.
4. WHEN a Consumer Author requests Node Metadata for a File, THE Filesystem Surface SHALL report that File's Content Fingerprint.
5. WHEN a Consumer Author requests Node Metadata for one File twice with no write to that File between the two requests, THE Filesystem Surface SHALL report two equal Content Fingerprints.
6. WHERE a Consumer Author supplies a Content Fingerprint with a write, IF the Content Fingerprint the Filesystem Surface reports for the target Contained Path is not equal to the supplied Content Fingerprint, THEN THE Filesystem Surface SHALL reject the write with a diagnostic naming the supplied Node Path.
7. WHERE a Consumer Author supplies a Content Fingerprint with a write, WHEN the Content Fingerprint the Filesystem Surface reports for the target Contained Path equals the supplied Content Fingerprint, THE Filesystem Surface SHALL record the supplied Byte Payload as that Node's bytes.
8. WHEN a Consumer Author requests Node Metadata for a Contained Path no Node exists at, THE Filesystem Surface SHALL report an Absence Outcome.
9. THE Filesystem Surface SHALL report each Write Outcome carrying the Content Fingerprint that write recorded.
10. WHEN a Consumer Author requests Node Metadata for a Directory, THE Filesystem Surface SHALL report that Node Metadata carrying no byte length.

### Requirement 9: A Temporary Access Reference expires, or the Driver reports that it offers none

**User Story:** As a Consumer Author handing a browser a reference to one File, I want a reference that stops working at a stated instant or a refusal I can see, so that I do not hand out a permanent one believing it expires.

#### Acceptance Criteria

1. WHERE the selected Disk's Capability Report records the Temporary Access Reference operation, WHEN a Consumer Author requests a Temporary Access Reference for a File with an expiry instant, THE Filesystem Surface SHALL return a Temporary Access Reference that the selected Disk's Driver refuses after that expiry instant.
2. IF the selected Disk's Capability Report records no Temporary Access Reference operation and a Consumer Author requests a Temporary Access Reference, THEN THE Filesystem Surface SHALL reject the request with a diagnostic naming the selected Key.
3. THE Filesystem Surface SHALL report a Capability Report for the selected Disk naming each optional operation of the Filesystem Port Type that Disk's Driver performs.
4. IF a Consumer Author requests a Temporary Access Reference whose expiry instant is not later than the instant the Clock reports, THEN THE Filesystem Surface SHALL reject the request with a diagnostic naming the supplied expiry instant.
5. THE Filesystem Surface SHALL return each Temporary Access Reference recording no address of the host running the Filesystem Package outside the addressed Disk's Root Boundary.
6. THE Local Driver SHALL record no Temporary Access Reference operation in its Capability Report.
7. THE Memory Driver SHALL record no Temporary Access Reference operation in its Capability Report.
8. WHERE the selected Disk's Capability Report records the Temporary Access Reference operation, WHEN a Consumer Author requests a Temporary Access Reference for a Contained Path no Node exists at, THE Filesystem Surface SHALL report an Absence Outcome.
9. IF a Consumer Author requests an optional operation the selected Disk's Capability Report does not record, THEN THE Filesystem Surface SHALL reject the request with a Failure Identity distinct from the Absence Outcome's.

### Requirement 10: A Disk is selected by Key, configured by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want each Disk to carry its own Root Boundary and its own Driver Configuration under its own Key, so that two Disks on one Driver are two Disks rather than one shared by accident.

Spec 013 criteria 7.1–7.7 fix the vocabulary these criteria use; spec 014 Requirement 6 is the worked instance of the same structure. Neither is restated here.

#### Acceptance Criteria

1. THE Filesystem Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Filesystem Port Type.
2. THE Filesystem Package SHALL declare the Filesystem Port Type within the Filesystem Package.
3. THE Filesystem Package SHALL name the Filesystem Port Type `Filesystem`.
4. THE Filesystem Package SHALL place each Driver the Filesystem Package ships in a directory named `drivers`.
5. THE Filesystem Package SHALL record one Key Entry for the Local Driver and one Key Entry for the Memory Driver in that Keyed Provider Definition's Key Table.
6. THE Filesystem Package SHALL record the Local Driver's Key as the Default Key.
7. WHERE two Keys of the Key Table record one Driver and two Driver Configurations that are not equal, THE Filesystem Surface SHALL apply each of those two Keys' own Driver Configuration to that Key's Disk.
8. WHERE two Keys of the Key Table record one Driver and two Root Boundaries that are not equal, WHEN a Consumer Author writes a File through one of those two Keys, THE Filesystem Surface SHALL report an Absence Outcome for that File's Node Path through the other of those two Keys.
9. IF a Key Entry for the Local Driver records no Root Boundary, THEN THE Host SHALL reject the Host construction with a diagnostic naming that Key.
10. IF a Key Entry records a Driver Configuration value the named Driver does not admit, THEN THE Host SHALL reject the Host construction with a diagnostic naming that Key and that value.
11. THE Filesystem Package's root entry point SHALL publish the Filesystem Port Type, the Keyed Token, the published types and the errors.
12. IF the Filesystem Package's root entry point registers an implementation of the Filesystem Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
13. WHERE a Composition Author contributes a Key Entry for the Filesystem Package's Keyed Token from a second module, THE Filesystem Package SHALL select that Key Entry's Driver for that Key.
14. IF the Filesystem Package publishes a class that a Driver the Filesystem Package ships does not extend, THEN THE Workspace Quality Gate SHALL report a failure naming that class.
15. IF a module within the Filesystem Package imports from a package under the `@nestjs` scope, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
16. WHERE a Driver requires a credential, THE Filesystem Package SHALL obtain that credential from the Secret Source.
17. IF a module, test, fixture or example within the Filesystem Package records a credential value, THEN THE Workspace Quality Gate SHALL report a failure naming that file.
18. IF a criterion of the Filesystem Port Type's published documentation names one storage backend, THEN THE Reviewer SHALL report a finding naming that documentation.

### Requirement 11: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, so that a member with no entry in the authoritative member list is still a conforming member.

#### Acceptance Criteria

1. THE Filesystem Package SHALL satisfy each criterion of spec 014 Requirement 10, with the Filesystem Package as the subject of each criterion.
2. THE Filesystem Package SHALL record in its `AGENTS.md` the boundary between the Filesystem Package's path-addressed Node space and the object storage ADR-0007 assigns to a `storage` member.
3. IF a module within the Filesystem Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
4. IF the Filesystem Package's manifest declares a dependency under the `@nestjs` scope, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
5. THE Filesystem Package SHALL record in its `AGENTS.md` that a Driver for a remote backend is added as a Key Contribution rather than as a change to the Filesystem Port Type.
6. THE Filesystem Package SHALL record in its `AGENTS.md` the word required by spec 013 criterion 7.1 and the Port Type name required by criterion 10.3.

## Non-Functional Requirements

### Requirement 12: Verification, determinism, containment proof and dependency cost

**User Story:** As a Reviewer, I want the containment and atomicity behaviour proved by a suite that starts nothing and leaves nothing behind, so that a green run means what it says on the one property the whole member rests on.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Filesystem Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Filesystem Package SHALL declare no external runtime dependency.
3. WHEN a maintainer runs the Filesystem Package's test task, THE Filesystem Package's tests SHALL complete without a process other than the test runner.
4. THE Filesystem Package's tests SHALL submit at least one Node Path per form named in criteria 1.2, 1.3, 1.5, 1.7 and 1.8, and SHALL assert the rejection each of those criteria requires.
5. WHEN a maintainer runs the Filesystem Package's test task, THE Filesystem Package's tests SHALL remove each Node those tests recorded outside the Memory Driver.
6. THE Filesystem Package SHALL obtain the current instant from the Clock.
7. THE Filesystem Package's tests SHALL assert criterion 4.2 by observing a Contained Path while a write to that Contained Path is incomplete.
8. THE Filesystem Package SHALL publish a type-level assertion that a Read Result reporting a Failure Outcome carries no Byte Payload.
9. THE Filesystem Package SHALL publish a type-level assertion that a request for a Temporary Access Reference requires an expiry instant.
10. THE Filesystem Package's tests SHALL assert each criterion of Requirements 1 through 9 against the Local Driver and against the Memory Driver, except for criteria 6.10, 9.6 and 9.7, which name one Driver each.
11. THE Filesystem Package SHALL record the Maximum Buffered Read Size, the Read Chunk Size and the Listing Page Size each Driver applies when a Key Entry records none.

## Assumptions

Recorded in place of questions, for correction in one pass.

1. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** Requirement 10 in full depends on them. Four further criteria depend on them only for where a value comes from: criteria 2.2 and 2.3 read the Maximum Buffered Read Size and the Read Chunk Size from a Disk's Driver Configuration, criterion 7.5 reads the Listing Page Size, and criterion 1.1 reads the Root Boundary. Requirements 3 through 9 and Requirements 11 and 12 constrain the Filesystem Port Type and the two Drivers, which are ordinary TypeScript and buildable today. The practical consequence is spec 014's and spec 018's: the task plan orders the keyed work last, and the member reaches a green `typecheck` before it. If spec 013's Key Entry shape moves, Requirement 10 and the four criteria named here move with it and nothing else does.

2. **ADR-0007 names no `filesystem` member, and this spec proceeds as its own member anyway.** ADR-0007's Wave 2 names `storage` — "Object storage" — and `os-package-roadmap.mdx:208` records `filesystem` as unlisted there while listing it among the members that extend the removed base class. Three readings are available: `filesystem` is a member ADR-0007 omits; `filesystem` is what ADR-0007 means by `storage`; or `filesystem` is a directory inside `storage`. This spec takes the first, because the Out of scope boundary shows the two capabilities have different identity models, different mutation models and different operation sets — a path versus an opaque key, an edit versus a replacement, an append versus no append — and one member holding both would publish a Port Type with half its operations refused on any given Key. **Whether ADR-0007 is amended to add `filesystem` is a repository decision, not this spec's**, and it is the one open question that blocks creating the directory.

3. **The Port Type is `Filesystem`.** ADR-0038 Amendment 1 and spec 013 criteria 7.6–7.7 require the capability word and reject both `IFilesystemDriver` and `FilesystemDriver`; criterion 10.3 records the resulting name so the criterion has one checkable answer rather than a rule to re-derive.

4. **A Node Path is relative to the Root Boundary, and an absolute Node Path is refused rather than reinterpreted.** Criterion 1.3 rejects it. The alternative — silently treating `/etc/passwd` as `<root>/etc/passwd`, which `path.join` does — is a reinterpretation the caller did not ask for, and the caller who wrote an absolute path meant something this Disk cannot do. A refusal says so; a reinterpretation writes somewhere surprising and succeeds.

5. **A parent-directory segment that stays inside the Root Boundary is accepted.** Criterion 1.4 admits `a/b/../c`. Rejecting every `..` would be simpler to implement and would reject legitimate paths a caller composed correctly; the property that matters is where the path _resolves_, which is criterion 1.2.

6. **Containment is checked after resolution, including link targets, and the design owes the ordering.** Criterion 1.5 is separate from criterion 1.2 because a check performed on the string alone passes every `../` test and fails on a link. The order — resolve, then follow, then compare against the Root Boundary — is an implementation property and therefore design's, but it is the one the Correctness Properties must pin, which is why the Intake names it.

7. **A Byte Payload is the primary unit and text is a decoding over it.** Criterion 2.6 requires binary round-tripping and criterion 2.7 makes text an optional decoding. The reference made text primary, which is defect 13: a JPEG read as UTF-8 returns a plausible string. Reversing the default costs a caller of text one named encoding per call and costs a caller of bytes nothing.

8. **The default Maximum Buffered Read Size, Read Chunk Size and Listing Page Size are deferred to design.** Criterion 12.11 requires each default to exist and to be recorded; no criterion names a number. The reference offers no precedent because it has no ceiling, no chunking and no paging at all.

9. **A single-File write is required to be whole-or-nothing; a recursive Directory removal is not.** Criteria 4.2 and 4.3 require the first, which every backend this port admits can provide. Criteria 6.4 and 6.7 deliberately do not require the second: no backend offers an atomic recursive delete, so requiring one would be a requirement no Driver can satisfy, and an unsatisfiable criterion is how a suite starts asserting something weaker under the same name. What Requirement 6 requires instead is that a partial removal be _reported_ — the count removed and the Node Path it failed at — which is the recoverable answer and is exactly what the reference's `force: true` destroys.

10. **A Content Fingerprint is not required to be a cryptographic digest.** Criterion 8.5 requires stability across two reads of an unchanged File and criterion 8.6 requires a changed File to refuse a conditional write; neither names an algorithm, because naming one would be the solution-free rule's violation and because a backend that already publishes an entity tag should be free to use it. The design owes the choice and owes the argument that two different byte sequences do not collide often enough for criterion 8.6 to be load-bearing.

11. **The Memory Driver and the Local Driver share one path model and one Failure Identity set.** Criteria 1.9, 3.12 and 12.10 make this explicit because the reference's two drivers disagreed about both, and a test suite written against one then passes while the other is wrong — defects 3, 14 and 25.

12. **A Directory exists in the Memory Driver as a Node, not as an inference from a File's key.** Criteria 6.10 and 6.1 require it. The reference's no-op `makeDirectory` means an empty Directory cannot exist there, so a test asserting Requirement 6 against the Memory Driver would have to assert something different from the same test against the Local Driver.

13. **`exists` is replaced by an existence check that reports the Node Kind.** Criterion 3.5 is an operation-shape change from the reference, where `exists` answered `true` for a Directory under documentation saying "file". Two callers wanted two different questions and the reference answered a third.

14. **Two rules this task's framing names as `.agents/rules/*` are absent from this repository, and no criterion cites them.** `not-built-yet.md` and `module-boundary.md` are operator-level globals governing a different repository; `os-package-roadmap.mdx:317-324` records that and records that "no storage SDK" was deliberately removed from this repository's plan on that basis. The two places it matters are stated as this spec's own decisions: **the `@nestjs` exclusion** (criteria 10.15 and 11.4) rests on `pnpm-workspace.yaml` declaring no `@nestjs` catalog entry, so the import could only arrive with an invented catalog entry for a single consumer, against `.agents/rules/versions.md`; and **a storage SDK is not prohibited at all** — an S3, R2 or GCS Driver is Out of scope with a revival trigger, addable as one Key Entry. CLAUDE.md's "a rule with a wrong claim is worse than no rule" is why this is recorded rather than the citation quietly copied from spec 014, which does cite `.agents/rules/module-boundary.md` and whose citation does not resolve.

15. **Concurrency in criterion 4.2 includes two operating-system processes on one Local Disk, not only two tasks in one event loop.** A Local Disk's Root Boundary is a directory another process can open, which is unlike the Memory Driver and unlike spec 014's Memory Driver. This widens what criterion 4.2 obliges and is stated here because the design's answer for the Local Driver must survive a reader in another process, not only a reader in another task.

16. **"Disk" is retained from the reference as the name for one configured instance**, and is spec 013's Keyed Instance for this capability. The word is well understood, appears in every configuration a reader may have seen, and does not collide with anything in spec 013's vocabulary.

17. **Criterion 10.18's subject is the Reviewer rather than the Workspace Quality Gate.** A backend name in prose documentation is not mechanically detectable the way an import or a literal is, so stating it as a gate criterion would be stating a check nobody can implement. It is a review obligation, and criterion 11.5's `AGENTS.md` entry is what makes the obligation discoverable by the next Reviewer.

18. **The Filesystem Surface and the Filesystem Port Type are two Glossary terms and the criteria use them deliberately.** Operation behaviour is required of the Filesystem Surface; naming, placement and publication are required of the Filesystem Package; the Filesystem Port Type is the thing named and declared. Where a criterion could have been written against either, it is written against the Filesystem Surface, because that is the subject a test can call.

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

**Solution-free, where a name is the externally fixed contract.** Criterion 10.4 requires the directory name `drivers`, criterion 10.3 requires the type name `Filesystem`, and criteria 10.15 and 11.4 name the `@nestjs` scope. In each case the name _is_ the contract rather than a choice this document makes: spec 013 criterion 7.5 fixes `drivers` across the member family, ADR-0038 Amendment 1 fixes the Port Type naming rule, and the `@nestjs` exclusion rests on this repository's own catalog, per Assumption 14. Spec 013 sets this precedent and specs 014 and 018 follow it.

**No backend is named in any criterion.** This is the rule that makes the Out of scope revival trigger true rather than aspirational: `Filesystem`, `Local Driver` and `Memory Driver` are the only implementation-shaped names below, and the first is the capability while the other two are Drivers this package ships and names in its own Key Table. No criterion of Requirements 1 through 9 names a storage product, a protocol or a service, so a Driver added later changes a Key Table and nothing else.

### Worked examples

| Defect           | Rejected                                                                                            | Accepted                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vague            | The system shall quickly process requests                                                           | WHEN a request is received, THE System SHALL process it within 200ms                                                                                                  |
| Vague            | The interface shall be user-friendly                                                                | WHEN a validation error occurs, THE Console SHALL display the failing field name and the correction required                                                          |
| Passive          | Records shall be archived nightly                                                                   | WHILE the archive window is open, THE Archiver SHALL move records older than 90 days to cold storage                                                                  |
| Pronoun          | WHEN the job finishes, THE Runner SHALL notify it                                                   | WHEN a job finishes, THE Runner SHALL publish a `job.completed` event to the Notification Service                                                                     |
| Escape clause    | THE System SHALL retry the payment where possible                                                   | IF a payment attempt returns a retryable error, THEN THE Payment Service SHALL retry the attempt up to 3 times with exponential backoff                               |
| Absolute         | THE System SHALL never lose a message                                                               | IF the broker acknowledgement is not received within 5s, THEN THE Publisher SHALL re-enqueue the message with the same idempotency key                                |
| Compound         | WHEN a user signs up, THE System SHALL create an account and send a welcome email and start a trial | Three criteria, one per behaviour                                                                                                                                     |
| Solution-bearing | THE Filesystem SHALL write each Node to Encore object storage                                       | WHEN a Consumer Author writes a Byte Payload to a Contained Path no Node exists at, THE Filesystem Surface SHALL record a File whose bytes equal that Byte Payload    |
| Negative         | THE Filesystem Surface SHALL NOT accept a path containing `..`                                      | IF a supplied Node Path is an Escaping Path, THEN THE Filesystem Surface SHALL reject the operation with a diagnostic naming the supplied Node Path and the operation |
| Clause order     | WHEN a reference is requested, WHERE the Driver supports it, THE Filesystem Surface SHALL …         | WHERE the selected Disk's Capability Report records the Temporary Access Reference operation, WHEN a Consumer Author requests a Temporary Access Reference …          |
