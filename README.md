# BranchFlow

BranchFlow is a decision-support demo for anticipating branch demand, detecting queue pressure, and explaining staffing actions. It uses deterministic, synthetic branch data; do not enter customer personal information.

## Run locally

Requirements: Node.js 20 or newer.

```sh
npm install
npm test
npm start
```

Open `http://localhost:3000`. The Node server serves the browser dashboard and the `/api/dashboard` and `/api/simulate` endpoints from one process. Set `PORT` to change the listening port.

## Intelligence

`backend/src/intelligence/` exports typed, deterministic functions:

- `forecastDemand`: arithmetic mean by historical hour and service; no trained model or seasonality claim.
- `analyzeQueue`: queue utilization, target-wait comparisons, severity, and evidence-based possible causes.
- `generateRecommendations`: staffing gaps with available staff matched strictly by declared service skill.
- `simulateScenario`: proportional staffing what-if estimate with explicit assumptions and limitations.
- `analyzeFeedback`: local keyword sentiment and complaint themes; no external AI or service.

Synthetic arrivals produce a simple 14-day hourly forecast. Empty or malformed observation rows are excluded; simulation input outside finite non-negative bounds returns an explicit error. Tests run using Node's built-in test runner.

## Deployment

The app is a single Node service that serves both the static frontend and API, suitable for a Node hosting target. Configure the provider to run `npm install`, `npm start`, and honor the assigned `PORT`. No deployment account or hosting credentials are included in this repository.

All figures are illustrative planning estimates, not guaranteed service outcomes.
