import type { ScenarioInput, ScenarioResult } from "../types.js";

export function simulateScenario(input: ScenarioInput): ScenarioResult {
  const valid = [
    input.waiting,
    input.averageWaitMinutes,
    input.currentStaff,
    input.proposedStaff,
  ].every(Number.isFinite);
  if (
    !valid ||
    input.waiting < 0 ||
    input.averageWaitMinutes < 0 ||
    input.currentStaff < 1 ||
    input.proposedStaff < 1
  ) {
    throw new RangeError("Wait values must be non-negative and scenario staffing must be at least one.");
  }

  const current = input.currentStaff;
  const proposed = input.proposedStaff;
  const estimatedWaiting = Math.round(input.waiting * current / proposed);
  const estimatedWaitMinutes = Math.round(input.averageWaitMinutes * current / proposed);
  return {
    service: input.service,
    baseline: {
      estimatedWaiting: input.waiting,
      estimatedWaitMinutes: input.averageWaitMinutes,
    },
    proposed: { estimatedWaiting, estimatedWaitMinutes },
    change: {
      waitingReduction: input.waiting - estimatedWaiting,
      waitReductionMinutes: input.averageWaitMinutes - estimatedWaitMinutes,
    },
    assumptions: [
      "Per-staff service capacity remains constant during the scenario.",
      "Demand and service mix remain unchanged.",
      "Staff assigned to the service are qualified and immediately productive.",
    ],
    limitations: [
      "This is a linear planning estimate, not a guaranteed outcome.",
      "Breaks, arrival bursts, skill mix, and service-time variation are not modeled.",
    ],
  };
}
