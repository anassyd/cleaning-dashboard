---
paths:
  - "**/*.{ts,tsx}"
---
# TypeScript Rules (all code)

- `tsconfig.json` must have `"strict": true`. Also enable `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames`. Expo apps extend `expo/tsconfig.base` and add `strict: true`.
- **No `any`.** Use `unknown` and narrow it. If an `any` is truly unavoidable (a third-party typing gap), add `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- <reason>`.
- No `@ts-ignore`. If unavoidable, use `@ts-expect-error -- <reason>`.
- No non-null assertion `!` on data from the network, storage, env or user input. Validate it instead.
- Prefer `type` for unions and compositions and `interface` for object contracts meant to be extended. Be consistent within a file.
- Use string-literal unions or `as const` objects over `enum` in shared and mobile code. Generated Supabase DB types (`supabase gen types typescript`) are fine on the backend.
- Exported functions declare explicit return types.
- Use `readonly` for data that must not be mutated (response shapes, config).
- Use exhaustive `switch` over unions with a `never` check:
  ```ts
  default: { const _exhaustive: never = value; throw new Error(`Unhandled: ${String(_exhaustive)}`); }
  ```
- Use `async/await`. Never leave a floating promise (`@typescript-eslint/no-floating-promises`). Use `void` only for intentional fire-and-forget, with a comment.
- Use import type for types: `import type { Foo } from './foo'`.
- No default exports, except where a framework requires them (Expo Router route files and `_layout.tsx` must default-export the screen).
