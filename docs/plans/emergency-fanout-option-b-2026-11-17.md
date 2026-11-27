# Emergency fan-out, option (b): batched delivery in platform/notifications (17 Nov 2026)

Lane platform-foundations owns option (b) (build-box, 17 Nov night). Option (a) is encore-gen's
(`c0c0b70af`, a smaller first synchronous chunk in care/safety). (b) is its own HIGH RISK pull
request and lands only after (a)'s check has passed and the lead says so.

**This copy is the PORT onto `base-2026-11-17`** (branch `pf/30-fanout-option-b-port`, 18 Nov): the
base still has `emitIntents` hand-written in `api.ts` (the lane's branch moved it to `endpoints.ts`
with the notifications conversion, which waits for go-live). The port carries only (b): `fanout.ts`,
`batch-reads.ts`, the `core.ts` changes of the commits below (without the lane's lint commit), the
two tests and the snapshot, the `AGENTS.md` paragraph, and `emitIntents` in `api.ts` calling
`deliverIntents`. The commit ids below are the lane branch's.

Commits of (b), nothing else mixed in: `0ae6d87c7` (batched `emitIntents`), `1fd75c888` (inventory
and measures: notifications line numbers only), `cc63b0313` (check BLOCK 190549 and its three
WARNs), `0a2567974` (these targets, committed before the run), and the load test with the
measured numbers.

## Condition 3: today's lines that keep an emergency alert visible (quoted before any change; none changed)

The decision per person is the domain's `shouldDeliver`, unchanged by (b)
(`git diff 090d6af9b HEAD -- packages/academorix/domain` is empty). The batched path calls the same
function with the same inputs (`services/platform/notifications/fanout.ts:226-235`), as the
one-by-one path did (`services/platform/notifications/core.ts:337-351` at `090d6af9b`).

- The alert is a safeguarding intent: `packages/academorix/domain/src/safety/intents.ts:255`
  `notificationIntent("safeguarding", "emergency_alert", {`, with the dedupe key
  `emergency_alert:${input.broadcastId}:${recipientUserId}` (line 256) and `athleteId: null` (line 258).
- Safeguarding is a mandatory category: `packages/academorix/domain/src/notifications.ts:122-125`
  `safeguarding: { label: "Safeguarding", ..., mandatory: true,`, read by `isMandatory` at `notifications.ts:712-713`
  `if (CATEGORY_INFO[intent.category].mandatory) return true;`.
- A mute does not hide it on in-app, push or email: `notifications.ts:839`
  `MANDATORY_CHANNELS = ["in_app", "push", "email"]`, `notifications.ts:1127`
  `const forced = mandatory && MANDATORY_CHANNELS.includes(channel);`, `notifications.ts:1134`
  `if (!enabled && !forced) { return { ..., reason: child?.paused ? "child_paused" : "muted" }`.
- A paused child does not hide it: the alert carries `athleteId: null` (intents.ts above), so
  `notifications.ts:1099` `const child = intent.athleteId ? prefs.children[intent.athleteId] : undefined;` is undefined.
- Quiet hours do not hold it: `notifications.ts:1173-1175` "Quiet hours hold back only what the member may turn off: a
  mandatory kind always goes through" `if (quiet && !mandatory) {`; the academy's quiet-hours switch governs only the
  account / billing kinds (`notifications.ts:1145-1148`, `quietHoursGoverned`).
- A digest does not fold it: `notifications.ts:1161` `!mandatory &&` guards the digest branch.
- Marketing consent is never asked for it: `notifications.ts:1114`
  `if (intent.category === "marketing" && !ctx.marketingConsent?.[channel])`; the consent is read only for marketing
  (`core.ts:344-347` at `090d6af9b`, `fanout.ts:231` now).
- What can still skip a channel, today and in (b) alike: the academy has no such channel
  (`notifications.ts:1107`, `channel_unavailable`), push with no live device (`notifications.ts:1116`,
  `no_push_permission`), a sandbox academy's non-staff (`notifications.ts:1105`, in-app only). The inbox row
  (in_app) is written in every case.
- A guardian of two athletes gets one alert: the dedupe key is per broadcast and recipient (intents.ts above), and the
  insert keeps `ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) DO NOTHING` (one-by-one: `core.ts` at
  `090d6af9b`; batched: one set insert per chunk, the first row wins inside a statement).

## Run 2 targets, written before run 2 (condition 4)

Measured through care/safety's own send where it can be, otherwise through `emitIntents` 500 per call as in run 1.

| Measure | 500 recipients | 5,000 recipients |
| --- | --- | --- |
| Time to the first recipient (first inbox row written) | 3 s or less | 3 s or less |
| Time to the last recipient (last call returned, every send dispatched) | 15 s or less | 150 s or less |
| The coach's request time (`sendEmergencyBroadcast` answered) | 20 s or less | 20 s or less (only the first chunk is synchronous) |

Same conditions as run 1: box load average 8 or less, recorded with every number; fake recipients, no provider call.

## Target, written before the load run

"Time to last recipient": from the first `emitIntents` call until the last one returns. The inbox
row of every recipient is written and every send of the request has been dispatched by then.
Intents are `safeguarding` / `emergency_alert`, sent 500 per call one after another, as care/safety
hands them off (`INTENTS_PER_HANDOFF`). Only the notifications side is timed: care/safety's job
spacing between chunks is not counted.

| Recipients | Target, time to last recipient |
| --- | --- |
| 500 (one call) | 15 s or less |
| 5,000 (ten calls of 500) | 150 s or less |

The targets hold at a box load average of 8 or less (`uptime`), and every number is recorded with
the load it was measured at. The fixture recipients have no address and no device, so the sends
end without a provider call (fake providers only, nothing real is sent). The provider calls of a
real academy come on top. The test fails above the target.

Reference (before (b), from encore-gen's P1 report and this lane's baseline): 500 recipients took
73 to 134 s, and 5,000 recipients about 12 to 22 minutes.

## Measured

Run 1, `FANOUT_LOAD=1 lane-test platform/notifications fanout-load` at `cc63b0313` with the
`DISPATCH_GROUP` of 3, 19:27 to 19:29 box clock. The load average was 14 just before the run and
5.2 at its end (5-minute average 6.2), so the start of the run was above the target's condition.

| Recipients | Target | Measured, time to last recipient | Per call of 500 (s) |
| --- | --- | --- | --- |
| 500 | 15 s | **11.2 s** (pass) | 11.2 |
| 5,000 | 150 s | **112.4 s** (pass) | 10.7, 10.8, 9.5, 9.3, 8.8, 12.6, 10.1, 10.5, 15.2, 14.9 |

Compared with before (b): 500 recipients from 73 to 134 s down to 11 s; 5,000 from about 12 to 22
minutes down to under 2 minutes. With the `DISPATCH_GROUP` of 25 (`0ae6d87c7`, load about 4), a
call of 500 took 3.1 to 4.2 s. Most of the difference to the 3 now comes from the smaller dispatch
group the check asked for (at most three people get a send twice after a failed flush). The care/safety
emergency-fanout file passes 4 of 4 with the group of 3.

Not measured here: real provider calls (email, push, SMS), care/safety's job spacing between chunks.

### Run 2 (against the run-2 targets), 20:1x box clock, tip 5add8cf87, DISPATCH_GROUP 3

`FANOUT_LOAD=1 lane-test platform/notifications fanout-load`; load average 7.9 at the start.

| Recipients | First recipient (target 3 s) | Last recipient (target) | Per call of 500 (s) | Load in the test |
| --- | --- | --- | --- | --- |
| 500 | **0.9 s** pass | **17.4 s** (15 s) **FAIL** | 17.4 | 7.4 (valid) |
| 5,000 | **0.25 s** pass | **172.1 s** (150 s) **FAIL** | 17.7, 16.0, 18.1, 15.7, 19.6, 13.7, 18.7, 17.3, 17.4, 17.8 | 13.1 (above 8: not valid either way) |

The first families see the alert in under a second (the first chunk of 100 commits before the call
ends). The last-recipient targets are missed: at 500 by 2.4 s at a valid load. The time goes to
dispatch: with `DISPATCH_GROUP` 3 (asked by check 190549 to bound repeated sends to three people
after a failed flush) a call of 500 runs about 167 dispatch transactions; with 25 (run 0, load
about 4) a call took 3.1 to 4.2 s. The targets are not changed. Options for the lead: (1) a group
of about 10 (repeat window ten people) and measure again; (2) mark each delivery `sending` before
its provider call and flush per notification outside one long transaction, so the group size no
longer decides the repeat window (a larger change in dispatch, HIGH RISK); (3) accept the numbers.
This lane recommends (2) after (a) lands, and (1) as tonight's measured step only if the lead asks.

### The coach's request time (run 2)

`lane-test care/safety emergency-fanout` at 5add8cf87, load average 15.5 at the start and 8.6 at the end
(above 8: not valid either way). `sendEmergencyBroadcast` answered in **24.3, 21.2, 18.5 and 15.3 s**
(target 20 s); its first chunk of 500 is synchronous, so its time is one call of 500 plus the send's own
work. 3 of 4 tests passed; L2 ("closing the alert stops the rest of the hand-off") failed under this load,
as check 192943 WARN 2 saw (green alone): its 20 s window is care/safety's test. A smaller first synchronous
chunk is option (a), which brings this time down independently of (b).

## Option 1 taken (18 Nov, the lane's own recommendation after new facts), run 3 targets written before run 3

Option 2 needs a new delivery status (`sending`). The domain's `DeliveryStatus` feeds the console's
delivery log, whose label table (`apps/console/src/components/dashboard/notifications/labels.tsx`)
has one entry per status, so adding one changes a console-revamp screen file. That makes option 2 a
step together with that lane, not this lane's alone. Option (a) has passed its check
(`2f505da11`, `6b2279dc7`, both HIGH RISK) but has not landed. So the lane takes option 1 now:
`DISPATCH_GROUP` 3 -> 10 (at most ten people can get a send twice after a failed flush, against one
on the old one-by-one path and three after check 190549). Option 2 stays the later step.

Also found, not changed here: a failed `startFallbackIn` (the WhatsApp fallback run's insert) aborts
the dispatch transaction, so every delivery of that group stays `queued` and is sent again by the
cron. The old one-by-one path has the same hazard for one recipient. Isolating it needs a savepoint
around the insert; it is a separate step.

Run 3 targets (unchanged from run 2): first recipient 3 s or less at 500 and 5,000; last recipient
15 s or less at 500 and 150 s or less at 5,000. Valid only at a load average of 8 or less, recorded
with every number. Fake recipients, no provider call.

### Run 3 (against the run-3 targets), 18 Nov, tip 8068d9692, DISPATCH_GROUP 10

Measured on the lane's pre-port branch (8068d9692, not an ancestor of this port's 07b-06 tip
0697ae53c), with the same fan-out code. It has not been re-run on the port: the numbers below are
the lane's, and the port's own run is still owed (`FANOUT_LOAD=1 lane-test platform/notifications
fanout-load` at the port's tip, results added here).

`FANOUT_LOAD=1 lane-test platform/notifications fanout-load`; load average 5.8 at the start, 3.5 at
the end. `lane-test platform/notifications fanout-rows` 6 of 6 just before (rows unchanged).

| Recipients | First recipient (target 3 s) | Last recipient (target) | Per call of 500 (s) | Load in the test |
| --- | --- | --- | --- | --- |
| 500 | **1.0 s** pass | **4.9 s** (15 s) pass | 4.9 | 5.1 (valid) |
| 5,000 | **0.2 s** pass | **29.8 s** (150 s) pass | 3.6, 2.2, 3.5, 4.2, 3.1, 3.5, 2.0, 2.7, 2.6, 2.4 | 3.5 (valid) |

Every target is met at a valid load. Before (b), 500 recipients took 73 to 134 s and 5,000 about 12
to 22 minutes. The coach's request time (`sendEmergencyBroadcast`, first chunk synchronous) was not
re-measured here: it is one call of the first chunk, 500 before option (a) and 50 after it, so about
5 s or less at this speed.



## Replayed onto train/batch-6b (26 Nov, ACA-1735 to ACA-1750)

The six pieces never reached a batch; they were replayed onto `train/batch-6b-2026-11-26` on
`feat/orphan-core-2026-11-26`. That base already dispatches through the sending claim (ACA-2120,
ACA-2185, ACA-1157): rows are claimed `sending` with FOR UPDATE SKIP LOCKED and each row's outcome
is committed in its own transaction. The fan-out keeps that design: a group of ten notifications
is one claim (`notification_id = ANY`), sent in the list's order, then one outcome transaction per
row. The repeat window above (ten people after a failed flush) and the `startFallbackIn` hazard no
longer apply: a failed outcome leaves its row `sending` for the reaper, never `queued`. The runs
above predate this dispatch; a `FANOUT_LOAD=1` run on the replay branch is owed before the
numbers are quoted for it.
