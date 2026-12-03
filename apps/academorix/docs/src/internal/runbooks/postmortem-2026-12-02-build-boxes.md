# Postmortem: Academorix build boxes down, 2 Dec 2026 (AWS account suspended)

The repository copy of the postmortem on ACA-3149 (label `incident`). It follows
`apps/academorix/docs/src/internal/runbooks/postmortem-template.md`. The Linear issue is the record people tick; this
page keeps the facts and the lessons next to the runbooks they changed. When the two differ, the Linear issue wins.

No account ids, secret values or personal data on this page. People appear by role only.

---

**Product:** Academorix (build infrastructure). **Annex:** `incident-annex-academorix.md`.
**Severity:** SEV2 (`incident-standard.md` section 2). Only the build line was affected: the build boxes, the test
box and the CI runner. No academy, family or staff member was affected.
**Status:** mitigated at about 17:00Z on 2 Dec 2026 (boxes rebuilt in another account). Open until every action
below is ticked and the suspension reason is known.
**Lead:** the CTO session. **Fixers:** the release session, the owner. **Comms:** the CTO session (FIG-88, the
decision log).
**Privacy track:** no. No personal data was on the boxes beyond fake fixtures; nothing was exposed.

## Summary

At about 14:50Z on 2 Dec 2026 the AWS account that held build box 1, build box 2 and the CI runner was suspended.
All three went offline and the account's API keys stopped working. Production was not affected: it was not hosted in
that account (it was already down on Google Cloud since 30 Nov, ACA-2933). The boxes were rebuilt in a second AWS
account from the off-box hub bundle, and lanes resumed at about 17:00Z. About two hours of build and test time and
some box-2-only work were lost.

## Timeline (UTC)

- **2 Dec, ~14:50:** box 2 drops off the tailnet (a lane notices), then box 1. The account's API key answers
  `InvalidClientTokenId`.
- **~15:05:** the CTO session holds all work: no retries, relaunches or train actions.
- **~15:40:** the owner confirms the account is suspended. The incident is logged on FIG-88.
- **~16:10:** the owner says "go A now". A rebuild starts in the second account (eu-west-1): restore the hub from the
  off-box hub bundle, a new tailnet node, the toolchain.
- **During the restore:** the box-2 backup is found empty (0 bytes) and the box-1 state tarball truncated. The hub
  bundle is good.
- **~17:00:** box 1 is back (fast gate green on `f6672d3da5`); box 2 and the test box are online. Lanes resume.
- **~17:00 onwards:** the Encore daemon on the new box deadlocks on its flock; it is moved to a systemd unit.
- **~18:20:** five more test boxes are up in other regions of the second account.
- **~19:10:** ACA-3149 opened with this postmortem's first draft.
- **By ~19:18:** the release session has published the box tooling and started the first ref harvest (see Actions).
- **Open:** the account-health watch, and the suspension reason from AWS.

## Impact

- **Did not work:** every lane build, gate, train and test suite, for about two hours (14:50Z to about 17:00Z).
- **Kept working:** the hub content (restored from the off-box bundle), Linear, GitHub, and everything outside that
  AWS account. No customer-facing service ran in it.
- **Knock-on:** trains and lands paused; box-2-only work had to be rebuilt (ACA-3101 slot 6, ACA-2589 m1 and
  ACA-2887 m2), and three in-flight lanes were lost.
- **Data:** no production or customer data lost. Lost: box-2 commits that had not yet been bundled to the hub, and
  box-1 lane state newer than the last good tarball.

## Root cause

All build infrastructure (both boxes, their snapshots and images, and the CI runner) lived in one AWS account. When
that account was suspended, nothing outside it could bring the boxes or their disks back.

## Contributing factors

- **Backups were checked by size only.** The check reported "verified" for a 0-byte box-2 backup and a truncated
  box-1 state tarball. Both were found only during the restore.
- **No account-health watch.** The hourly billing watch covered Google Cloud only. Nothing checked the AWS accounts'
  API health, so the first sign was a box dropping off the tailnet.
- **Box-2 tips reached the hub only daily.** Work that lived only on box 2 was lost with it.
- **The box set-up lived on the boxes.** `/opt/box` (bootstrap, runner, train scripts) had no copy outside the
  account, so the rebuild re-created it by hand.

## What went well

- The hold at ~15:05 stopped retries and relaunches that could have made the account review worse.
- The off-box hub bundle was good, so the hub came back complete.
- The owner's "go A now" decision came within 30 minutes of the confirmation, and box 1 was back about 50 minutes
  later.
- More test boxes came up the same evening, in several regions, which spread the load afterwards.

## What went badly

- Two of three backups were unusable, and nobody knew until they were needed.
- The detection came from a lane, not from an alert.
- The Encore daemon deadlocked on the new box and cost extra time.

## Actions

Each action has an owner and a Linear id. Tick it on ACA-3149 when it is done.

- [x] **Release session:** backups check content (`gzip -t`, `git bundle verify`), fail on empty files, and leave out
      `state/deploy` (ACA-3149).
- [x] **Release session:** the Encore daemon runs as a systemd unit (ACA-3149).
- [ ] **Release session:** a ref harvest every 2–3 hours: each box's branches that are not on development are
      bundled, verified on box 1 and fetched into the hub under `refs/backup/<host>/…` (fast-forward only), then the
      verified S3 backup runs. Tick it when the timer is live after a verified first run (ACA-3149).
- [x] **Release session:** the box tooling is kept outside the boxes, on the orphan branch `box-tooling`
      (`03467b30d8`; values replaced by `<set-on-box>`; gitleaks clean). This replaces "box images in a second
      account" (CTO plan, ACA-3149 comment of 2 Dec).
- [ ] **CTO session:** the hourly status checks every AWS account's API health (`sts get-caller-identity`) and every
      box's tailnet state; a failure is a SEV2 alert. **Check:** needs its own Linear issue.
- [ ] **Owner, decision:** get the suspended account reinstated with AWS and record the suspension reason on
      ACA-3149. **Check:** needs its own Linear issue.

## Lessons for the runbooks

- A backup is verified only when its **content** is checked (`gzip -t`, `git bundle verify`, a non-zero size), never
  by its byte count alone.
- Anything that exists only on a box is at risk: bundle box tips to the hub every 2–3 hours, and keep the box tooling
  in git.
- One account is one failure: the build line must be rebuildable from git and the off-box bundle alone, in any
  account the owner names.
- On a box-wide outage, hold first: no retries, relaunches or stop/start while an account is blocked or under review
  (`academorix-guardrails`, section 6).

## Follow-up review

**Date:** 16 Dec 2026 (two weeks after the postmortem). **Who:** the CTO session, the release session and the owner.
Check that each action is done or has a new date, that the ref harvest has run on time since it went live, and that
a restore from the latest backup set works. Record the outcome as a comment on ACA-3149.
