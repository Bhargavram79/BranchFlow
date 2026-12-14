export type ServiceCategory =
  | "Teller"
  | "Loans"
  | "Account Services"
  | "Advisory";

export interface ArrivalSample {
  hour: number;
  arrivals: number;
  service?: ServiceCategory;
  bucket?: string;
}

export interface HourForecast {
  hour: number;
  expectedArrivals: number;
}

export interface DemandForecast {
  hourly: HourForecast[];
  peakHours: number[];
  byService: Partial<Record<ServiceCategory, number>>;
  method: string;
  assumptions: string[];
}

export interface QueueSnapshot {
  service: ServiceCategory;
  waiting: number;
  averageWaitMinutes: number;
  staffCount: number;
  hourlyCapacity: number;
  targetWaitMinutes: number;
}

export type Severity = "low" | "moderate" | "high" | "critical";

export interface QueueAnalysis {
  service: ServiceCategory;
  waiting: number;
  averageWaitMinutes: number;
  staffCount: number;
  hourlyCapacity: number;
  utilization: number;
  severity: Severity;
  possibleCauses: string[];
}

export interface StaffMember {
  id: string;
  skills: ServiceCategory[];
  available: boolean;
}

export interface StaffingNeed {
  service: ServiceCategory;
  requiredStaff: number;
  currentStaff: number;
  waiting: number;
  averageWaitMinutes: number;
  targetWaitMinutes: number;
}

export interface StaffingRecommendation {
  service: ServiceCategory;
  priority: Severity;
  staffIds: string[];
  action: string;
  evidence: string[];
  explanation: string;
}

export interface ScenarioInput {
  service: ServiceCategory;
  waiting: number;
  averageWaitMinutes: number;
  currentStaff: number;
  proposedStaff: number;
}

export interface ScenarioResult {
  service: ServiceCategory;
  baseline: { estimatedWaiting: number; estimatedWaitMinutes: number };
  proposed: { estimatedWaiting: number; estimatedWaitMinutes: number };
  change: { waitingReduction: number; waitReductionMinutes: number };
  assumptions: string[];
  limitations: string[];
}

export interface FeedbackAnalysis {
  total: number;
  sentiment: { positive: number; neutral: number; negative: number };
  commonComplaints: { topic: string; mentions: number }[];
  recurringIssues: string[];
  method: string;
}
