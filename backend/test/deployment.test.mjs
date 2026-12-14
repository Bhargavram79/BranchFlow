import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../frontend/worker.mjs";

test("Cloudflare runtime config keeps API same-origin and safely serializes analytics id", async () => {
  const response = await worker.fetch(new Request("https://branchflow.pages.dev/config.js"), {
    API_BASE_URL: "https://private-api.fly.dev",
    GA_MEASUREMENT_ID: 'G-123</script><script>alert(1)</script>',
  });
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.match(body, /API_BASE_URL:""/);
  assert.match(body, /\\u003c\/script>/);
});

test("Cloudflare runtime returns an explicit unavailable response without API config", async () => {
  const response = await worker.fetch(new Request("https://branchflow.pages.dev/api/config"), {});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Set API_BASE_URL/);
});

test("Cloudflare runtime proxies API traffic and forwards public origin headers", async () => {
  const originalFetch = globalThis.fetch;
  let upstream;
  globalThis.fetch = async (request) => {
    upstream = request;
    return new Response('{"status":"ok"}', { status: 200 });
  };
  try {
    const request = new Request("https://branchflow.pages.dev/api/dashboard?branch=central", {
      headers: { origin: "https://branchflow.pages.dev" },
    });
    const response = await worker.fetch(request, {
      API_BASE_URL: "https://branchflow-api.fly.dev",
    });
    assert.equal(response.status, 200);
    assert.equal(upstream.url, "https://branchflow-api.fly.dev/api/dashboard?branch=central");
    assert.equal(upstream.headers.get("x-forwarded-host"), "branchflow.pages.dev");
    assert.equal(upstream.headers.get("x-forwarded-proto"), "https");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
