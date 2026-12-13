// =============================================================================
// Prisma client singleton with graceful degradation.
//
// The app is fully functional WITHOUT a database (in-memory workflow engine).
// When DATABASE_URL is present (e.g. a Neon PostgreSQL connection string), the
// grievance lifecycle is additionally persisted to Postgres and hydrated on
// boot so data survives restarts/redeploys. If the DB is unreachable, every
// write is best-effort and never breaks the live request path.
// =============================================================================
import { PrismaClient } from '@prisma/client';

/** True when a DATABASE_URL is configured. Read lazily so dotenv.config() runs first. */
export function isDbEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

let client: PrismaClient | null = null;
let warnedDown = false;

/** Returns the shared PrismaClient, or null when no DATABASE_URL is configured. */
export function getPrisma(): PrismaClient | null {
  if (!isDbEnabled()) return null;
  if (!client) {
    client = new PrismaClient({ log: ['warn', 'error'] });
  }
  return client;
}

/** Log a DB failure once per process so a down database doesn't spam the logs. */
export function noteDbFailure(context: string, err: unknown): void {
  if (warnedDown) return;
  warnedDown = true;
  const msg = err instanceof Error ? err.message : String(err);
  console.warn(
    `[db] PostgreSQL unavailable (${context}): ${msg}. ` +
      `Continuing with in-memory store; persistence is disabled until the DB is reachable.`
  );
}
