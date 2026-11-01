// Spending guards. Counters live in memory and, when a store is given (M3-d), are saved after every change and
// loaded at start-up, so a restart no longer resets them. A damaged or unreadable record stops the backend from starting.
// No login exists yet, so "per user" means per connecting address. Acceptable only while the backend is private.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
export function createBudget({ perClientDaily = 5, dailyUsd = 5, monthlyUsd = 20, usdPerMInput = 0, usdPerMOutput = 0, maxOutputTokens = 2000, estInputTokens = 2500, now = () => new Date(), store = null } = {}) {
  const perClient = new Map();
  let dayKey = '', monthKey = '', daySpend = 0, monthSpend = 0;
  if (store) {                                                // M3-d: restore the saved record; throws if it is damaged
    const st = store.load();
    if (st) { dayKey = st.dayKey; monthKey = st.monthKey; daySpend = st.daySpend; monthSpend = st.monthSpend; for (const [k, v] of Object.entries(st.perClient)) perClient.set(k, v); }
  }
  const state = () => ({ v: 1, dayKey, monthKey, daySpend, monthSpend, perClient: Object.fromEntries(perClient) });
  function persist() { if (store) store.save(state()); }
  const cost = (i, o) => (i * usdPerMInput + o * usdPerMOutput) / 1e6;
  function roll() {
    const d = now(), dk = d.toISOString().slice(0, 10), mk = dk.slice(0, 7);
    if (dk !== dayKey) { dayKey = dk; daySpend = 0; perClient.clear(); }
    if (mk !== monthKey) { monthKey = mk; monthSpend = 0; }
  }
  return {
    maxOutputTokens,
    /** Call BEFORE contacting a provider. Reserves the worst-case cost. */
    reserve(client) {
      roll();
      const used = perClient.get(client) || 0;
      if (used >= perClientDaily) return { ok: false, code: 'rate_limited', message: `Daily limit of ${perClientDaily} AI drafts reached.` };
      // Up to 2 attempts. Output is reserved at 4x the cap (patch 5): a live Qwen call returned 2,497 output tokens
      // against a 2,000-token cap (hidden reasoning), so 2x could under-reserve a two-attempt worst case.
      const worst = cost(estInputTokens * 2, maxOutputTokens * 4);
      if (daySpend + worst > dailyUsd) return { ok: false, code: 'budget_exhausted', message: 'Daily AI budget reached.' };
      if (monthSpend + worst > monthlyUsd) return { ok: false, code: 'budget_exhausted', message: 'Monthly AI budget reached.' };
      perClient.set(client, used + 1); daySpend += worst; monthSpend += worst;
      try { persist(); } catch {                              // could not record the spend: undo and refuse, never spend unrecorded
        if (used) perClient.set(client, used); else perClient.delete(client); daySpend -= worst; monthSpend -= worst;
        return { ok: false, code: 'budget_exhausted', message: 'The spending record could not be saved, so AI is paused.' };
      }
      return { ok: true, worst };
    },
    /** Call AFTER: replaces the reservation with the real cost. */
    settle(reservation, usage = {}) {
      const real = cost(usage.inputTokens || 0, usage.outputTokens || 0);
      daySpend += real - reservation.worst; monthSpend += real - reservation.worst;
      try { persist(); } catch { /* the reservation (worst case) is already saved, so the record can only over-count */ }
    },
    /** M3-f: call AFTER a timeout. The aborted attempt reports no usage but may still be billed, so it is charged a
     *  cautious estimate (estimated input + 2x the output cap, as seen with hidden reasoning) on top of the known usage
     *  of finished attempts. Never more than was reserved, so nothing piles up beyond the normal worst case. */
    settleTimedOut(reservation, usage = {}, unknownAttempts = 1) {
      const n = Math.max(0, Math.min(2, unknownAttempts | 0));
      const est = cost((usage.inputTokens || 0) + estInputTokens * n, (usage.outputTokens || 0) + maxOutputTokens * 2 * n);
      const charge = Math.min(reservation.worst, est);
      daySpend += charge - reservation.worst; monthSpend += charge - reservation.worst;
      try { persist(); } catch { /* the full reservation is already saved, so the record can only over-count */ }
      return charge;
    },
    snapshot() { roll(); return { daySpend, monthSpend, clients: perClient.size }; },
  };
}

/** M3-d: a ledger file. Written to a temporary file and renamed, readable by this user only. load() returns null if
 *  the file does not exist yet, and throws if it exists but is unreadable or damaged (the backend then refuses to start). */
const DAY = /^\d{4}-\d{2}-\d{2}$|^$/, MONTH = /^\d{4}-\d{2}$|^$/;
export function createFileStore(file) {
  return {
    file,
    load() {
      if (!existsSync(file)) return null;
      let st;
      try { st = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Spending record ${file} is unreadable or damaged. AI stays off until it is fixed or removed.`); }
      const okNum = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
      const good = st && st.v === 1 && DAY.test(st.dayKey) && MONTH.test(st.monthKey) && okNum(st.daySpend) && okNum(st.monthSpend)
        && st.perClient && typeof st.perClient === 'object' && !Array.isArray(st.perClient) && Object.values(st.perClient).every(n => Number.isInteger(n) && n >= 0);
      if (!good) throw new Error(`Spending record ${file} is damaged. AI stays off until it is fixed or removed.`);
      return st;
    },
    save(st) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(st), { mode: 0o600 });
      renameSync(tmp, file);
    },
  };
}
