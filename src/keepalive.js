/**
 * Keep-alive self-ping for free-tier hosting (Render free web services
 * sleep after ~15 minutes without inbound traffic).
 *
 * When KEEPALIVE_URL is set (e.g. https://cosmatic-api.onrender.com/health),
 * ping it every KEEPALIVE_INTERVAL_MS (default 10 minutes) so the service
 * stays awake 24/7. No-op when the URL is not configured (local dev/tests).
 * A failed ping is logged and ignored — it must never crash the server.
 */
export function startKeepalive({
  url = process.env.KEEPALIVE_URL,
  intervalMs = Number(process.env.KEEPALIVE_INTERVAL_MS) || 10 * 60 * 1000,
  fetchImpl = fetch,
  logger = console,
} = {}) {
  if (!url) return null;
  const ping = async () => {
    try {
      const res = await fetchImpl(url, { method: 'GET' });
      logger.log(`keepalive ping ${url} -> ${res.status}`);
    } catch (err) {
      logger.warn(`keepalive ping failed: ${err.message}`);
    }
  };
  const timer = setInterval(ping, intervalMs);
  timer.unref?.();
  logger.log(`keepalive enabled: ${url} every ${Math.round(intervalMs / 1000)}s`);
  return timer;
}
