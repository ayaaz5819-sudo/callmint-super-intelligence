# CallMint.si — M3-a: idea → reviewed plan → page (scratch prototype)

M3-a adds a reviewable **plan** step. In "Start from idea", tick "Write the content with AI", then:
- **Create plan:** the AI (fake by default) suggests a plan: name, audience, problem, up to 6 features, and 1–6 page sections in order. You can edit everything, remove or reorder sections, then tap **Build page from plan**. The page must use exactly your sections in your order, or it is rejected and retried once.
- **Create draft:** the M2 direct path, unchanged.

**Fallbacks.** A bad or failed AI plan gives you an editable **template plan**. A bad or failed AI page is built **from your plan with templates**.

**Same safety as M2.** The new `POST /api/plan` endpoint uses the same private backend, live gate, spending guards, one retry and strict checks (`shared/plan-schema.js`). Plans and pages count toward the same daily limit, so one full plan-and-page round uses 2 of the 5 daily drafts.

**Retry rules (patches 1–3).** There is still at most one retry, with these limits:
- **No retry after a length cut-off.** If the AI was cut off by the output cap (finish reason `length`), retrying with the same cap would be cut off again, so it doesn't retry.
- **No retry without enough time.** It retries only if at least 40% of the time budget is left (18 s of 45 s for real AI; change with `AI_MIN_RETRY_MS`). Otherwise it falls back right away instead of starting a doomed second call.
- **Logging.** The log line now adds `finish` and `stop` (short code words only). It never contains text, prompts or keys.
- **Compact answers.** Page answers are requested as compact single-line JSON. Validation is unchanged.

**Experimental thinking switch (patch 4), OFF by default.**
- **What it does:** `SINOROUTER_DISABLE_THINKING=on` (exactly `on`) adds `"enable_thinking": false` to SinoRouter requests for both plans and pages. The aim is to stop qwen3.8-flash's hidden reasoning, the likely cause of the 45 s page timeout.
- **Status:** SinoRouter does **not** document this field. It is Qwen's own-cloud form of the switch.
- **If SinoRouter rejects it,** the call fails fast and the template fallback is used. **If it ignores it,** `outTok` in the log will not drop.
- **Live testing:** it has not been tested live, and that needs separate approval.

**Stricter budget reservation (patch 5).** Before each call, the guard now reserves 4× the output cap instead of 2×: $0.037 instead of $0.021 per request at the assumed prices. That's because output was seen exceeding the cap.
- **Daily:** the 5/day limit still triggers first.
- **Monthly:** about 1–2 fewer drafts at the very end of a month.
- **Very small caps:** any cap below $0.037 blocks every request (it fails closed).

**Answer parsing (parser fix).** An AI answer is accepted as plain JSON, optionally after **one** leading `<think>…</think>` block, and/or inside **one** code fence that opens at the very start and closes at the very end (same line or several).
- **Still rejected:** prose before or after the JSON, several JSON values, broken or unclosed JSON or fences, a second think block, and a think block with nothing after it.
- **Schema rules unchanged:** whatever remains must pass strict `JSON.parse`, then all the existing schema rules.
- **Diagnostics:** when an answer is rejected, the log adds `shape` (one of `empty`, `json`, `fence`, `think`, `prose`, `other`) and `len` (its character count). It never contains the text itself.

**Network diagnostics.** When SinoRouter can't be reached (`provider_unreachable`), the log now adds `net`, one of `dns`, `connect_timeout`, `refused`, `reset`, `tls`, `redirect` or `network`. It's a fixed category word, never the error text.

**Phone network check:** `node scripts/check-network.mjs`
- **What it does:** DNS lookups and an encrypted (TLS) handshake over IPv4 and IPv6, against `api.sinorouter.ai`, with `example.com` and `google.com` as controls.
- **Cost-free:** no HTTP request, no API key, no credits.
- **Output:** a plain-language verdict: `reachable`, `dns`, `filtered`, `sinorouter_unreachable` or `no_internet`.

**JSON diagnostics (diagnosis only; acceptance unchanged).** When an answer is rejected as "not valid JSON", the log adds two fields:
- `jsonIssue`: one of `trailing_text`, `trailing_comma`, `bad_quotes`, `bad_string`, `unexpected_end` or `other_syntax`;
- `jsonAt`: `start`, `middle` or `end`.

They are fixed words only, never answer text. They say *how* the answer breaks strict JSON, so the next fix can be targeted.

