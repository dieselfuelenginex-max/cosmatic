/**
 * Reservation-expiry scheduler (audit BE-10).
 *
 * Periodically releases expired public-checkout stock reservations
 * across all shops via releaseExpiredReservations in platform
 * context (tenant RLS policies allow platform context; the sweep
 * itself is SKIP LOCKED + idempotent, so overlapping instances /
 * the owner endpoint can never double-release).
 *
 * Env gate: RESERVATION_EXPIRY_SCHEDULER_ENABLED
 *   'true'  -> on, 'false' -> off,
 *   unset   -> on in production, off elsewhere.
 * Interval: RESERVATION_EXPIRY_INTERVAL_MS (default 15 min,
 * clamped to >= 60s). Batch: RESERVATION_EXPIRY_BATCH (default
 * 100, clamped 1..500).
 * A failed sweep is logged and ignored — never crash the server.
 * Timer is unref'd so it never keeps the process alive.
 */
import { withPlatformContext } from '../auth/transaction-context.js';
import { releaseExpiredReservations } from '../services/orders.js';

export function schedulerEnabled(env = process.env) {
  const raw = (env.RESERVATION_EXPIRY_SCHEDULER_ENABLED ?? '').trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return env.NODE_ENV === 'production';
}

export function clampIntervalMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 15 * 60 * 1000;
  return Math.max(60 * 1000, Math.floor(n));
}

export function clampBatch(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(500, Math.max(1, Math.floor(n)));
}

export async function runReservationExpirySweep(pool, { batch = 100, now } = {}) {
  return withPlatformContext(pool, (client) =>
    releaseExpiredReservations(client, {
      shopId: null,
      userId: null,
      limit: clampBatch(batch),
      ...(now ? { now } : {}),
    }),
  );
}

export function startReservationExpiryScheduler({
  pool,
  env = process.env,
  logger = console,
  setIntervalImpl = setInterval,
  sweepImpl = runReservationExpirySweep,
} = {}) {
  if (!pool) {
    logger.warn('reservation-expiry scheduler disabled: no database pool');
    return null;
  }
  if (!schedulerEnabled(env)) {
    logger.log('reservation-expiry scheduler disabled by env');
    return null;
  }
  const intervalMs = clampIntervalMs(env.RESERVATION_EXPIRY_INTERVAL_MS);
  const batch = clampBatch(env.RESERVATION_EXPIRY_BATCH);
  let running = false;
  const tick = async () => {
    if (running) return; // overlap guard
    running = true;
    try {
      const result = await sweepImpl(pool, { batch });
      if (result?.count > 0) {
        logger.log(`reservation-expiry sweep released ${result.count} order(s)`);
      }
    } catch (err) {
      logger.warn(`reservation-expiry sweep failed: ${err.message}`);
    } finally {
      running = false;
    }
  };
  const timer = setIntervalImpl(tick, intervalMs);
  timer.unref?.();
  logger.log(
    `reservation-expiry scheduler enabled: every ${Math.round(intervalMs / 1000)}s, batch ${batch}`,
  );
  return { timer, tick, stop: () => clearInterval(timer) };
}
