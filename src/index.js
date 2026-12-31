import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { getPool } from './db/client.js';
import { startKeepalive } from './keepalive.js';
import { startReservationExpiryScheduler } from './jobs/reservation-expiry.js';
import { startDeliveryWorker } from './communication/telegram.js';

const env = loadEnv();
const app = createApp({ corsAllowedOrigins: env.CORS_ALLOWED_ORIGINS });

app.listen(env.PORT, () => {
  console.log(`cosmatic listening on :${env.PORT} (${env.NODE_ENV})`);
  startKeepalive();
  // Env-gated (default on in production); see src/jobs/reservation-expiry.js.
  startReservationExpiryScheduler({
    pool: process.env.DATABASE_URL ? getPool() : null,
  });
  // Telegram outbox worker; no-op without TELEGRAM_BOT_TOKEN.
  startDeliveryWorker({ pool: process.env.DATABASE_URL ? getPool() : null });
});
