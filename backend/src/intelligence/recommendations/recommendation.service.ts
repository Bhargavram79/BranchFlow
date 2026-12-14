import type {
  QueueSnapshot,
  Severity,
  StaffMember,
  StaffingNeed,
  StaffingRecommendation,
} from "../types.js";

function priority(
  wait: number,
  target: number,
  staffingGap: number,
  waiting: number,
  currentStaff: number,
): Severity {
  if (target <= 0) return wait > 0 ? "critical" : "low";
  if (wait >= target * 3) return "critical";
  if (wait >= target * 2) return "high";
  if (staffingGap > 0 && waiting >= Math.max(4, currentStaff * 2)) return "high";
  if (wait >= target) return "moderate";
  return "low";
}

export function generateRecommendations(
  needs: StaffingNeed[],
  staff: StaffMember[],
): StaffingRecommendation[] {
  const available = staff.filter((member) => member.available);
  return needs
    .filter(
      (need) =>
        [
          need.requiredStaff,
          need.currentStaff,
          need.waiting,
          need.averageWaitMinutes,
          need.targetWaitMinutes,
        ].every(Number.isFinite) &&
        need.requiredStaff >= 0 &&
        need.currentStaff >= 0 &&
        need.waiting >= 0 &&
        need.averageWaitMinutes >= 0 &&
        need.targetWaitMinutes >= 0,
    )
    .filter((need) => need.requiredStaff > need.currentStaff || need.waiting > 0)
    .map((need) => {
      const gap = Math.max(0, Math.ceil(need.requiredStaff - need.currentStaff));
      const eligible = available
        .filter((member) => member.skills.includes(need.service))
        .slice(0, gap);
      const ratio = need.requiredStaff > 0 ? need.currentStaff / need.requiredStaff : 1;
      return {
        service: need.service,
        priority: priority(
          need.averageWaitMinutes,
          need.targetWaitMinutes,
          gap,
          need.waiting,
          need.currentStaff,
        ),
        staffIds: eligible.map((member) => member.id),
        action:
          eligible.length > 0
            ? `Temporarily assign ${eligible.map((member) => member.id).join(", ")} to ${need.service}.`
            : gap > 0
              ? `Keep qualified coverage; no available staff member has the required ${need.service} skill.`
              : `Monitor ${need.service} queue and review coverage at the next checkpoint.`,
        evidence: [
          `${need.waiting} customers waiting.`,
          `Coverage is ${Math.round(ratio * 100)}% of the stated staffing need.`,
          `Target wait is ${need.targetWaitMinutes} minutes.`,
        ],
        explanation:
          eligible.length > 0
            ? `Recommended staff are available and explicitly list ${need.service} as a skill.`
            : "No unqualified reassignment is proposed; only staff with a matching service skill are eligible.",
      };
    });
}

export function toStaffingNeeds(
  queues: QueueSnapshot[],
): StaffingNeed[] {
  return queues.map((queue) => ({
    service: queue.service,
    requiredStaff:
      queue.hourlyCapacity > 0
        ? Math.max(queue.staffCount, Math.ceil(queue.waiting / queue.hourlyCapacity))
        : queue.waiting > 0
          ? queue.staffCount + 1
          : queue.staffCount,
    currentStaff: queue.staffCount,
    waiting: queue.waiting,
    averageWaitMinutes: queue.averageWaitMinutes,
    targetWaitMinutes: queue.targetWaitMinutes,
  }));
}
