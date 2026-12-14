const $ = (selector) => document.querySelector(selector);
let currentDashboard;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const titleCase = (value) => value.charAt(0).toUpperCase() + value.slice(1);

async function loadDashboard() {
  $("#refresh").disabled = true;
  try {
    const response = await fetch(`/api/dashboard?branch=${encodeURIComponent($("#branch-select").value)}`);
    if (!response.ok) throw new Error("Unable to load branch data.");
    currentDashboard = await response.json();
    render(currentDashboard);
  } catch (error) {
    $("#insight").textContent = error.message;
  } finally {
    $("#refresh").disabled = false;
  }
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
  $("#insight").textContent = data.recommendations.length
    ? `${data.recommendations[0].service} needs attention: ${data.recommendations[0].evidence[0]}`
    : `${data.branch.name} is operating within its service targets.`;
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
  const response = await fetch("/api/simulate", {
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
loadDashboard();
