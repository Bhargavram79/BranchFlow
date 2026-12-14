import { Pool } from "pg";
import { betterAuth } from "better-auth";

export function createAuth() {
  const { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL } = process.env;
  if (!DATABASE_URL && !BETTER_AUTH_SECRET && !BETTER_AUTH_URL) return null;
  if (!DATABASE_URL || !BETTER_AUTH_SECRET || !BETTER_AUTH_URL) {
    throw new Error(
      "Set DATABASE_URL, BETTER_AUTH_SECRET, and BETTER_AUTH_URL together to enable authentication.",
    );
  }
  if (BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters.");
  }

  const pool = new Pool({ connectionString: DATABASE_URL });
  const trustedOrigins = [
    BETTER_AUTH_URL,
    ...(process.env.FRONTEND_ORIGIN ? [process.env.FRONTEND_ORIGIN] : []),
    ...(process.env.AUTH_TRUSTED_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  ];
  const auth = betterAuth({
    database: pool,
    secret: BETTER_AUTH_SECRET,
    baseURL: BETTER_AUTH_URL,
    trustedOrigins: [...new Set(trustedOrigins)],
    emailAndPassword: { enabled: true },
    advanced: process.env.AUTH_COOKIE_DOMAIN
      ? {
          crossSubDomainCookies: {
            enabled: true,
            domain: process.env.AUTH_COOKIE_DOMAIN,
          },
        }
      : undefined,
  });
  return { auth, pool };
}
