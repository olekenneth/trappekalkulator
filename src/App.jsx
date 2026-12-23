import { useCallback, useEffect, useMemo, useState } from 'react';
import { InputForm } from './components/InputForm';
import { StairDiagram } from './components/StairDiagram';
import { Alternatives, Checks, KeyNumbers, Stringer } from './components/Results';
import { design } from './core/stair';
import { parse, sanitize, serialize } from './core/urlstate';
import { detectLanguage, formatter, translations } from './i18n';
import './App.css';

function App() {
  const [state, setState] = useState(() => parse(window.location.search));
  const [lang, setLang] = useState(detectLanguage);
  const [copied, setCopied] = useState(false);

  const update = useCallback((changes) => setState((prev) => sanitize({ ...prev, ...changes })), []);
  const t = useCallback((key) => translations[lang][key] ?? key, [lang]);
  const f = useMemo(() => formatter(lang, state.unit), [lang, state.unit]);
  const d = useMemo(() => design(state), [state]);

  // The address always describes the stair on the screen, so it can be copied or bookmarked as it is.
  useEffect(() => {
    window.history.replaceState({}, '', `${window.location.pathname}?${serialize(state)}`);
  }, [state]);

  useEffect(() => {
    document.documentElement.lang = lang === 'no' ? 'nb' : 'en';
    document.title = lang === 'no' ? 'Trappekalkulator – opptrinn, inntrinn, vange og TEK17' : 'Stair Calculator – risers, goings, stringer and code check';
  }, [lang]);

  const switchLanguage = () => {
    const next = lang === 'no' ? 'en' : 'no';
    try {
      window.localStorage.setItem('lang', next);
    } catch {
      // not remembered, that is all
    }
    setLang(next);
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t('share'), window.location.href);
    }
  };

  const today = new Date().toLocaleDateString(lang === 'no' ? 'nb-NO' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>{t('title')}</h1>
          <p className="subtitle">{t('subtitle')}</p>
        </div>
        <div className="top-actions no-print">
          <button type="button" className="ghost" onClick={switchLanguage} data-testid="lang">
            {t('language')}
          </button>
        </div>
        <p className="print-only">{today}</p>
      </header>

      <main className="layout">
        <div className="no-print">
          <InputForm state={state} update={update} d={d} t={t} f={f} />
          <div className="actions">
            <button type="button" onClick={() => window.print()}>
              {t('print')}
            </button>
            <button type="button" className="ghost" onClick={share} data-testid="share">
              {copied ? t('shared') : t('share')}
            </button>
          </div>
        </div>

        <div className="output">
          <section className="card diagram">
            <StairDiagram d={d} f={f} t={t} />
          </section>
          <KeyNumbers d={d} t={t} f={f} />
          <Checks d={d} t={t} f={f} />
          <Alternatives d={d} t={t} f={f} choose={(n) => update({ risers: n })} />
          <Stringer d={d} t={t} f={f} />
        </div>
      </main>

      <footer>
        <p className="no-print">{t('footer')}</p>
        <p className="print-only">
          {t('printedFrom')} {window.location.host}
        </p>
      </footer>
    </div>
  );
}

export default App;
