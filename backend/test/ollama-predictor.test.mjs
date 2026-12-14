import test from "node:test";
import assert from "node:assert/strict";
import { predictWithOllama } from "../src/ai/ollama-predictor.mjs";

const input = {
  hourly: [{ hour: 10, expectedArrivals: 12 }],
  queues: [{
    service: "Loans",
    waiting: 4,
    averageWaitMinutes: 22,
    staffCount: 2,
  }],
  appointments: { scheduledToday: 8, noShowsToday: 1 },
  targetHour: 11,
};
const validOutput = {
  nextHourArrivals: 14,
  peakHours: [10, 11],
  serviceRisks: [{
    service: "Loans",
    severity: "moderate",
    rationale: "Wait exceeds the stated target.",
  }],
  explanation: "Use the recent hourly mean as a baseline.",
};

test("Ollama adapter sends aggregates only and validates structured predictions", async () => {
  let requestUrl;
  let requestBody;
  const result = await predictWithOllama({
    input,
    baseUrl: "http://ollama.internal:11434",
    model: "test-model",
    fetchImpl: async (url, options) => {
      requestUrl = url.toString();
      requestBody = JSON.parse(options.body);
      return Response.json({ message: { content: JSON.stringify(validOutput) } });
    },
  });
  assert.equal(requestUrl, "http://ollama.internal:11434/api/chat");
  assert.equal(requestBody.model, "test-model");
  assert.deepEqual(JSON.parse(requestBody.messages[1].content), input);
  assert.equal(result.prediction.nextHourArrivals, 14);
  assert.match(result.reliability, /Exploratory/);
});

test("Ollama adapter rejects invented service names and out-of-range forecasts", async () => {
  await assert.rejects(
    predictWithOllama({
      input,
      fetchImpl: async () => Response.json({
        message: {
          content: JSON.stringify({
            ...validOutput,
            nextHourArrivals: 1000,
          }),
        },
      }),
    }),
    /failed output validation/,
  );
  await assert.rejects(
    predictWithOllama({
      input,
      fetchImpl: async () => Response.json({
        message: {
          content: JSON.stringify({
            ...validOutput,
            serviceRisks: [{
              ...validOutput.serviceRisks[0],
              service: "Unknown",
            }],
          }),
        },
      }),
    }),
    /failed output validation/,
  );
});

test("Ollama adapter reports unavailable service errors explicitly", async () => {
  await assert.rejects(
    predictWithOllama({
      input,
      fetchImpl: async () => new Response("unavailable", { status: 503 }),
    }),
    /Ollama returned HTTP 503/,
  );
});
