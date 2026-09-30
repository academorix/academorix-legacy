---
title: Concurrent sessions
description: "When more than one agent session shares a clone: a destructive command must check its own preconditions, and you establish whose change something is — from evidence — before acting on it."
always: true
applies_to: []
manual: false
---

# Concurrent sessions

More than one agent session can be working in this clone at the same time. Neither session
sees the other's edits as they happen, and the working tree is the only thing they share.
Both rules below come from incidents in this repository.

## A precondition that lives in prose is not a precondition

A session verified a `git filter-repo` history rewrite, correctly stated that a clean
working tree was required, and handed over a runnable command with that requirement written
in prose above it. The command ran on a dirty tree. Every uncommitted tracked edit was reset
to HEAD, unrecoverably: `git fsck --dangling` found nothing, because modified-but-never-staged
content had never been a git object at all.

This is the same failure class as a gate that exists only as a comment. Prose above a
command is documentation; it does not run.

- If a command has a precondition, **the command checks it and refuses**, or the
  precondition does not exist. `git status --porcelain` returning anything non-empty is an
  abort, not a note to the reader.
- Commands that reset, clean, rewrite history, force-push or delete are the ones this
  applies to hardest, because their failure mode is loss rather than an error.
- "The user will read the warning first" is not a check. Neither is "I said it twice".
- Never hand over a destructive command and its precondition as two separate things — one
  for the machine and one for the human. Ship one thing that enforces both.

## Establish whose change it is before acting on it

Two incidents, one generalisation.

A session ran `git add` broadly and swept 471 lines of another session's authorship into a
commit whose message described entirely different work. It had started guarding shared files
partway through, per file, after being burned on each — and a discipline re-derived per file
is one you skip on the file you were not burned on.

A separate session reported "you deleted `services/encore.app`" on inference alone. Neither
session had touched it. The fix it proposed was to remove that file's entry from
`REQUIRED_ROOT_FILES` — making a gate pass by deleting what it checks, which the
`failure-loop` rule forbids outright.

- Stage explicitly. Name paths you produced. `git add -A`, `git add .` and `git commit -a`
  are how another session's work enters your commit.
- **A directory argument to `git add` is not an explicit path.** `git add tools/scaffold/`
  is a glob resolving against a tree someone else may be editing, and it swept 196 of
  another session's renames into a commit about placeholder substitution. Name files, or
  accept that you are staging whatever is currently there.
- **The index is shared too, and naming paths is not enough.** A `git add` naming five
  explicit paths produced a 201-file staged set, because another session had already
  added to the index and staging is process-global. `git diff --cached --stat` before
  every commit is what catches this; nothing else in the workflow does. The same
  incident is why the check this rule anticipates must run at **pre-commit against the
  index** rather than at `git add` time — the offending entry is added by a process that
  is not the one committing, so a hook intercepting your own `git add` never sees it.
- Before you write a sentence about who changed something, get evidence — `git status`,
  `git diff`, `git log`, the file itself. An unexplained change is a question, not a
  conclusion, and least of all a conclusion about the human.
- Read a commit's diff against its own message before committing. Content that does not
  belong to the message does not belong in the commit.
- A gate failing because something it checks has vanished is a signal about the working
  tree, never an invitation to shrink the gate.

## Provenance is what a repository cannot reconstruct

The same edit can be correct or forbidden depending only on whether a decision preceded it,
and nothing in the diff shows which. Dropping the `REQUIRED_ROOT_FILES` entry was forbidden
while the file had vanished unexplained; it became correct the moment a human decided the
file was unwanted. Identical bytes, opposite verdicts.

So the thing to record is not what changed — git has that — but who decided it and when.
Say it in the commit message, the PR, or the report. After the fact it is unrecoverable.

## This rule is the interim; the check is the end state

Awareness does not survive a long session; enforcement does. A pre-commit check for the
second rule is being prototyped. Its predicate is deliberately not "did another session
touch this file", which is unknowable, but "did I produce the content I am about to stage",
which is knowable: per-session blob hashes recorded on tool use and compared at commit time.

When that check lands, it — not this rule — is what stops the mistake. Until then this rule
stands in for it. Do not treat the rule as the permanent answer, and do not weaken the check
when it starts failing.
