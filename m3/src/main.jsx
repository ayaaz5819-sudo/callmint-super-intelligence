import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Puck } from '@puckeditor/core';
import '@puckeditor/core/no-external.css';
import './theme.css';
import './app.css';
import { config } from './blocks.jsx';
import { seedFromIdea, seedFromPlan, planFromIdea, DEFAULT_INPUT, KINDS } from './seed.js';
import { loadSaved, save, pushHistory, loadHistory, takeFromHistory } from './storage.js';
import { validateProject } from './schema.js';
import { exportHtml, exportJson, fileName, initDownloads, saveFile } from './export.js';
import { requestAiDraft, requestAiPlan, reasonText, getProviderInfo, TRANSPORT } from './ai-client.js';
import { PlanReview } from './PlanReview.jsx';
import { FAKE_SCENARIOS } from '../shared/fake-provider.js';

initDownloads();

function Wordmark() {
  return <img className="brand-logo" src="/brand/callmint-logo-header.png" alt="CallMint.si — Super Intelligence" />;
}

function IdeaDialog({ open, onClose, onCreate }) {
  const ref = useRef(null);
  const [form, setForm] = useState(DEFAULT_INPUT);
  const [useAi, setUseAi] = useState(false);
  const [scenario, setScenario] = useState('valid');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(null);
  const [review, setReview] = useState(null); // { plan, source } while reviewing a plan
  useEffect(() => { if (!open) setReview(null); }, [open]);
  useEffect(() => { if (open && useAi) getProviderInfo().then(setInfo); }, [open, useAi]);
  const real = info && info.ok && info.isRealAI;
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  // M3-c: reset all four idea fields to the documented defaults (src/seed.js DEFAULT_INPUT), so text from an earlier idea cannot leak into a new draft
  const clearForm = () => { setForm({ ...DEFAULT_INPUT }); setErr(''); };
  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    if (form.idea.trim().length < 8) { setErr('Describe your idea in at least 8 characters.'); return; }
    setErr(''); setBusy(true);
    try { await onCreate(form, useAi ? { scenario: real ? undefined : scenario } : null); } finally { setBusy(false); }
  };
  const makePlan = async () => {
    if (busy) return;
    if (form.idea.trim().length < 8) { setErr('Describe your idea in at least 8 characters.'); return; }
    setErr(''); setBusy(true);
    try {
      const r = await requestAiPlan(form, { scenario: real ? undefined : scenario });
      if (r.ok) setReview({ plan: r.plan, source: r.isRealAI ? `Suggested by real AI (${r.provider}). Check it carefully.` : 'Suggested by the fake provider (test only, no real AI).' });
      else setReview({ plan: planFromIdea(form), source: `AI plan not used: ${reasonText(r.error)}. This is a template plan.` });
    } finally { setBusy(false); }
  };
  const buildFromPlan = async plan => {
    setBusy(true);
    try { await onCreate(form, { scenario: real ? undefined : scenario, plan }); } finally { setBusy(false); }
  };
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }} aria-labelledby="idea-title">
      {review ? <PlanReview key={JSON.stringify(review.plan)} initial={review.plan} source={review.source} busy={busy} onBack={() => setReview(null)} onBuild={buildFromPlan} /> :
      <form onSubmit={submit}>
        <h2 id="idea-title">Start from your idea</h2>
        <p className="hint">This fills the editor with a first draft. It replaces the current page.</p>
        <label>What do you want to build?<textarea name="idea" value={form.idea} onChange={set('idea')} maxLength={300} rows={3} /></label>
        <label>App type<select name="kind" value={form.kind} onChange={set('kind')}>
          {Object.entries(KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
        <label>Who will use it?<input name="audience" value={form.audience} onChange={set('audience')} maxLength={160} /></label>
        <label>Important features (one per line)<textarea name="features" value={form.features} onChange={set('features')} maxLength={800} rows={4} /></label>
        <label className="check"><input type="checkbox" name="useAi" checked={useAi} onChange={e => setUseAi(e.target.checked)} /> Write the content with AI</label>
        {useAi ? (
          real ? (
            <div className="ai-box" data-testid="ai-real">
              <p className="hint"><strong>Real AI: {info.provider === 'sinorouter' ? 'SinoRouter' : info.provider}{info.model ? `, model ${info.model}` : ''}.</strong> Each draft costs a small amount of credit. Your idea text goes to CallMint&rsquo;s private backend on this device, then to SinoRouter and the Qwen model. Use test details only, nothing private.</p>
            </div>
          ) : (
            <div className="ai-box">
              <p className="hint">Test version: a <strong>fake provider</strong> writes fixed sample content. No real AI is used and nothing leaves {TRANSPORT === 'inline-demo' ? 'this page' : 'your computer'}. When a real AI is added later, your idea text will go to CallMint&rsquo;s backend and then to the chosen AI company.</p>
              <label>Test scenario<select name="scenario" value={scenario} onChange={e => setScenario(e.target.value)}>
                {FAKE_SCENARIOS.map(x => <option key={x} value={x}>{x === 'valid' ? 'valid (normal answer)' : x}</option>)}
              </select></label>
            </div>
          )
        ) : <p className="hint">Without AI, simple templates in your browser write the draft.</p>}
        <p className="err" role="alert">{err}</p>
        <div className="row">
          {useAi ? <button type="button" className="primary" disabled={busy} onClick={makePlan}>{busy ? 'Planning…' : 'Create plan'}</button> : null}
          <button type="submit" className={useAi ? '' : 'primary'} disabled={busy}>{busy ? 'Writing…' : 'Create draft'}</button>
          <button type="button" onClick={clearForm} disabled={busy}>Clear form</button>
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
        {useAi ? <p className="hint">Create plan lets you review and edit the plan first. Create draft writes the page straight away.</p> : null}
      </form>}
    </dialog>
  );
}

