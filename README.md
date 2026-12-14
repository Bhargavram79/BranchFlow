# BranchFlow

BranchFlow is a branch-operations decision-support demo for forecasting arrivals, detecting service queues, recommending skill-compatible staffing, comparing staffing scenarios, and summarizing feedback. It supports synthetic demo data and anonymized Supabase PostgreSQL data.

Do not store or submit customer names, account numbers, contact details, or other direct identifiers. All current seed data is synthetic. The algorithms are deterministic heuristics, not trained ML models or guaranteed forecasts.

## Local development

Requirements: Node.js 20+ and npm.

```sh
npm ci
npm test
npm start
```

Open `http://localhost:3000`. The Node API serves the dashboard and provides `/api/dashboard`, `/api/simulate`, and `/healthz`. Local mode uses synthetic data and does not require credentials.

## Data and intelligence

`supabase/schema.sql` defines normalized tables for branches, service categories, anonymous branch visits, queue-token timestamps, appointments/attendance, pseudonymous staff references/skills, and redacted feedback. The `queue_wait_metrics`, `hourly_branch_arrivals`, and `appointment_attendance` views calculate wait, service-time, arrival, and no-show measures.

Run the schema in the Supabase SQL editor. Configure the API with a Supabase PostgreSQL connection string, then run Better Auth's migration:

```sh
npm run auth:migrate
```

The API reads branch visits, queue tokens, appointment attendance, roster/skills, and redacted comments from Supabase. It groups historical arrivals by hour/day, calculates active queue and staffing measures, and passes those values through the same intelligence functions. Missing branch data returns an empty/low-demand result; database or schema errors are returned explicitly, not silently replaced with synthetic data. To intentionally keep synthetic data while credentials are set, use `DATA_MODE=synthetic`.

Operational data is read-only in this demo: loading source records into the normalized tables is an operator/data-pipeline responsibility. Clean timestamps, normalize service codes, and redact feedback before ingestion. Customer segment values are limited to coarse appointment categories; individual customer profiles are not collected.

The TypeScript exports under `backend/src/intelligence/` are:

- `forecastDemand`: historical hourly arithmetic mean, including aggregation of service rows within a day.
- `analyzeQueue`: queue pressure, target-wait severity, and possible causes.
- `generateRecommendations`: staffing gaps and available staff matched only to declared skills.
- `simulateScenario`: proportional staffing what-if with assumptions and limitations.
- `analyzeFeedback`: local keyword sentiment and complaint themes.

Run `npm test` for the TypeScript build and Node unit tests.

## Optional AI-assisted estimates (Ollama)

The default intelligence remains explainable and local. For the requested AI-assisted estimate, configure a private Ollama-compatible service:

```sh
ollama pull qwen2.5:3b
```

After installing Ollama, `npm run ai:pull-model` downloads the default model. Set `AI_ENABLED=true`, `AI_BASE_URL`, and `AI_MODEL` on the backend. The dashboard then shows an AI estimate button; results are schema-validated and bounded against the forecast baseline. The backend sends only hourly arrival aggregates, queue/wait/staff totals, and appointment totals. It never sends customer profiles, staff identifiers, or feedback text. Keep Ollama private; do not expose its unauthenticated API publicly. The estimate is exploratory and must be checked against actual arrivals.

## Deploy API to Fly.io

1. Change the placeholder app name in `fly.toml` to a globally unique Fly app name.
2. Create a Supabase project, run `supabase/schema.sql`, then create Better Auth's PostgreSQL schema with `npm run auth:migrate` from a machine that has the required environment variables.
3. Set Fly secrets; do not commit them:

```sh
fly secrets set DATABASE_URL="YOUR_SUPABASE_POSTGRES_CONNECTION_STRING" BETTER_AUTH_SECRET="A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS" BETTER_AUTH_URL="https://YOUR-APP.fly.dev" FRONTEND_ORIGIN="https://YOUR-CLOUDFLARE-WORKER-DOMAIN"
```

Generate a secret locally, for example with `openssl rand -base64 32`. `REQUIRE_AUTH=true` is set in `fly.toml`; database/auth configuration is mandatory to use dashboard endpoints. Apply Better Auth's migration before the first authenticated use.

```sh
fly deploy
fly status
```

## Deploy frontend to Cloudflare Workers

`wrangler.jsonc` deploys the static dashboard and a small Worker. The Worker serves the static assets and proxies `/api/*` to Fly, keeping browser API/auth requests same-origin. Set its `API_BASE_URL` to the Fly app URL and optionally `GA_MEASUREMENT_ID` to your Google Analytics measurement ID. The analytics script records a page view only; do not send customer or operational payloads to analytics.

```sh
npx wrangler login
npx wrangler deploy
```

Set `FRONTEND_ORIGIN` on Fly to the deployed Cloudflare Worker origin. If you connect a custom domain, use it consistently for this setting and Better Auth trusted origins. Configure `AUTH_TRUSTED_ORIGINS` for any additional exact origins. Secrets are only configured on Fly; Cloudflare Worker variables are public routing/analytics settings.

To enable predictions on Fly, configure `AI_ENABLED=true`, `AI_BASE_URL` to a private Ollama endpoint reachable from the Fly app, and `AI_MODEL=qwen2.5:3b`. A local `127.0.0.1` Ollama address will not work from a remote Fly machine.

## Production limitations

This is a hackathon/demo baseline, not a production banking authorization design. Better Auth authenticates users, but branch-level roles and permissions, audit trails, data retention controls, feedback redaction enforcement, and secure operator ingestion workflows must be reviewed before loading real data. Protect the Supabase database credentials as server-only secrets. Synthetic mode is for demonstrations only.
