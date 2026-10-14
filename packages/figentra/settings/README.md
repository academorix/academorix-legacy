# @academorix/settings

The settings framework core (spec 049). `defineSettings` declares each key once, with its type, scope,
sensitivity and validation. The resolution engine applies inheritance from the platform through to a
branch or user, enforced locks, and stricter-only clamps (a lower layer may tighten a value, not loosen
it). The registry check and the build-time codegen emitter produce the clients. The package names no
product: every key, plan and label arrives in a definition that the owning module writes.

## Public surface

| Entry                      | What it gives                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `@academorix/settings`     | `defineSettings`, `validateDefinition`, `checkValue`, `resolve`, `resolveKey`, `buildRegistry`, `registryFingerprint`, `lessStrict`, `isSecret`, `maskForAudit` |
| `@academorix/settings/codegen` | The emitter used at build time to write the generated settings client |

## Test

```bash
pnpm --filter @academorix/settings test
```

`define.test.ts` and `resolve.test.ts` cover definitions, inheritance, locks and clamps.