// M3-e: earlier versions of the page, kept in this browser
const versionLabel = d => { const p = ((d.content || [])[0] || {}).props || {}; const t = [p.title, p.heading, p.name, p.headline].find(x => typeof x === 'string' && x.trim()); return (t || 'Untitled page').slice(0, 60); };
function HistoryDialog({ open, onClose, onOpen }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); else if (!open && d.open) d.close(); }, [open]);
  const items = open ? loadHistory() : [];
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="hist-title" onClose={onClose} data-testid="versions">
      <h2 id="hist-title">Versions</h2>
      <p>Earlier pages are kept here, in this browser only, whenever a new draft, an import or an older version replaces the page. Opening one keeps the page you have now.</p>
      {items.length ? <ul className="versions">{items.map(it => (
        <li key={it.index + '-' + it.savedAt}><span>{versionLabel(it.data)} · {(it.data.content || []).length} blocks · {new Date(it.savedAt).toLocaleString()}</span> <button onClick={() => onOpen(it.index)}>Open</button></li>
      ))}</ul> : <p>No earlier versions yet.</p>}
      <div className="row"><button onClick={onClose}>Close</button></div>
    </dialog>
  );
}

function ExportDialog({ open, onClose, getData, notify }) {
  const ref = useRef(null);
  const [code, setCode] = useState('');
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) { setCode(''); d.showModal(); } else if (!open && d.open) d.close();
  }, [open]);
  const run = async (kind) => {
    const data = getData();
    const text = kind === 'html' ? exportHtml(data) : exportJson(data);
    const r = await saveFile(fileName(data, kind), text, kind === 'html' ? 'text/html' : 'application/json');
    notify(r === 'saved' ? `${kind.toUpperCase()} file saved.` : r === 'declined' ? 'Download cancelled.' : 'Download is not available here. Use “Show HTML” and copy it instead.');
  };
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} aria-labelledby="export-title">
      <h2 id="export-title">Export</h2>
      <p className="hint">HTML is one self-contained file with no scripts. It opens in any browser. Project JSON can be imported back into this builder.</p>
      <div className="row">
        <button className="primary" data-testid="export-html" onClick={() => run('html')}>Download HTML</button>
        <button data-testid="export-json" onClick={() => run('json')}>Download project JSON</button>
        <button onClick={() => setCode(exportHtml(getData()))}>Show HTML</button>
      </div>
      {code ? <textarea className="code" readOnly value={code} aria-label="Exported HTML" rows={8} onFocus={e => e.target.select()} /> : null}
      <div className="row"><button onClick={onClose}>Close</button></div>
    </dialog>
  );
}

