# Build Studio

Build Studio inspects Android source ZIPs, can add a starter screen, and runs APK builds through private GitHub Actions workflows.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @workspace/android-build-studio run dev` — run the Build Studio web app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/android-build-studio/` — Build Studio web interface and theme
- `artifacts/api-server/src/routes/builds.ts` — GitHub Actions build orchestration and archive preparation
- `lib/api-spec/openapi.yaml` — shared API contract and generated client source

## Architecture decisions

- Uploaded ZIP files are sent to private GitHub repositories and built on isolated GitHub-hosted runners; the app server never runs project code.
- The build workflow resolves Gradle dependencies and required Android SDK components before calling `assembleDebug`.
- Production build routes remain disabled until owner-only access control is configured.

## Product

- Inspect Android ZIP archives locally, add a generated Java starter screen when needed, monitor build status, and download the APK bundle.
- Private build repositories retain source and workflow logs; delete the repository from GitHub when the build is no longer needed.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Builds require the connected GitHub account and a valid Android Gradle project with `gradlew`.
- GitHub Actions stores the APK inside a ZIP artifact; extract the APK after downloading the bundle.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
