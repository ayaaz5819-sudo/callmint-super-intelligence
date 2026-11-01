# Rotating the SinoRouter key (do this before public launch, and after any suspected leak)
1. **Create a new key** in the SinoRouter dashboard. Do not delete the old one yet.
2. **Put it on the server only:**
   - **Hosted:** in the Render Environment tab, set `SINOROUTER_API_KEY`.
   - **Phone:** start the backend with `scripts/start-phone.sh` and paste the key at its hidden prompt.
   - **Never** put it in a file in the project, a chat, a screenshot or Git.
3. **Restart the backend.** Open `/api/health`: it shows the provider and model, never the key, and costs nothing.
4. **Revoke the old key** in the SinoRouter dashboard.
5. **Check nothing kept a copy:**
   - run `grep -rn "sk-" ~/callmint-contact/callmint-builder-m3 --include=*.js --include=*.mjs --include=*.json --include=*.html` (it should find nothing);
   - if you ever typed the key into a command line, clear the Termux history with `history -c`.
6. **Confirm the old key is gone** by checking the dashboard's usage page: no new usage should appear on it.
