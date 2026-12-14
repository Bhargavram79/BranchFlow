import type { QueueAnalysis, QueueSnapshot, Severity } from "../types.js";

function severity(wait: number, target: number, utilization: number): Severity {
  const waitRatio = target > 0 ? wait / target : wait > 0 ? Infinity : 0;
  if (waitRatio >= 3 || utilization >= 1.5) return "critical";
  if (waitRatio >= 2 || utilization >= 1.2) return "high";
  if (waitRatio >= 1 || utilization >= 1) return "moderate";
  return "low";
}

export function analyzeQueue(snapshots: QueueSnapshot[]): QueueAnalysis[] {
  return snapshots
    .filter((item) =>
      [item.waiting, item.averageWaitMinutes, item.staffCount, item.hourlyCapacity, item.targetWaitMinutes]
        .every(Number.isFinite) &&
      item.waiting >= 0 &&
      item.averageWaitMinutes >= 0 &&
      item.staffCount >= 0 &&
      item.hourlyCapacity >= 0 &&
      item.targetWaitMinutes >= 0,
    )
    .map((item) => {
      const utilization =
        item.hourlyCapacity > 0
          ? Math.round((item.waiting / item.hourlyCapacity) * 100) / 100
          : item.waiting > 0
            ? Infinity
            : 0;
      const possibleCauses: string[] = [];
      if (item.waiting > Math.max(4, item.staffCount * 2)) {
        possibleCauses.push("Waiting demand is high relative to available staff.");
      }
      if (item.hourlyCapacity === 0 && item.waiting > 0) {
        possibleCauses.push("No hourly service capacity is recorded.");
      } else if (utilization >= 1) {
        possibleCauses.push("Current queue load meets or exceeds recorded hourly capacity.");
      }
      if (
        item.targetWaitMinutes > 0 &&
        item.averageWaitMinutes > item.targetWaitMinutes
      ) {
        possibleCauses.push("Average wait exceeds the service target.");
      }
      if (!possibleCauses.length) possibleCauses.push("No material pressure indicator detected.");
      return {
        service: item.service,
        waiting: item.waiting,
        averageWaitMinutes: item.averageWaitMinutes,
        staffCount: item.staffCount,
        hourlyCapacity: item.hourlyCapacity,
        utilization,
        severity: severity(item.averageWaitMinutes, item.targetWaitMinutes, utilization),
        possibleCauses,
      };
    });
}