function App() {
  // M3-c: remember whether the page was restored from autosave, so the editor can say so
  const [start] = useState(() => { const saved = loadSaved(); return { data: saved || seedFromIdea(DEFAULT_INPUT).data, restored: !!saved }; });
  const initial = start.data;
  const [doc, setDoc] = useState({ data: initial, key: 1 });
  const latest = useRef(initial);
  const timer = useRef(0);
  const [panel, setPanel] = useState(null);
  const [msg, setMsg] = useState(start.restored ? 'Restored your last autosaved page from this browser. Use “Start from idea” for a fresh draft.' : '');
  const fileInput = useRef(null);

  const notify = useCallback(m => { setMsg(m); }, []);
  // M3-e: keep the page being replaced in Versions first, so a new draft or import never destroys work
  const replace = (data, m) => { pushHistory(latest.current); latest.current = data; save(data); setDoc(d => ({ data, key: d.key + 1 })); notify(m); };

  const onChange = useCallback(data => {
    latest.current = data;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { if (!save(data)) setMsg('Autosave is off: this browser blocked storage. Export JSON to keep your work.'); }, 400);
  }, []);
  useEffect(() => {
    const flush = () => { clearTimeout(timer.current); save(latest.current); };
    addEventListener('pagehide', flush);
    return () => removeEventListener('pagehide', flush);
  }, []);

  const onImport = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const v = validateProject(await f.text());
    if (v.ok) replace(v.data, `Imported ${f.name}.`);
    else notify(`Import failed: ${v.errors.slice(0, 3).join(' ')}`);
  };

  return (
    <div className="shell">
      <header className="bar">
        <Wordmark />
        <span className="tag">Visual builder prototype. AI test mode uses a fake provider.</span>
        <nav className="actions" aria-label="Project">
          <button onClick={() => setPanel('idea')}>Start from idea</button>
          <button onClick={() => setPanel('history')}>Versions</button>
          <button onClick={() => fileInput.current && fileInput.current.click()}>Import</button>
          <button className="primary" onClick={() => setPanel('export')}>Export</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={onImport} data-testid="import-input" />
        </nav>
      </header>
      <p className="status" role="status" aria-live="polite">{msg}</p>
      <div className="editor">
        <Puck
          key={doc.key}
          config={config}
          data={doc.data}
          onChange={onChange}
          headerTitle="Page editor"
          iframe={{ enabled: false }}
          height="100%"
          overrides={{ headerActions: () => <span className="saved-note">Autosaves in this browser</span> }}
        />
      </div>
      <IdeaDialog open={panel === 'idea'} onClose={() => setPanel(null)} onCreate={async (input, ai) => {
        if (ai && ai.plan) {
          const r = await requestAiDraft({ ...input, plan: ai.plan }, { scenario: ai.scenario });
          setPanel(null);
          if (r.ok) return replace(r.data, r.isRealAI ? `Page written by real AI (${r.provider}) from your plan. Check every word: AI can make mistakes.` : `Page written by the ${r.provider} provider from your plan (test only, no real AI).`);
          return replace(seedFromPlan(ai.plan, input.kind), `AI page not used: ${reasonText(r.error)}. Built the page from your plan with templates instead.`);
        }
        if (ai) {
          const r = await requestAiDraft(input, { scenario: ai.scenario });
          setPanel(null);
          if (r.ok) return replace(r.data, r.isRealAI ? `Draft written by real AI (${r.provider}). Check every word: AI can make mistakes.` : `Draft written by the ${r.provider} provider (test only, no real AI). Review every word before publishing.`);
          const { data } = seedFromIdea(input);
          return replace(data, `AI draft not used: ${reasonText(r.error)}. Loaded the template draft instead.`);
        }
        const { data, notes } = seedFromIdea(input);
        setPanel(null);
        replace(data, ['Draft created from your idea.', ...notes].join(' '));
      }} />
      <ExportDialog open={panel === 'export'} onClose={() => setPanel(null)} getData={() => latest.current} notify={notify} />
      <HistoryDialog open={panel === 'history'} onClose={() => setPanel(null)} onOpen={i => { const d = takeFromHistory(i); setPanel(null); if (d) replace(d, 'Opened an earlier version. The page you had open is kept in Versions.'); else notify('That version could not be opened.'); }} />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