**No invented contact details.** After validation, AI pages always get these changes, on the backend and again in the browser:
- phone numbers are cleared;
- every email becomes `hello@example.com`;
- `mailto:` links point to that placeholder.

You enter real details in the editor. The log's `contactsCleared` field counts the changes.
- *Limitation:* contact details written inside ordinary sentences are not detected.

**Retry diagnostics.** When an attempt fails (including when the retry then succeeds), the log records the first failure:
- `retryKind`: `not_json`, `plan_order` or `schema`;
- `retryShape`, `retryIssue` and `retryAt`.

They are fixed words only, never text.

**Unchanged:** fake is the default provider. SinoRouter is used only behind the live gate.

---

# CallMint.si — M2-c: SinoRouter provider (scratch prototype)

M2-c adds **SinoRouter** (`https://api.sinorouter.ai/v1/chat/completions`, model `qwen3.8-flash`) as an *optional* real-AI provider for "Start from idea → Write the content with AI". Everything from M1 and M2-a is unchanged: the editor, autosave, HTML/JSON export, strict validation, one retry and template fallback.

- **Default provider: `fake`.** No AI, no network, no cost.
- **Real AI starts only when all three are true:** `AI_PROVIDER=sinorouter`, `SINOROUTER_LIVE=on`, and a valid `SINOROUTER_API_KEY` in the backend's environment. The phone start script asks you to type `LIVE` and then the key (hidden).
- **No SDK and no new packages.** The adapter uses Node's built-in `fetch`. The backend loads zero npm packages (guard-tested).

## Tests: what runs where
| Command | What it runs | Android/Termux | Computer (macOS, Linux, Windows) |
|---|---|---|---|
| `npm run test:supported` | both builds + unit tests + guard tests | **Yes** | Yes |
| `npm run test:e2e` | browser tests (real Chromium via Playwright) | **BLOCKED**: Playwright has no browser for Android | Yes, after `npm i -g playwright` and `npx playwright install chromium` |
| `npm test` | everything above | Builds, unit and guard tests run, then it stops with **BROWSER TESTS BLOCKED** (exit code 3) | Yes |

- **Playwright is a test-only tool,** deliberately *not* a project dependency, so the lockfile stays unchanged.
- **Before the browser tests run,** `scripts/check-e2e-runtime.mjs` checks the machine. If they can't run, it prints **BLOCKED** and the reason:
  - `platform`: Android/Termux;
  - `dependency`: Playwright isn't installed;
  - `browser`: Chromium is missing.

  Nothing is skipped and nothing is reported as passed. A BLOCKED result says nothing about the app either way.

## Where the key lives
- **Only in the backend's memory, while it runs.**
  - It is typed hidden into the start script and passed straight to Node, which removes it from its own environment after reading it.
  - It is never written to a file, the ZIP, test files, logs, browser code or any response (all tested).
- **Limit:** the operating system still lists the process's starting environment to the same user. On the phone, that is only Termux itself.
- **The browser never sees the key.** It only talks to our backend at `http://127.0.0.1:8787`.
- **Requests to SinoRouter never follow redirects,** so the key can't be forwarded elsewhere.
- **Later public hosting** would put the key in the host's secret settings. That needs login and a separate security review first, and is not part of M2-c.

## Spending: what protects you, and what does NOT
**Provider-side (strongest):** your SinoRouter key has a **$1 quota with Unlimited Quota OFF**, and a 1-day expiry.

**Software guards in this backend** (conservative defaults for real AI):
- 5 drafts per day per address;
- a $0.25 daily and $1 monthly estimated budget, using prices assumed *higher* than expected ($1 input / $4 output per million tokens);
- a 2,000-token output cap per call;
- at most one retry;
- a 45-second timeout;
- kill switch `AI_ENABLED=false`.

**These software guards are NOT a guaranteed spending cap:**
- They **estimate** cost from token counts. SinoRouter's real prices may differ.
- Counters **reset when the backend restarts.**
- They don't see usage from anywhere else that uses the same key.

The provider-side quota is also a ceiling, not a promise of exact billing. Providers may settle charges with a delay. **Always check the SinoRouter dashboard balance and usage before and after testing.**

## Off switches (fastest first)
1. Untick "Write the content with AI". The template is used, and no call is made.
2. Press **Ctrl+C** in Termux, or close Termux. After that, nothing can call SinoRouter.
3. **Disable or delete the key** in the SinoRouter dashboard. This works even if something else is wrong.

