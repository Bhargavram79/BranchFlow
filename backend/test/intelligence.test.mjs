import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeFeedback,
  analyzeQueue,
  forecastDemand,
  generateRecommendations,
  simulateScenario,
} from "../dist/intelligence/index.js";

test("forecast averages samples by hour and ignores invalid rows", () => {
  const result = forecastDemand([
    { hour: 10, arrivals: 10, service: "Loans" },
    { hour: 10, arrivals: 20, service: "Loans" },
    { hour: 30, arrivals: 500 },
  ]);
  assert.equal(result.hourly[10].expectedArrivals, 15);
  assert.deepEqual(result.peakHours, [10]);
  assert.equal(result.byService.Loans, 15);
});

test("forecast aggregates service rows within a day before hourly averaging", () => {
  const result = forecastDemand([
    { hour: 10, arrivals: 6, service: "Teller", bucket: "day-1" },
    { hour: 10, arrivals: 4, service: "Loans", bucket: "day-1" },
    { hour: 10, arrivals: 8, service: "Teller", bucket: "day-2" },
    { hour: 10, arrivals: 2, service: "Loans", bucket: "day-2" },
  ]);
  assert.equal(result.hourly[10].expectedArrivals, 10);
  assert.equal(result.byService.Teller, 7);
  assert.equal(result.byService.Loans, 3);
});

test("empty forecasts and invalid queues are handled deterministically", () => {
  assert.deepEqual(forecastDemand([]).peakHours, []);
  assert.deepEqual(analyzeQueue([
    { service: "Loans", waiting: -1, averageWaitMinutes: 2, staffCount: 1, hourlyCapacity: 4, targetWaitMinutes: 15 },
  ]), []);
});

test("queue marks zero-capacity demand as critical", () => {
  const [result] = analyzeQueue([
    { service: "Loans", waiting: 50, averageWaitMinutes: 90, staffCount: 0, hourlyCapacity: 0, targetWaitMinutes: 15 },
  ]);
  assert.equal(result.severity, "critical");
  assert.ok(result.possibleCauses.some((cause) => cause.includes("No hourly service capacity")));
});

test("recommendations only assign available staff with exact service skill", () => {
  const [result] = generateRecommendations(
    [{
      service: "Loans",
      requiredStaff: 2,
      currentStaff: 1,
      waiting: 9,
      averageWaitMinutes: 30,
      targetWaitMinutes: 15,
    }],
    [
      { id: "qualified", skills: ["Loans"], available: true },
      { id: "wrong-skill", skills: ["Teller"], available: true },
      { id: "unavailable", skills: ["Loans"], available: false },
    ],
  );
  assert.deepEqual(result.staffIds, ["qualified"]);
  assert.equal(result.priority, "high");
});

test("simulation compares staffing scenarios and rejects invalid values", () => {
  const result = simulateScenario({
    service: "Teller",
    waiting: 20,
    averageWaitMinutes: 30,
    currentStaff: 2,
    proposedStaff: 4,
  });
  assert.equal(result.proposed.estimatedWaiting, 10);
  assert.equal(result.change.waitReductionMinutes, 15);
  assert.throws(() => simulateScenario({
    service: "Teller", waiting: -1, averageWaitMinutes: 3, currentStaff: 1, proposedStaff: 2,
  }), RangeError);
});

test("feedback counts mixed sentiment and repeated issues", () => {
  const result = analyzeFeedback(["Long wait, but helpful.", "Long wait again.", "Excellent quick service."]);
  assert.deepEqual(result.sentiment, { positive: 1, neutral: 0, negative: 2 });
  assert.ok(result.recurringIssues.some((item) => item.includes("Long wait")));
});
