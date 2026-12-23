import { passes } from '../core/stair';

const Item = ({ label, value, help, id }) => (
  <div className="item">
    <dt>{label}</dt>
    <dd data-testid={id}>
      {value}
      {help && <small>{help}</small>}
    </dd>
  </div>
);

export function KeyNumbers({ d, t, f }) {
  return (
    <section className="card">
      <h2>{t('result')}</h2>
      <dl className="key">
        <Item id="riser" label={t('riser')} value={`${f.n(d.riser, 1)} mm`} help={`× ${d.risers}`} />
        <Item id="going" label={t('going')} value={`${f.n(d.going, 1)} mm`} help={`× ${d.goings}`} />
        <Item id="formula" label={t('formula')} value={f.mm(d.formula)} />
        <Item id="pitch" label={t('pitch')} value={f.deg(d.angle)} />
        <Item id="run" label={t('totalRun')} value={f.len(d.run)} />
        <Item id="height" label={t('totalHeight')} value={f.len(d.height)} />
      </dl>
    </section>
  );
}

export function Checks({ d, t, f, applyFix }) {
  const ok = passes(d);
  return (
    <section className={`card checks ${ok ? 'ok' : 'bad'}`} data-testid="checks" data-ok={ok}>
      <h2>{d.profile.tek ? t('checksTitleTek') : t('checksTitleAdvice')}</h2>
      <p className="verdict">{ok ? `✓ ${t('allOk')}` : `⚠ ${t('notOk')}`}</p>
      <ul>
        {d.checks.map((c) => (
          <li key={c.id} className={c.ok ? 'pass' : c.kind === 'krav' ? 'fail' : 'warn'} data-check={c.id} data-ok={c.ok}>
            <span className="mark" aria-hidden="true">
              {c.ok ? '✓' : c.kind === 'krav' ? '✕' : '!'}
            </span>
            <span>
              {t(`check_${c.id}`)(c, f)}
              <small>
                {t(`kind_${c.kind}`)}
                {c.ref ? ` · TEK17 ${c.ref}` : ''}
              </small>
            </span>
          </li>
        ))}
      </ul>
      {d.fix && (
        <p className="fix" data-testid="fix">
          {t('fixText')(d.fix, f)}{' '}
          {d.input.mode === 'hl' && (
            <button type="button" className="link no-print" onClick={() => applyFix(d.fix)}>
              {t('fixUse')(d.fix, f)}
            </button>
          )}
        </p>
      )}
      <p className="help">{t('disclaimer')}</p>
      <p className="help">
        <a href="https://www.dibk.no/regelverk/byggteknisk-forskrift-tek17/12/iii/12-14" target="_blank" rel="noreferrer">
          {t('source')}
        </a>
      </p>
    </section>
  );
}

export function Alternatives({ d, t, f, choose }) {
  const list = d.alternatives.filter((a) => Math.abs(a.risers - d.risers) <= 2 || a.risers === d.best);
  if (list.length < 2) return null;
  return (
    <section className="card no-print">
      <h2>{t('alternatives')}</h2>
      <p className="help">{t('alternativesHelp')}</p>
      <div className="scroll-x">
      <table className="alts">
        <thead>
          <tr>
            <th>{t('risers')}</th>
            <th>{t('riser')}</th>
            <th>{t('going')}</th>
            <th>2R + G</th>
            <th>{t('pitch')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.risers} className={a.risers === d.risers ? 'current' : ''} data-alt={a.risers} onClick={() => choose(a.risers)}>
              <td>
                <button type="button" className="link" onClick={() => choose(a.risers)}>
                  {a.risers}
                </button>
                {a.risers === d.best && <span className="tag">{t('suggested')}</span>}
              </td>
              <td>{f.n(a.riser, 1)}</td>
              <td>{f.n(a.going, 1)}</td>
              <td>{f.n(a.formula, 0)}</td>
              <td>{f.deg(a.angle)}</td>
              <td className={a.ok ? 'pass' : 'fail'}>{a.ok ? t('fits') : t('fitsNot')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}

export function Stringer({ d, t, f }) {
  const s = d.stringer;
  return (
    <section className="card">
      <h2>{t('stringerTitle')}</h2>
      <dl className="list">
        <Item id="stepAlong" label={t('stepAlong')} value={`${f.n(s.step, 1)} mm`} />
        <Item id="levelCut" label={t('levelCut')} value={f.deg(s.levelCut)} />
        <Item id="plumbCut" label={t('plumbCut')} value={f.deg(s.plumbCut)} />
        <Item id="firstRiser" label={t('firstRiser')} value={`${f.n(s.firstRiser, 1)} mm`} help={t('firstRiserHelp')} />
        <Item id="pitchLength" label={t('pitchLength')} value={f.len(s.pitchLength)} />
        <Item id="boardLength" label={t('boardLength')} value={f.m(s.boardLength)} />
        <Item id="throat" label={t('throat')} value={f.mm(s.throat)} />
      </dl>
      {d.opening && (
        <>
          <h3>{t('openingTitle')}</h3>
          {d.opening.needed ? (
            <dl className="list">
              <Item id="openingLength" label={t('openingLength')} value={f.len(d.opening.length)} />
              <Item id="openingFrom" label={t('openingFrom')} value={f.len(d.opening.from)} help={t('openingFromHelp')} />
              <Item id="headroom" label={t('headroomUsed')} value={f.m(d.opening.headroom)} />
            </dl>
          ) : (
            <p>{t('openingNone')}</p>
          )}
        </>
      )}
    </section>
  );
}
