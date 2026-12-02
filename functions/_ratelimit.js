/**
 * Rate limiting shared by every API Function.
 *
 * Two layers, both best-effort:
 *
 *   1. Per key (usually the client IP) over a sliding window, so one visitor
 *      cannot hammer an endpoint.
 *   2. Per isolate, at a much higher ceiling, so a distributed burst cannot
 *      burn the whole daily budget of Resend sends or HIBP lookups.
 *
 * Neither layer is authoritative: Cloudflare may run many isolates, and each
 * one keeps its own counters. The authoritative limit is the zone rate-limiting
 * rule that sits in front of /api/ (see README). This code exists so a single
 * isolate, a preview deployment, or a local `wrangler pages dev` is still
 * bounded if that rule is missing or misconfigured.
 */

/**
 * @param {object} options
 * @param {number} options.maxPerKey      requests allowed per key per window
 * @param {number} options.windowMs       key window length
 * @param {number} [options.maxGlobal]    requests allowed per isolate per window
 * @param {number} [options.globalWindowMs]
 */
export function createLimiter({ maxPerKey, windowMs, maxGlobal = 0, globalWindowMs = windowMs }) {
  /** @type {Map<string, number[]>} */
  const buckets = new Map();
  let globalStart = Date.now();
  let globalCount = 0;

  return function take(key) {
    const now = Date.now();
    const hits = (buckets.get(key) || []).filter((time) => now - time < windowMs);

    // The key check comes first. Charging the isolate budget before it meant a
    // client could spend the whole hourly ceiling on requests that were then
    // rejected, leaving every other visitor on that isolate with
    // quota_exhausted while nothing had actually been served.
    if (hits.length >= maxPerKey) {
      buckets.set(key, hits);
      return { ok: false, reason: 'key' };
    }

    if (maxGlobal > 0) {
      if (now - globalStart >= globalWindowMs) {
        globalStart = now;
        globalCount = 0;
      }
      if (globalCount >= maxGlobal) {
        buckets.set(key, hits);
        return { ok: false, reason: 'global' };
      }
      globalCount += 1;
    }

    hits.push(now);
    buckets.set(key, hits);

    // Bound memory: an isolate that has seen thousands of distinct clients is
    // either under attack or very popular. Dropping the table only ever makes
    // limiting more lenient for a moment, which is the safe direction.
    if (buckets.size > 5000) buckets.clear();

    return { ok: true };
  };
}

/** Cloudflare sets this on every request; fall back to a shared bucket. */
export function clientKey(request) {
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) return ip;
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}
