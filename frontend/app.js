const $ = (selector) => document.querySelector(selector);
let currentDashboard;
let authRequired = false;
let creatingAccount = false;
const apiBaseUrl = (window.BRANCHFLOW_CONFIG?.API_BASE_URL || "").replace(/\/+$/, "");
const apiUrl = (path) => `${apiBaseUrl}${path}`;
const apiFetch = (path, options = {}) =>
  fetch(apiUrl(path), { credentials: "include", ...options });
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const titleCase = (value) => value.charAt(0).toUpperCase() + value.slice(1);

async function loadDashboard() {
  $("#refresh").disabled = true;
  try {
    const configResponse = await apiFetch("/api/config");
    if (!configResponse.ok) throw new Error("Unable to read server configuration.");
    const config = await configResponse.json();
    authRequired = config.authRequired;
    $("#ai-forecast").hidden = !config.aiEnabled;
    if (authRequired && !config.authAvailable) {
      $("#auth-panel").hidden = false;
      $("#auth-message").textContent = "Authentication is required but the API has not been configured.";
      return;
    }
    const response = await apiFetch(`/api/dashboard?branch=${encodeURIComponent($("#branch-select").value)}`);
    if (response.status === 401) {
      $("#auth-panel").hidden = false;
      return;
    }
    if (!response.ok) throw new Error("Unable to load branch data.");
    $("#auth-panel").hidden = true;
    currentDashboard = await response.json();
    render(currentDashboard);
    loadAnalytics();
  } catch (error) {
    $("#insight").textContent = error.message;
  } finally {
    $("#refresh").disabled = false;
  }
}

function loadAnalytics() {
  const measurementId = window.BRANCHFLOW_CONFIG?.GA_MEASUREMENT_ID || "";
  if (!/^G-[A-Z0-9]+$/i.test(measurementId) || window.branchFlowAnalyticsLoaded) return;
  window.branchFlowAnalyticsLoaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", measurementId, { send_page_view: true });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.append(script);
}

function drawForecast(forecast) {
  const values = forecast.hourly.slice(8, 19).map((point) => point.expectedArrivals);
  const max = Math.max(1, ...values);
  const coordinates = values.map((value, index) => {
    const x = index * (720 / (values.length - 1));
    const y = 180 - (value / max) * 150;
    return [x, y];
  });
  const line = coordinates.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  const area = `${line} L720,190 L0,190 Z`;
  $("#forecast-chart").innerHTML = `<defs><linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#5876e9" stop-opacity=".2"/><stop offset="100%" stop-color="#5876e9" stop-opacity="0"/></linearGradient></defs><path class="area" d="${area}"/><path class="line" d="${line}"/>${coordinates.map(([x, y]) => `<circle class="dot" cx="${x}" cy="${y}" r="3"/>`).join("")}`;
  const peak = forecast.peakHours[0];
  $("#chart-peak").textContent = peak === undefined ? "No peak" : `${String(peak).padStart(2, "0")}:00`;
}

function render(data) {
  $("#today-date").textContent = new Intl.DateTimeFormat("en", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date()).toUpperCase();
  $("#customers").textContent = data.summary.customersToday;
  $("#wait").textContent = data.summary.averageWaitMinutes;
  $("#peak").textContent = data.summary.peakWindow;
  $("#at-risk").textContent = data.summary.servicesAtRisk;
  $("#action-count").textContent = data.recommendations.length;
  $("#recommendation-badge").textContent = data.recommendations.length;
  const appointmentInsight = Number.isFinite(data.summary.appointmentsToday)
    ? ` ${data.summary.appointmentsToday} appointments; ${data.summary.appointmentNoShows} no-shows (${data.summary.appointmentNoShowRate}%).`
    : "";
  $("#insight").textContent = data.recommendations.length
    ? `${data.recommendations[0].service} needs attention: ${data.recommendations[0].evidence[0]}${appointmentInsight}`
    : `${data.branch.name} is operating within its service targets.${appointmentInsight}`;
  drawForecast(data.forecast);
  $("#recommendations").innerHTML = data.recommendations.slice(0, 2).map((item) => `
    <article class="recommendation"><div class="rec-icon">✳</div><div>
      <div class="rec-title">${escapeHtml(item.action)}</div>
      <div class="rec-text">${escapeHtml(item.explanation)} ${escapeHtml(item.evidence.join(" "))}</div>
      <span class="rec-pill ${escapeHtml(item.priority)}">${escapeHtml(item.priority)} priority</span>
    </div></article>`).join("") || '<p class="panel-subtitle">No staffing actions are currently indicated.</p>';
  $("#queue-rows").innerHTML = data.queues.map((item) => {
    const percent = Math.min(100, Math.round(item.utilization * 100) || (item.waiting ? 100 : 0));
    return `<tr><td class="service-name">${escapeHtml(item.service)}</td><td>${item.waiting} customers</td><td class="wait-number">${item.averageWaitMinutes} min</td><td class="load-cell"><span class="load-track"><i class="${item.severity}" style="width:${percent}%"></i></span><span class="load-percent">${percent}%</span></td><td><span class="status ${item.severity}">${titleCase(item.severity)}</span></td><td><button class="row-action" aria-label="Service details">···</button></td></tr>`;
  }).join("");
  const { positive, neutral } = data.feedback.sentiment;
  const feedbackTotal = data.feedback.total;
  const sentimentScore = feedbackTotal
    ? Math.round((positive + neutral * 0.5) / feedbackTotal * 100)
    : 0;
  $("#sentiment-score").innerHTML = `${sentimentScore}<small>/100</small>`;
  $("#sentiment-label").textContent = sentimentScore >= 70
    ? "Positive signals"
    : sentimentScore >= 45
      ? "Mixed signals"
      : "Needs attention";
  $("#feedback-topics").innerHTML = data.feedback.commonComplaints.map((item) =>
    `<span class="feedback-tag">${escapeHtml(item.topic)} <b>${item.mentions}</b></span>`).join("") || '<span class="feedback-tag">No recurring themes</span>';
  $("#scenario-service").innerHTML = data.queues.map((item) =>
    `<option value="${escapeHtml(item.service)}">${escapeHtml(item.service)}</option>`).join("");
  syncScenarioStaff();
}

