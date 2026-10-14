# @academorix/forms

One way to declare and validate a form on every surface. `defineForm` takes a zod schema, a coded
field list and the steps, and returns a definition that any surface can render. Zod issues and server
`ApiError.details` map to per-field errors. The package has a react-hook-form resolver in the core,
a HeroUI v3 adapter for the web, and a HeroUI Native adapter for the app. It also holds the shared
schemas for the landing forms (waitlist, demo, DPA), the branch form, the registration request and the
pickup person. Forms only validate and shape data. The server stores it.

## Public surface

| Entry                        | What it gives                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `@academorix/forms`          | `defineForm`, `FormDefinition`, `FORM_ERROR`, `zodIssuesToFieldErrors`, `serverErrorToFieldErrors`, `formResolver`, `applyServerErrors`, `toMinorUnits` / `fromMinorUnits` |
| `@academorix/forms/schemas`  | Shared zod schemas: landing (waitlist, demo, DPA), branch, pickup person, registration request, development, facility booking, person link request |
| `@academorix/forms/web`      | HeroUI v3 field adapter (`form-fields`) and `useZodForm`                                                  |
| `@academorix/forms/native`   | HeroUI Native field adapter and react-hook-form bindings                                                  |

Money fields are integer minor units, converted with `toMinorUnits` and `fromMinorUnits`.

## Test

```bash
pnpm --filter @academorix/forms test
```

`src/core/forms.test.ts` covers the definitions, the error mapping and the resolver.
