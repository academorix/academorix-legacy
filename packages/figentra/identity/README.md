# @academorix/identity

Authentication for every Academorix app. It holds the session types, the `IdentityClient` contract,
the error codes, the identifier-first sign-in policy (which methods a lookup offers, and which surfaces
may use them), the password policy, a Better Auth client adapter (cookie sessions on the web, bearer
tokens on native), the token store interface and the `BiometricGate` interface. Authentication only.
Tenancy, IAM and audit are separate packages and services. The Better Auth organization plugin is not
used.

## Public surface

| Entry                              | What it gives                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `@academorix/identity`             | Session types, `IdentityClient`, `IdentityError`, sign-in policy (`selectMethods`, `routeLookup`), password policy, `BiometricGate` |
| `@academorix/identity/better-auth` | `createBetterAuthIdentityClient`, the Better Auth client adapter                                        |
| `@academorix/identity/web`         | Console session handling: cookie sessions and a localStorage token store                                |
| `@academorix/identity/native`      | Expo bearer tokens in pluggable secure storage (`secureTokenStore`)                                     |
| `@academorix/identity/desktop`     | Tauri console: keychain-backed bearer, PKCE helpers, system-browser handoff (`createDesktopHandoff`)  |
| `@academorix/identity/native/live` | The live biometric gate for the app                                                                     |
| `@academorix/identity/server`      | `defineAuthServerConfig`: a typed sketch of the server plan. It is not a server (see `src/server/README.md`) |

## Test

```bash
pnpm --filter @academorix/identity test
```

The tests cover the policy, the factor gate, passkey errors and the native bearer path. They run
without a network or a secure store.