function syncScenarioStaff() {
  const queue = currentDashboard.queues.find((item) => item.service === $("#scenario-service").value);
  const proposed = Math.min(8, Math.max(1, queue.staffCount + 1));
  $("#scenario-staff").value = String(proposed);
  $("#staff-value").value = String(proposed);
}

async function runScenario() {
  const queue = currentDashboard.queues.find((item) => item.service === $("#scenario-service").value);
  const currentStaff = queue.staffCount;
  const response = await apiFetch("/api/simulate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      service: queue.service,
      waiting: queue.waiting,
      averageWaitMinutes: queue.averageWaitMinutes,
      currentStaff,
      proposedStaff: Number($("#scenario-staff").value),
    }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Scenario could not be calculated.");
  $("#scenario-result").innerHTML = `Estimated wait changes from <b>${result.baseline.estimatedWaitMinutes} min</b> to <strong>${result.proposed.estimatedWaitMinutes} min</strong>; estimated queue changes from ${result.baseline.estimatedWaiting} to ${result.proposed.estimatedWaiting}. <br><small>${escapeHtml(result.limitations[0])}</small>`;
}

$("#branch-select").addEventListener("change", loadDashboard);
$("#refresh").addEventListener("click", loadDashboard);
$("#queue-refresh").addEventListener("click", () => $("#queues").scrollIntoView({ behavior: "smooth" }));
$("#jump-actions").addEventListener("click", () => $("#actions").scrollIntoView({ behavior: "smooth" }));
$("#ai-forecast").addEventListener("click", async () => {
  const button = $("#ai-forecast");
  const resultElement = $("#ai-result");
  button.disabled = true;
  button.textContent = "Analyzing aggregates…";
  resultElement.hidden = false;
  resultElement.textContent = "";
  try {
    const response = await apiFetch(`/api/ai/forecast?branch=${encodeURIComponent($("#branch-select").value)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "AI prediction failed.");
    const risks = result.prediction.serviceRisks
      .map((risk) => `${risk.service}: ${risk.severity} — ${risk.rationale}`)
      .join(" | ");
    resultElement.textContent =
      `Next-hour estimate (${String(result.targetHour).padStart(2, "0")}:00): ${result.prediction.nextHourArrivals} arrivals. ` +
      `Peak hours: ${result.prediction.peakHours.join(", ") || "none"}. ` +
      `${risks ? `Service risks: ${risks}. ` : ""}` +
      `${result.prediction.explanation} ${result.reliability}`;
  } catch (error) {
    resultElement.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "✧ Ask local AI for next-hour estimate";
  }
});
$("#simulate-open").addEventListener("click", () => {
  $("#scenario-result").textContent = "";
  syncScenarioStaff();
  $("#scenario-modal").hidden = false;
});
$("#scenario-service").addEventListener("change", syncScenarioStaff);
$("#modal-close").addEventListener("click", () => { $("#scenario-modal").hidden = true; });
$("#scenario-modal").addEventListener("click", (event) => {
  if (event.target.id === "scenario-modal") $("#scenario-modal").hidden = true;
});
$("#scenario-staff").addEventListener("input", (event) => { $("#staff-value").value = event.target.value; });
$("#run-scenario").addEventListener("click", async () => {
  try { await runScenario(); } catch (error) { $("#scenario-result").textContent = error.message; }
});
$("#auth-toggle").addEventListener("click", () => {
  creatingAccount = !creatingAccount;
  $("#auth-name").hidden = !creatingAccount;
  $("#auth-name-label").hidden = !creatingAccount;
  $("#auth-name").required = creatingAccount;
  $("#auth-password").autocomplete = creatingAccount ? "new-password" : "current-password";
  $("#auth-submit").textContent = creatingAccount ? "Create account" : "Sign in";
  $("#auth-toggle").textContent = creatingAccount ? "Already have an account? Sign in" : "Create an account";
  $("#auth-message").textContent = "";
});
$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#auth-submit").disabled = true;
  $("#auth-message").textContent = "";
  const form = new FormData(event.currentTarget);
  const endpoint = creatingAccount ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
  const body = {
    email: form.get("email"),
    password: form.get("password"),
    ...(creatingAccount ? { name: form.get("name") } : {}),
  };
  try {
    const response = await apiFetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Authentication failed.");
    await loadDashboard();
  } catch (error) {
    $("#auth-message").textContent = error.message;
  } finally {
    $("#auth-submit").disabled = false;
  }
});
loadDashboard();
