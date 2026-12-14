import { createAuth } from "./auth.mjs";

const configured = createAuth();
if (!configured) {
  throw new Error("Set DATABASE_URL, BETTER_AUTH_SECRET, and BETTER_AUTH_URL before running the Better Auth CLI.");
}

export const auth = configured.auth;
