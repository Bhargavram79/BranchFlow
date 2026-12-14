import test from "node:test";
import assert from "node:assert/strict";
import { readBranchData } from "../src/data/supabase.repository.mjs";

test("Supabase repository maps anonymized operations data into intelligence inputs", async () => {
  const pool = {
    async query(sql) {
      if (sql.includes("where active = true order by name")) {
        return { rows: [{ id: "central", name: "Central", region: "Downtown" }] };
      }
      if (sql.includes("where id = $1 and active = true")) {
        return { rows: [{ id: "central", name: "Central", region: "Downtown" }] };
      }
      if (sql.includes("with queue_now as")) {
        return {
          rows: [{
            service: "Loans",
            waiting: 5,
            average_wait_minutes: 24,
            staff_count: 2,
            hourly_capacity: 12,
            target_wait_minutes: 20,
          }],
        };
      }
      if (sql.includes("from public.staff_roster roster")) {
        return { rows: [{ staff_ref: "S-21", service: "Loans" }] };
      }
      if (sql.includes("public.hourly_branch_arrivals")) {
        return {
          rows: [{
            day: new Date("2026-12-01T00:00:00.000Z"),
            hour: 10,
            service: "Loans",
            arrivals: 4,
          }],
        };
      }
      if (sql.includes("from public.feedback")) {
        return { rows: [{ redacted_comment: "Long wait for loan service" }] };
      }
      if (sql.includes("where branch_id = $1 and scheduled_at")) {
        return { rows: [{ scheduled: 12, no_shows: 2 }] };
      }
      if (sql.includes("from public.branch_visits")) {
        return { rows: [{ visits: 18 }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const result = await readBranchData(pool, "central");
  assert.equal(result.queues[0].service, "Loans");
  assert.equal(result.staff[0].available, true);
  assert.deepEqual(result.staff[0].skills, ["Loans"]);
  assert.equal(result.arrivals[0].bucket, "2026-12-01T00:00:00.000Z");
  assert.equal(result.appointments.noShows, 2);
  assert.equal(result.visitsToday, 18);
  assert.deepEqual(result.feedback, ["Long wait for loan service"]);
});

test("Supabase repository returns null for an unknown branch", async () => {
  const pool = {
    async query(sql) {
      if (sql.includes("where active = true order by name")) return { rows: [] };
      if (sql.includes("where id = $1 and active = true")) return { rows: [] };
      throw new Error("No queries should run for an unknown branch.");
    },
  };
  assert.equal(await readBranchData(pool, "missing"), null);
});
