function jsString(value) {
  return JSON.stringify(value || "").replace(/</g, "\\u003c");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/config.js") {
      const config = `window.BRANCHFLOW_CONFIG={API_BASE_URL:"",GA_MEASUREMENT_ID:${jsString(env.GA_MEASUREMENT_ID)}};`;
      return new Response(config, {
        headers: {
          "content-type": "application/javascript; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
    if (url.pathname.startsWith("/api/") || url.pathname === "/healthz") {
      if (!env.API_BASE_URL) {
        return Response.json({ error: "Set API_BASE_URL in the Cloudflare Worker environment." }, { status: 503 });
      }
      const upstreamUrl = new URL(`${url.pathname}${url.search}`, env.API_BASE_URL);
      const upstreamRequest = new Request(upstreamUrl, request);
      const headers = new Headers(upstreamRequest.headers);
      headers.set("x-forwarded-host", url.host);
      headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
      return fetch(new Request(upstreamRequest, { headers, redirect: "manual" }));
    }
    return env.ASSETS.fetch(request);
  },
};
