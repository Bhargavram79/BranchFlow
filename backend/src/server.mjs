import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeFeedback,
  analyzeQueue,
  forecastDemand,
  generateRecommendations,
  simulateScenario,
  toStaffingNeeds,
} from "../dist/intelligence/index.js";

const root = fileURLToPath(new URL("../../frontend/", import.meta.url));
const port = Number(process.env.PORT || 3000);
const branches = [
  { id: "central", name: "Central Branch", region: "Downtown", customers: 184 },
  { id: "riverside", name: "Riverside Branch", region: "North District", customers: 126 },
  { id: "westend", name: "West End Branch", region: "West District", customers: 98 },
];
const serviceDefaults = [
  { service: "Teller", waiting: 18, averageWaitMinutes: 21, staffCount: 3, hourlyCapacity: 14, targetWaitMinutes: 10 },
  { service: "Loans", waiting: 9, averageWaitMinutes: 34, staffCount: 1, hourlyCapacity: 4, targetWaitMinutes: 20 },
  { service: "Account Services", waiting: 7, averageWaitMinutes: 16, staffCount: 2, hourlyCapacity: 8, targetWaitMinutes: 15 },
  { service: "Advisory", waiting: 3, averageWaitMinutes: 8, staffCount: 2, hourlyCapacity: 6, targetWaitMinutes: 15 },
];
const staff = [
  { id: "E-104", skills: ["Teller", "Account Services"], available: true },
  { id: "E-217", skills: ["Loans"], available: true },
  { id: "E-306", skills: ["Advisory"], available: true },
  { id: "E-412", skills: ["Teller"], available: false },
];
const feedback = [
  "Friendly staff, but the wait was long.",
  "Quick and helpful service.",
  "The loan process was confusing and slow.",
  "Excellent, clear advice.",
  "Long wait at the teller counter.",
  "Helpful staff and quick service.",
];

function syntheticArrivals(branchId) {
  const branchScale = branchId === "central" ? 1 : branchId === "riverside" ? 0.78 : 0.62;
  return Array.from({ length: 24 * 14 }, (_, index) => {
    const hour = index % 24;
    const weekday = Math.floor(index / 24) % 7;
    const peak = hour >= 10 && hour <= 13 ? 9 : hour >= 14 && hour <= 16 ? 5 : 2;
    const weekdayBoost = weekday < 5 ? 2 : 0;
    const serviceIndex = (hour + weekday) % 4;
    const service = ["Teller", "Loans", "Account Services", "Advisory"][serviceIndex];
    return { hour, service, arrivals: Math.max(0, Math.round((peak + weekdayBoost) * branchScale)) };
  });
}

function dashboard(branchId = "central") {
  const branch = branches.find((item) => item.id === branchId) || branches[0];
  const scale = branch.id === "central" ? 1 : branch.id === "riverside" ? 0.72 : 0.55;
  const queues = serviceDefaults.map((item) => ({
    ...item,
    waiting: Math.round(item.waiting * scale),
    averageWaitMinutes: Math.max(3, Math.round(item.averageWaitMinutes * scale)),
  }));
  const forecast = forecastDemand(syntheticArrivals(branch.id));
  const queueAnalysis = analyzeQueue(queues);
  const recommendations = generateRecommendations(toStaffingNeeds(queues), staff);
  const totalWaiting = queues.reduce((sum, item) => sum + item.waiting, 0);
  const averageWait = totalWaiting
    ? Math.round(queues.reduce((sum, item) => sum + item.waiting * item.averageWaitMinutes, 0) / totalWaiting)
    : 0;
  return {
    generatedAt: new Date().toISOString(),
    dataMode: "Synthetic demonstration data",
    branch,
    branches,
    summary: {
      customersToday: Math.round(184 * scale),
      averageWaitMinutes: averageWait,
      peakWindow: forecast.peakHours.length
        ? `${String(forecast.peakHours[0]).padStart(2, "0")}:00`
        : "None",
      servicesAtRisk: queueAnalysis.filter((item) => ["high", "critical"].includes(item.severity)).length,
    },
    forecast,
    queues: queueAnalysis,
    recommendations,
    feedback: analyzeFeedback(feedback),
  };
}

function send(response, status, body, contentType = "application/json; charset=utf-8") {
  response.writeHead(status, { "content-type": contentType, "cache-control": "no-store" });
  response.end(contentType.startsWith("application/json") ? JSON.stringify(body) : body);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    send(response, 200, dashboard(url.searchParams.get("branch")));
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/simulate") {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    try {
      const input = JSON.parse(raw);
      send(response, 200, simulateScenario(input));
    } catch (error) {
      send(response, 400, { error: error instanceof Error ? error.message : "Invalid scenario input." });
    }
    return;
  }
  if (request.method !== "GET") {
    send(response, 405, { error: "Method not allowed." });
    return;
  }
  const relative = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const file = normalize(join(root, relative));
  if (!file.startsWith(root)) {
    send(response, 403, { error: "Forbidden." });
    return;
  }
  try {
    const content = await readFile(file);
    const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
    send(response, 200, content, types[extname(file)] || "application/octet-stream");
  } catch {
    send(response, 404, { error: "Not found." });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`BranchFlow demo listening on http://localhost:${port}`);
});
