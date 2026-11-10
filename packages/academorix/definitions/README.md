# @academorix/definitions

Academorix's app-side definitions for the shared packages. The shared packages hold factories and
name no product; this package holds what the product defines with them.

## Public surface

| Entry | Exports |
| --- | --- |
| `@academorix/definitions` | `ACADEMORIX_EVENTS` (the analytics event catalog, built with `defineEvents`), `AcademorixEvents`, `MARKETING_CHANNEL_SETS`, `marketingChannelSet`. Importing it registers the catalog type with `@academorix/analytics`, so `useTrack()` and `<Trackable>` are typed against it. |
| `@academorix/definitions/forms` | The form schemas built with `defineForm`: landing (`waitlistSchema`, `demoSchema`, `dpaSchema`, `betaSchema`), `branchForm`, `pickupPersonForm`, the registration request, the development forms, `facilityBookingForm` and `personLinkRequestForm`. One schema serves the client form and the route handler. |

A new event goes in `src/events/catalog.ts` when more than one surface sends it. Props are catalogued
kinds only (enum, number, boolean, public id, scrubbed label, normalised path): never a name, a date
of birth or free text.

## Test

```bash
pnpm --filter @academorix/definitions test
```
