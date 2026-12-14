const outputSchema = {
  type: "object",
  properties: {
    nextHourArrivals: { type: "integer", minimum: 0 },
    peakHours: {
      type: "array",
      items: { type: "integer", minimum: 0, maximum: 23 },
      maxItems: 4,
    },
    serviceRisks: {
      type: "array",
      maxItems: 4,
      items: {
        type: "object",
        properties: {
          service: { type: "string" },
          severity: { type: "string", enum: ["low", "moderate", "high", "critical"] },
          rationale: { type: "string" },
        },
        required: ["service", "severity", "rationale"],
        additionalProperties: false,
      },
    },
    explanation: { type: "string" },
  },
  required: ["nextHourArrivals", "peakHours", "serviceRisks", "explanation"],
  additionalProperties: false,
};

function assertAggregateInput(input) {
  if (!input || !Array.isArray(input.hourly) || !Array.isArray(input.queues)) {
    throw new TypeError("Prediction input must contain hourly and queue aggregates.");
  }
  if (
    input.hourly.some(
      (item) =>
        !Number.isInteger(item.hour) ||
        item.hour < 0 ||
        item.hour > 23 ||
        !Number.isFinite(item.expectedArrivals) ||
        item.expectedArrivals < 0,
    ) ||
    input.queues.some(
      (item) =>
        typeof item.service !== "string" ||
        !Number.isFinite(item.waiting) ||
        item.waiting < 0 ||
        !Number.isFinite(item.averageWaitMinutes) ||
        item.averageWaitMinutes < 0 ||
        !Number.isFinite(item.staffCount) ||
        item.staffCount < 0,
    )
  ) {
    throw new TypeError("Prediction input contains invalid aggregate values.");
  }
}

export async function predictWithOllama({
  input,
  baseUrl = "http://127.0.0.1:11434",
  model = "qwen2.5:3b",
  fetchImpl = fetch,
}) {
  assertAggregateInput(input);
  const allowedServices = new Set(input.queues.map((item) => item.service));
  const maxArrivals = Math.max(
    100,
    ...input.hourly.map((item) => item.expectedArrivals * 5 + 50),
  );
  const response = await fetchImpl(new URL("/api/chat", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      model,
      stream: false,
      format: outputSchema,
      messages: [
        {
          role: "system",
          content:
            "You are a cautious branch operations forecaster. Analyze only the supplied anonymized aggregates. Return a conservative one-hour arrival estimate, peak hours (0-23), and service risks. Do not invent observations or claim certainty. Output only the requested JSON.",
        },
        {
          role: "user",
          content: JSON.stringify(input),
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status}.`);
  }
  const envelope = await response.json();
  const content = envelope?.message?.content;
  if (typeof content !== "string") {
    throw new Error("Ollama returned no prediction content.");
  }
  let prediction;
  try {
    prediction = JSON.parse(content);
  } catch {
    throw new Error("Ollama returned invalid JSON.");
  }

  if (
    !Number.isInteger(prediction.nextHourArrivals) ||
    prediction.nextHourArrivals < 0 ||
    prediction.nextHourArrivals > maxArrivals ||
    !Array.isArray(prediction.peakHours) ||
    prediction.peakHours.length > 4 ||
    prediction.peakHours.some((hour) => !Number.isInteger(hour) || hour < 0 || hour > 23) ||
    !Array.isArray(prediction.serviceRisks) ||
    prediction.serviceRisks.length > 4 ||
    prediction.serviceRisks.some(
      (risk) =>
        !allowedServices.has(risk.service) ||
        !["low", "moderate", "high", "critical"].includes(risk.severity) ||
        typeof risk.rationale !== "string" ||
        risk.rationale.length > 400,
    ) ||
    typeof prediction.explanation !== "string" ||
    prediction.explanation.length > 600
  ) {
    throw new Error("Ollama prediction failed output validation.");
  }

  return {
    provider: "Ollama",
    model,
    prediction,
    reliability:
      "Exploratory AI-assisted estimate. Compare with observed arrivals; not a trained or calibrated bank forecasting model.",
    dataSent:
      "Hourly arrival averages, service-level queue counts/wait averages, available staff counts, and appointment totals only.",
  };
}
