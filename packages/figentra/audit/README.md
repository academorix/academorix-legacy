# @academorix/audit

The audit trail core: the typed action catalog, the `AuditEvent` schema, field classification
(`public`, `internal`, `pii`, `special`), redaction of before and after values, structured diffs, a
SHA-256 hash chain with `verifyChain()`, the query model and retention classes. It is pure
TypeScript with no workspace dependency, so the backend, the console and the app share the same
rules. Ids are typed structurally (`AuditId<K>`) and an actor's role is the product's role key as a
string. A projection that needs product types (the family-facing access log) lives in the product's
package (`@academorix/access`). The writer takes tenant, scope and actor from the session. Nothing here touches
a database; the owning service stores the events.

## Public surface

Everything is exported from the root `@academorix/audit`:

| Module              | What it gives                                                                          |
| ------------------- | -------------------------------------------------------------------------------------- |
| `actions.ts`        | The typed action catalog (`record.viewed`, and the rest)                              |
| `event.ts`          | The `AuditEvent` shape, including `actor` and the salted `ipHash`                      |
| `classification.ts` | `FieldClass` and the field-to-class map (`pickup_person` is `pii`)                     |
| `redaction.ts`      | Masking of values by class, so a diff never leaks what the viewer may not see           |
| `diff.ts`           | Before and after diffs                                                                 |
| `chain.ts`, `sha256.ts` | The hash chain and `verifyChain()`                                                 |
| `query.ts`, `store.ts`  | The query model and the store interface the services implement                     |
| `retention.ts`      | Retention classes                                                                      |

## Test

```bash
pnpm --filter @academorix/audit test
```

`src/audit.test.ts` covers classification, redaction, diffs and the hash chain.
