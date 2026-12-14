import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { toNodeHandler, fromNodeHeaders } from "better-auth/node";
import { createAuth } from "./auth.mjs";
import { readBranchData } from "./data/supabase.repository.mjs";
import { predictWithOllama } from "./ai/ollama-predictor.mjs";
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
const authContext = createAuth();
const authHandler = authContext ? toNodeHandler(authContext.auth) : null;
const authRequired = process.env.REQUIRE_AUTH === "true";
const frontendOrigin = process.env.FRONTEND_ORIGIN || "";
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
      appointmentsToday: Math.round(42 * scale),
      appointmentNoShows: Math.round(3 * scale),
      appointmentNoShowRate: 7,
    },
    forecast,
    queues: queueAnalysis,
    recommendations,
    feedback: analyzeFeedback(feedback),
  };
}

function operationalDashboard(data) {
  const forecast = forecastDemand(data.arrivals);
  const queues = analyzeQueue(data.queues);
  const recommendations = generateRecommendations(toStaffingNeeds(data.queues), data.staff);
  const waiting = data.queues.reduce((sum, item) => sum + item.waiting, 0);
  const averageWait = waiting
    ? Math.round(data.queues.reduce(
        (sum, item) => sum + item.waiting * item.averageWaitMinutes,
        0,
      ) / waiting)
    : 0;
  return {
    generatedAt: new Date().toISOString(),
    dataMode: "Supabase PostgreSQL",
    branch: data.branch,
    branches: data.branches,
    summary: {
      customersToday: data.visitsToday,
      averageWaitMinutes: averageWait,
      peakWindow: forecast.peakHours.length
        ? `${String(forecast.peakHours[0]).padStart(2, "0")}:00`
        : "None",
      servicesAtRisk: queues.filter((item) => ["high", "critical"].includes(item.severity)).length,
      appointmentsToday: data.appointments.scheduled,
      appointmentNoShows: data.appointments.noShows,
      appointmentNoShowRate: data.appointments.scheduled + data.appointments.noShows
        ? Math.round(
            (data.appointments.noShows /
              (data.appointments.scheduled + data.appointments.noShows)) *
              100,
          )
        : 0,
    },
    forecast,
    queues,
    recommendations,
    feedback: analyzeFeedback(data.feedback),
  };
}

async function getDashboard(branchId) {
  if (authContext && process.env.DATA_MODE !== "synthetic") {
    const data = await readBranchData(authContext.pool, branchId);
    return data ? operationalDashboard(data) : null;
  }
  return dashboard(branchId);
}

function send(response, status, body, contentType = "application/json; charset=utf-8") {
  response.writeHead(status, { "content-type": contentType, "cache-control": "no-store" });
  response.end(contentType.startsWith("application/json") ? JSON.stringify(body) : body);
}

function addCors(request, response) {
  const origin = request.headers.origin;
  if (!origin || !frontendOrigin) return true;
  if (origin !== frontendOrigin) return false;
  response.setHeader("Access-Control-Allow-Origin", frontendOrigin);
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.setHeader("Vary", "Origin");
  return true;
}

async function authorize(request, response) {
  if (!authRequired) return true;
  if (!authContext) {
    send(response, 503, { error: "Authentication is required but is not configured." });
    return false;
  }
  try {
    const session = await authContext.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session) {
      send(response, 401, { error: "Sign in to access branch operations." });
      return false;
    }
    return true;
  } catch (error) {
    console.error("Authentication session lookup failed:", error);
    send(response, 503, { error: "Unable to verify the current session." });
    return false;
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  if (!addCors(request, response)) {
    send(response, 403, { error: "Origin is not allowed." });
    return;
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === "/healthz" && request.method === "GET") {
    send(response, 200, { status: "ok" });
    return;
  }
  if (url.pathname.startsWith("/api/auth/")) {
    if (authHandler) return authHandler(request, response);
    send(response, 503, { error: "Authentication is not configured." });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/config") {
    send(response, 200, {
      authRequired,
      authAvailable: Boolean(authContext),
      aiEnabled: process.env.AI_ENABLED === "true",
    });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    if (!(await authorize(request, response))) return;
    try {
      const branchId = url.searchParams.get("branch") || "central";
      const result = await getDashboard(branchId);
      if (!result) {
        send(response, 404, { error: "Branch not found." });
        return;
      }
      send(response, 200, result);
    } catch (error) {
      console.error("Failed to load branch dashboard:", error);
      send(response, 500, { error: "Unable to load branch data. Check database schema and connection." });
    }
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/ai/forecast") {
    if (!(await authorize(request, response))) return;
    if (process.env.AI_ENABLED !== "true") {
      send(response, 503, { error: "AI predictions are disabled. Configure AI_ENABLED=true." });
      return;
    }
    try {
      const branchId = url.searchParams.get("branch") || "central";
      const data = await getDashboard(branchId);
      if (!data) {
        send(response, 404, { error: "Branch not found." });
        return;
      }
      const hour = (new Date().getHours() + 1) % 24;
      const input = {
        hourly: data.forecast.hourly,
        queues: data.queues.map((item) => ({
          service: item.service,
          waiting: item.waiting,
          averageWaitMinutes: item.averageWaitMinutes,
          staffCount: item.staffCount,
        })),
        appointments: {
          scheduledToday: data.summary.appointmentsToday,
          noShowsToday: data.summary.appointmentNoShows,
        },
        targetHour: hour,
      };
      const prediction = await predictWithOllama({
        input,
        baseUrl: process.env.AI_BASE_URL || "http://127.0.0.1:11434",
        model: process.env.AI_MODEL || "qwen2.5:3b",
      });
      send(response, 200, { ...prediction, targetHour: hour });
    } catch (error) {
      console.error("Ollama prediction request failed:", error);
      send(response, 502, {
        error: "Local AI prediction service unavailable or returned invalid output. Check AI_BASE_URL and model.",
      });
    }
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/simulate") {
    if (!(await authorize(request, response))) return;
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
