// C1: hosted mode. Local mode (the default) is unchanged: 127.0.0.1 only, no accounts, file ledger.
// Hosted mode (APP_MODE=hosted) listens publicly ONLY when every required secret is present, and keeps AI locked
// until accounts exist (C2). Node built-ins only.
export function hostedSettings(env) {
  return {
    mode: env.APP_MODE === 'hosted' ? 'hosted' : 'local',
    sessionSecret: env.SESSION_SECRET || '',
    mongoUri: env.MONGODB_URI || '',
    publicOrigin: String(env.PUBLIC_ORIGIN || '').replace(/\/+$/, ''),
  };
}
/** Everything that is wrong with a hosted configuration (empty list = fine, or local mode). Never echoes secret values. */
export function hostedProblems(c) {
  if (c.mode !== 'hosted') return [];
  const p = [];
  if (c.sessionSecret.length < 32) p.push('SESSION_SECRET must be at least 32 characters');
  if (!/^mongodb(\+srv)?:\/\/\S+$/.test(c.mongoUri)) p.push('MONGODB_URI must be a mongodb:// or mongodb+srv:// connection string');
  if (!/^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/i.test(c.publicOrigin)) p.push('PUBLIC_ORIGIN must be the app address starting with https and a colon, for example the app subdomain of callmint.si');
  return p;
}
/** The visitor's address. Hosted: the first X-Forwarded-For entry set by the hosting proxy. Local: the socket address only. */
export function clientIp(req, mode) {
  if (mode === 'hosted') {
    const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (/^[0-9a-f.:]{3,45}$/i.test(f)) return f;
  }
  return req.socket.remoteAddress || 'unknown';
}
export const IDEM_KEY = /^[A-Za-z0-9_-]{8,100}$/;
/** Repeat-request protection: a second request with the same key while the first runs gets "busy"; after a success it
 *  gets the stored answer (no new AI call, no new charge). Failures are forgotten so a retry can run. Bounded in size and time. */
export function createIdempotency({ ttlMs = 10 * 60 * 1000, busyMs = 2 * 60 * 1000, max = 1000, now = () => Date.now() } = {}) {
  const m = new Map();
  const sweep = () => {
    const t = now();
    for (const [k, v] of m) if ((v.done && t - v.at > ttlMs) || (!v.done && t - v.at > busyMs)) m.delete(k);
    while (m.size > max) m.delete(m.keys().next().value);
  };
  return {
    begin(key) { sweep(); const e = m.get(key); if (!e) { m.set(key, { done: false, at: now() }); return { state: 'new' }; } return e.done ? { state: 'replay', body: e.body } : { state: 'busy' }; },
    finish(key, body) { m.set(key, { done: true, at: now(), body }); },
    drop(key) { m.delete(key); },
    size: () => m.size,
  };
}
