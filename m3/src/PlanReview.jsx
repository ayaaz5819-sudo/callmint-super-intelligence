// M3-a: review and edit a plan before the page is written. Phone-friendly: buttons instead of drag.
import { useState } from 'react';
import { BLOCK_TYPES } from '../shared/page-schema.js';
import { PLAN_LIMITS, validatePlan } from '../shared/plan-schema.js';

const LABELS = { Hero: 'Hero (top of page)', Features: 'Features', Pricing: 'Pricing', BookingForm: 'Booking form', FAQ: 'FAQ', Contact: 'Contact' };

export function PlanReview({ initial, source, busy, onBack, onBuild }) {
  const [plan, setPlan] = useState(initial);
  const [errors, setErrors] = useState([]);
  const set = (k, v) => setPlan(p => ({ ...p, [k]: v }));
  const setFeature = (i, v) => set('features', plan.features.map((f, j) => (j === i ? v : f)));
  const move = (i, d) => { const b = plan.blocks.slice(); [b[i], b[i + d]] = [b[i + d], b[i]]; set('blocks', b); };
  const unused = BLOCK_TYPES.filter(t => !plan.blocks.includes(t));
  const build = () => {
    const v = validatePlan({ ...plan, features: plan.features.filter(f => f.trim()) });
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors([]); onBuild(v.plan);
  };
  return (
    <div className="plan" data-testid="plan-review">
      <h2 id="idea-title">Review your plan</h2>
      <p className="hint">{source} Change anything, then build the page. Nothing is built until you tap <strong>Build page from plan</strong>.</p>
      <label>Name<input name="planName" value={plan.name} maxLength={PLAN_LIMITS.name} onChange={e => set('name', e.target.value)} /></label>
      <label>Who it is for<input name="planAudience" value={plan.audience} maxLength={PLAN_LIMITS.audience} onChange={e => set('audience', e.target.value)} /></label>
      <label>Problem it solves<textarea name="planProblem" rows={3} value={plan.problem} maxLength={PLAN_LIMITS.problem} onChange={e => set('problem', e.target.value)} /></label>
      <fieldset>
        <legend>First-version features ({plan.features.length}/{PLAN_LIMITS.maxFeatures})</legend>
        {plan.features.map((f, i) => (
          <div className="plan-row" key={i}>
            <input aria-label={`Feature ${i + 1}`} value={f} maxLength={PLAN_LIMITS.feature} onChange={e => setFeature(i, e.target.value)} />
            <button type="button" aria-label={`Remove feature ${i + 1}`} onClick={() => set('features', plan.features.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {plan.features.length < PLAN_LIMITS.maxFeatures ? <button type="button" onClick={() => set('features', [...plan.features, ''])}>Add feature</button> : null}
      </fieldset>
      <fieldset>
        <legend>Page sections, in order</legend>
        <ol className="plan-blocks">
          {plan.blocks.map((b, i) => (
            <li key={b} className="plan-row" data-block={b}>
              <span>{LABELS[b]}</span>
              <button type="button" aria-label={`Move ${LABELS[b]} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" aria-label={`Move ${LABELS[b]} down`} disabled={i === plan.blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" aria-label={`Remove ${LABELS[b]}`} disabled={plan.blocks.length <= 1} onClick={() => set('blocks', plan.blocks.filter(x => x !== b))}>✕</button>
            </li>
          ))}
        </ol>
        {unused.length ? (
          <label>Add a section<select name="addBlock" value="" onChange={e => e.target.value && set('blocks', [...plan.blocks, e.target.value])}>
            <option value="">Choose…</option>
            {unused.map(t => <option key={t} value={t}>{LABELS[t]}</option>)}
          </select></label>
        ) : null}
      </fieldset>
      {errors.length ? <ul className="err" role="alert">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
      <div className="row">
        <button type="button" className="primary" disabled={busy} onClick={build}>{busy ? 'Writing…' : 'Build page from plan'}</button>
        <button type="button" disabled={busy} onClick={onBack}>Back</button>
      </div>
    </div>
  );
}
