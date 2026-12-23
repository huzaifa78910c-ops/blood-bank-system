# Architecture and coding standard (NFR-07)

The rules every change follows, so the system stays easy to maintain and extend.
`npm run lint`, `npm run typecheck` and `npm test` must pass before a change is done.

## Layers

```
client (React)  ->  /api (Express)  ->  module routes  ->  service  ->  repository / Knex  ->  MySQL
                         |                   |
                   middleware          packages/shared (Zod schemas, constants, eligibility)
```

- **Routes** (`*.routes.ts`): HTTP only. Check the role with `requireRole(...)`, validate input
  with a shared Zod schema, call the service, send JSON. No SQL here.
- **Service** (`*.service.ts`): business rules from the SRS, transactions (`db.transaction`),
  row locks (`forUpdate`) for stock, and `recordAudit(...)` for every change.
- **Repository** (`*.repository.ts`, where a module has one): reusable queries.
- **packages/shared**: anything both sides need (validation rules, blood groups, compatibility,
  eligibility). Never duplicate a rule in the client.
- **Client pages** call the API through `src/api/client.ts` and TanStack Query. No business
  rule lives only in the browser: the server always re-checks.

## Adding a feature

1. Add or extend a Zod schema in `packages/shared/src/schemas.ts`.
2. Change the tables in `server/src/db/schema.ts` and bump `SCHEMA_VERSION` (a fresh database is needed).
3. Add the service and routes in a module folder; mount the router in `server/src/app.ts`.
4. Audit every create, update and delete with `recordAudit` inside the same transaction.
5. Add tests in `server/tests/` (real MySQL, in the temporary test database) and the page in `client/src/pages/`.
6. Add the page route in `client/src/routes/AppRoutes.tsx` (lazy-loaded) and the nav entry.
7. Update `docs/TRACEABILITY.md` and `docs/FILE_GUIDE.md`.

## Code rules

- TypeScript `strict` everywhere. Prefer `type` imports for types (`consistent-type-imports`).
- No floating promises: `await` them, or mark fire-and-forget with `void`.
- Errors: throw `AppError(status, code, message, details)`; the error handler turns it into
  `{ error: { code, message, details } }`. Never send stack traces to the browser.
- Never log passwords, tokens or session ids.
- Dates without time (donation, expiry, required date) are `YYYY-MM-DD` strings end to end.
- Money of the system is blood units: stock changes only in a transaction with row locks.
- Names in code follow the SRS words (donor, unit, request, issue, camp) so the traceability
  table can point at code.
- Formatting: `.prettierrc.json` holds the editor settings (single quotes, width 180).
- `no-explicit-any` is a warning, not an error: it is used only where Knex returns untyped
  rows that are mapped to API shapes. New code should type rows instead.

## Commands

| Command | Use |
| --- | --- |
| `npm run lint` | ESLint over server, client and shared code (0 errors required) |
| `npm run lint:fix` | Fixes what ESLint can fix automatically |
| `npm run typecheck` | TypeScript checks for all packages |
| `npm test` | Server and client tests |
| `npm run audit:deps` | Known vulnerabilities in runtime packages |
