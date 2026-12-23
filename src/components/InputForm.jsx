import { NumberField } from './NumberField';

const MODES = [
  ['hl', 'modeHl'],
  ['h', 'modeH'],
  ['ca', 'modeCa'],
];
const PROFILE_IDS = ['dwelling', 'general', 'shared', 'outdoor'];

export function InputForm({ state, update, d, t, f }) {
  const factor = state.unit === 'cm' ? 10 : 1;
  const u = state.unit;
  const len = (field, label, extra = {}) => (
    <NumberField id={field} label={label} value={state[field]} factor={factor} suffix={u} min={1} onChange={(v) => update({ [field]: v })} {...extra} />
  );
  const modeHelp = { hl: 'modeHlHelp', h: 'modeHHelp', ca: 'modeCaHelp' }[state.mode];

  return (
    <form className="inputs" onSubmit={(e) => e.preventDefault()}>
      <div className="row-between">
        <h2>{t('measure')}</h2>
        <div className="segmented small" role="group" aria-label={t('unit')}>
          {['cm', 'mm'].map((x) => (
            <button type="button" key={x} className={u === x ? 'active' : ''} aria-pressed={u === x} onClick={() => update({ unit: x })}>
              {x}
            </button>
          ))}
        </div>
      </div>

      <div className="segmented" role="group">
        {MODES.map(([id, key]) => (
          <button type="button" key={id} data-mode={id} className={state.mode === id ? 'active' : ''} aria-pressed={state.mode === id} onClick={() => update({ mode: id })}>
            {t(key)}
          </button>
        ))}
      </div>
      <p className="help">{t(modeHelp)}</p>

      {state.mode !== 'ca' && len('height', t('height'), { help: t('heightHelp') })}
      {state.mode === 'hl' && len('run', t('run'), { help: t('runHelp') })}
      {state.mode === 'h' && len('going', t('wantedGoing'), { nullable: true, placeholder: `${t('auto')}: ${f.n(d.going / factor, 1)}`, min: 100, max: 1000 })}
      {state.mode === 'ca' && (
        <>
          {len('c', t('stringerLength'))}
          <NumberField id="a" label={t('angle')} value={state.a} suffix="°" min={1} max={89} onChange={(v) => update({ a: v })} />
        </>
      )}

      <div className="field">
        <label htmlFor="profile">{t('profile')}</label>
        <select id="profile" value={state.profile} onChange={(e) => update({ profile: e.target.value })}>
          {PROFILE_IDS.map((p) => (
            <option key={p} value={p}>
              {t(`profile_${p}`)}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="field">
        <legend>{t('top')}</legend>
        {[
          ['floor', 'topFloor', 'topFloorHelp'],
          ['flush', 'topFlush', 'topFlushHelp'],
        ].map(([id, key, help]) => (
          <label key={id} className="radio">
            <input type="radio" name="top" value={id} checked={state.top === id} onChange={() => update({ top: id })} />
            <span>
              {t(key)}
              <small>{t(help)}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="field">
        <label htmlFor="risers">{t('risers')}</label>
        <div className="stepper">
          <button type="button" aria-label="−" onClick={() => update({ risers: Math.max(1, d.risers - 1) })}>
            −
          </button>
          <output id="risers" data-testid="risers">
            {d.risers}
          </output>
          <button type="button" aria-label="+" onClick={() => update({ risers: Math.min(100, d.risers + 1) })}>
            +
          </button>
          {d.auto ? (
            <span className="tag">{t('autoRisersOn')}</span>
          ) : (
            <button type="button" className="link" onClick={() => update({ risers: null })}>
              {t('autoRisersOn')}: {d.best}
            </button>
          )}
        </div>
      </div>

      <details className="more">
        <summary>{t('details')}</summary>
        {len('width', t('width'), { min: 100, max: 5000 })}
        {len('treadThickness', t('treadThickness'), { min: 0, max: 200 })}
        {len('nosing', t('nosing'), { min: 0, max: 100 })}
        {len('stringerWidth', t('stringerWidth'), { min: 50, max: 1000 })}
        <NumberField id="stringers" label={t('stringers')} value={state.stringers} min={1} max={9} onChange={(v) => update({ stringers: Math.round(v) })} />
        {len('ceiling', `${t('ceiling')} (${t('optional')})`, { nullable: true, help: t('ceilingHelp'), max: 20000 })}
      </details>
    </form>
  );
}
