import type {
  ArrivalSample,
  DemandForecast,
  HourForecast,
  ServiceCategory,
} from "../types.js";

const services: ServiceCategory[] = [
  "Teller",
  "Loans",
  "Account Services",
  "Advisory",
];

export function forecastDemand(samples: ArrivalSample[]): DemandForecast {
  const valid = samples.filter(
    (sample) =>
      Number.isInteger(sample.hour) &&
      sample.hour >= 0 &&
      sample.hour <= 23 &&
      Number.isFinite(sample.arrivals) &&
      sample.arrivals >= 0,
  );
  const hourly: HourForecast[] = Array.from({ length: 24 }, (_, hour) => {
    const samplesAtHour = valid.filter((sample) => sample.hour === hour);
    const bucketTotals = new Map<string, number>();
    for (const sample of samplesAtHour) {
      if (sample.bucket) {
        bucketTotals.set(
          sample.bucket,
          (bucketTotals.get(sample.bucket) ?? 0) + sample.arrivals,
        );
      }
    }
    const values = bucketTotals.size
      ? [...bucketTotals.values()]
      : samplesAtHour.map((sample) => sample.arrivals);
    return {
      hour,
      expectedArrivals: values.length
        ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
        : 0,
    };
  });
  const peak = Math.max(0, ...hourly.map((item) => item.expectedArrivals));
  const peakHours =
    peak === 0
      ? []
      : hourly.filter((item) => item.expectedArrivals === peak).map((item) => item.hour);
  const byService: Partial<Record<ServiceCategory, number>> = {};
  for (const service of services) {
    const values = valid
      .filter((sample) => sample.service === service)
      .map((sample) => sample.arrivals);
    if (values.length) {
      byService[service] = Math.round(
        values.reduce((sum, value) => sum + value, 0) / values.length,
      );
    }
  }

  return {
    hourly,
    peakHours,
    byService,
    method: "Historical hourly arithmetic mean; service estimates use the same mean by category.",
    assumptions: [
      "Historical samples are representative of the forecast period.",
      "No seasonal or one-off event adjustment is applied.",
      "Missing hours are reported as zero rather than imputed.",
    ],
  };
}