## Phone setup (Termux), after founder approval of a live test
*Fake mode is free and can be tried first. It makes no SinoRouter call.*
1. Download `callmint-builder-m2c-source.zip` to your phone. It contains no key.
2. In Termux, run one at a time:
   - `termux-setup-storage` (tap **Allow**)
   - `pkg install nodejs unzip` (free Termux packages)
   - `cd ~ && unzip -o ~/storage/downloads/callmint-builder-m2c-source.zip`
   - `cd callmint-builder-m2c && bash scripts/start-phone.sh`
3. Choose **1** (fake, default) or **2** (real AI → type `LIVE` → paste the key, which stays hidden).
4. Open **Chrome** on the same phone at `http://127.0.0.1:8787`. Leave Termux running in the background.
5. Start from idea → tick "Write the content with AI" → **Create draft** (once).
6. Back in Termux, the log line shows `inTok` and `outTok` (token numbers only).
7. Press **Ctrl+C**, then check the SinoRouter dashboard balance and usage.

The backend needs Node.js 20 or newer. It is unverified which version Termux installs; check with `node -v`.

## Security note: npm audit is NOT clean (accepted risk, scratch prototype only)
**Finding.** npm audit reports 3 high-severity entries. They all come from one advisory: GHSA-834v-8h66-3h79 / CVE-2026-115895, in `happy-dom` 20.14.6.
- It is code injection in happy-dom's ES-module compiler, which can run code on the host when happy-dom processes untrusted JavaScript.
- It affects versions 17.0.0 up to (not including) 21.0.4. The only fixed version is 21.0.4, with no 20.x patch.

**Dependency path.**
- `@puckeditor/core` 0.23.0 → `happy-dom` ^20.0.10
- `@puckeditor/core` → `@tiptap/html` 3.32.0 → `happy-dom` ^20.8.9

On 24 Oct 2026, neither Puck (including its 0.24 pre-release) nor tiptap allowed happy-dom 21.

**Installed vs executed.**
- **It IS installed** as a production dependency (it is under Puck's `dependencies`, not `devDependencies`).
- **It is NOT executed by this prototype:**
  - `@tiptap/html` has a browser build and a Node.js build. Vite uses the browser build, which does not use happy-dom.
  - Puck loads tiptap only for rich-text fields, which our six blocks do not have.
  - The backend loads no npm packages at all.
  - Browser tests run in real Chromium, not happy-dom.
- Even if tiptap's Node.js build ran, it creates happy-dom with JavaScript evaluation switched off. That this blocks *this* advisory is an inference, not a vendor statement.

**Guard tests** (`npm run test:guards`), each with a negative control proving it can fail:
1. **`tests/guards/bundle-guard.test.mjs`:**
   - re-runs both real Vite builds and fails if any bundled module comes from `happy-dom` or tiptap's server build;
   - also scans the output for happy-dom text markers.
   - *Limit:* it covers this project's current build configuration only, and it does not remove the package or fix the advisory.
2. **`tests/guards/backend-guard.test.mjs`:**
   - follows every import from `backend/server.mjs`, and fails on any npm package or code it cannot read statically (`require`, `createRequire`, non-literal `import()`);
   - starts the real backend with a Node module hook, serves real requests (health, valid draft, error, timeout, retry) and fails if anything is loaded from `node_modules`.
   - *Limit:* the runtime layer only sees code paths that actually ran, and neither layer covers code added outside `backend/` later.

**Rules until resolved.**
- Never render Puck pages on a server (no server-side `Render`).
- Never feed untrusted HTML or JavaScript to happy-dom.
- Keep the backend private on 127.0.0.1.

**Gate before any repository move or deployment** (needs separate founder approval):
1. Re-run npm audit.
2. If Puck and tiptap still require happy-dom 20.x, test an override to 21.0.4 (eligible under the 14-day rule from 3 Nov 2026), including a direct test of tiptap's server path.

## Rollback
- **Stop real AI:** Ctrl+C, or restart with option 1 (fake). Disable the key in the SinoRouter dashboard.
- **Remove M2-c:** delete the `callmint-builder-m2c` folder. M1 and M2-a are separate, unchanged copies.
- **Turn the AI off:** leave the switch off, or set `AI_ENABLED=false`.
- **Remove M2-a completely:** use the approved M1 package (`callmint-builder-m1-source.zip`). It is unchanged.

Nothing here is in the GitHub repo.
