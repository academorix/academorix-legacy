# DPIA note: stylised player avatars (row 12.25)

Status: **draft, needs owner sign-off before any real provider is wired.** Today only the
contract and a local fake exist (`packages/academorix/domain/src/avatars.ts`); the
development service runs the pipeline against that fake (`services/coaching/development/api-avatars.ts`:
consent check, stylised-only check, two private file slots, deletion on consent withdrawal).

## Processing

| Item | Answer |
| --- | --- |
| Purpose | A stylised full-body figure of the athlete for card art, board tokens, replay figures and the mobile profile |
| Data in | One photo the guardian (or adult athlete) already consented to (photo consent, row 7.8) |
| Data out | A rigged GLB model and a transparent PNG render, stored as two private `file` slots |
| Subjects | Athletes, mostly minors |
| Recipient | One avatar provider (Ready Player Me-class), as a processor; props use an image→3D provider (Meshy-class) and receive object photos only |
| Lawful basis | Consent of the guardian (adult athlete: their own) |

## Risks and controls

- **Likeness of a minor.** Output must be stylised; `checkAvatarResult` refuses a `photoreal`
  result for every athlete, so no age check can go stale.
- **Consent withdrawn.** `avatarWithdrawal` lists both file slots and the provider copy;
  the service deletes all three. The card falls back to a silhouette at once, because
  `cardPortrait` checks consent before it looks at any uri.
- **Provider retention.** Choose a provider that deletes the source photo after generation
  and supports deletion by id (`AvatarProvider.remove`). Record its DPA and region.
- **Exposure.** Files are private; reads go through signed URLs only. No avatar in
  notifications or analytics.

## Owner decisions still open

1. Which provider (and its data region / DPA).
2. Whether the avatar is opt-in per athlete on top of photo consent (recommended).
3. Retention of avatars after an athlete leaves the academy.
