import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { startKeepalive } from './keepalive.js';

const env = loadEnv();
const app = createApp({ corsAllowedOrigins: env.CORS_ALLOWED_ORIGINS });

app.listen(env.PORT, () => {
  console.log(`cosmatic listening on :${env.PORT} (${env.NODE_ENV})`);
  startKeepalive();
});
