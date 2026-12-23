import { useCallback, useEffect, useMemo, useState } from 'react';
import { InputForm } from './components/InputForm';
import { StairDiagram } from './components/StairDiagram';
import { Alternatives, Checks, KeyNumbers, Stringer } from './components/Results';
import { DraftsDialog, LoginDialog, ProDialog, SaveDialog } from './components/Account';
import { useAccount } from './account';
import { PRICE_NOK } from './config';
import { design } from './core/stair';
import { parse, sanitize, serialize } from './core/urlstate';
import { detectLanguage, formatter, translations } from './i18n';
import './App.css';

function App() {
  const [state, setState] = useState(() => parse(window.location.search));
  const [lang, setLang] = useState(detectLanguage);
  const [copied, setCopied] = useState(false);
  const account = useAccount();
  const [dialog, setDialog] = useState(null); // 'login:save' | 'login:pro' | 'save' | 'drafts' | 'pro'
  // The draft that is open, if any: saving writes to it instead of asking for a name.
  const [currentId, setCurrentId] = useState(() => {
    try {
      return window.sessionStorage.getItem('draft');
    } catch {
      return null;
    }
  });
  const [notice, setNotice] = useState(() => {
    const why = new URLSearchParams(window.location.search).get('innlogging');
    return why ? { kind: 'error', key: why === 'avbrutt' ? 'loginCancelled' : why === 'utlopt' ? 'loginExpired' : 'loginFailed' } : null;
  });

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

  const current = account.drafts.find((x) => x.id === currentId) ?? null;
  const dirty = current ? serialize(sanitize(current.data)) !== serialize(state) : false;

  const remember = (id) => {
    setCurrentId(id);
    try {
      if (id) window.sessionStorage.setItem('draft', id);
      else window.sessionStorage.removeItem('draft');
    } catch {
      // only the "which draft is open" memory across reloads is lost
    }
  };

  // What the visitor was about to do when they were sent to log in.
  const loggedIn = Boolean(account.user);
  useEffect(() => {
    if (!loggedIn) return;
    let intent = null;
    try {
      intent = window.sessionStorage.getItem('afterLogin');
      window.sessionStorage.removeItem('afterLogin');
    } catch {
      // nothing to resume
    }
    if (intent === 'save') setDialog('save');
    if (intent === 'pro') setDialog(currentId ? 'pro' : 'save:pro');
    // Only when the login completes; which draft is open is read once, then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  const save = async () => {
    if (!account.user) return setDialog('login:save');
    if (!current) return setDialog('save');
    try {
      await account.update(current.id, { data: state });
      setNotice({ kind: 'good', key: 'saved' });
    } catch {
      setNotice({ kind: 'error', key: 'saveFailed' });
    }
  };

  const saveAs = async (name) => {
    const draft = await account.saveNew(name, state);
    remember(draft.id);
    setNotice({ kind: 'good', key: 'saved' });
    return draft;
  };

  // Back from Stripe: ?pro=ok&session=cs_… (paid, ask the server) or ?pro=avbrutt.
  const [back] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return { pro: q.get('pro'), session: q.get('session') };
  });
  const { confirmPurchase } = account;
  useEffect(() => {
    if (back.pro === 'avbrutt') {
      setNotice({ kind: 'info', key: 'proCancelled' });
    } else if (back.pro === 'ok' && back.session) {
      confirmPurchase(back.session)
        .then((draft) => setNotice(draft?.pro.ok ? { kind: 'good', key: 'proThanks' } : { kind: 'info', key: 'proPending' }))
        .catch(() => setNotice({ kind: 'info', key: 'proPending' }));
    }
  }, [back, confirmPurchase]);

  const [busyPdf, setBusyPdf] = useState(null);
  // The drawings are bought for one saved stair. Saving first makes the server look at the stair that is on the
  // screen; it answers whether the drawings are open for it, and only then is the PDF code fetched at all.
  const download = async (kind) => {
    if (!account.user) return setDialog('login:pro');
    if (!current) return setDialog('save:pro');
    // Another stair than the one the drawings were bought for: say so, and do not save over the one that was paid.
    if (current.pro.paid && Math.abs(d.height - current.pro.height) > 100) {
      return setNotice({ kind: 'info', key: 'proOtherStair', arg: f.len(current.pro.height) });
    }
    setBusyPdf(kind);
    try {
      const draft = await account.update(current.id, { data: state });
      if (draft.pro.ok) {
        const { buildPdf, fileName } = await import('./pdf/build.js');
        buildPdf(kind, d, { lang, name: draft.name, t, f }).save(fileName(kind, draft.name, lang));
      } else if (draft.pro.paid) {
        setNotice({ kind: 'info', key: 'proOtherStair', arg: f.len(draft.pro.height) });
      } else {
        setDialog('pro');
      }
    } catch {
      setNotice({ kind: 'error', key: 'pdfFailed' });
    } finally {
      setBusyPdf(null);
    }
  };

  const openDraft = (draft) => {
    setState(sanitize(draft.data));
    remember(draft.id);
    setDialog(null);
  };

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
          {account.user !== undefined && (
            <>
              <button type="button" onClick={save} data-testid="save" disabled={Boolean(current) && !dirty}>
                {current ? (dirty ? t('saveChanges') : t('savedState')) : t('saveDraft')}
              </button>
              {account.user ? (
                <button type="button" className="ghost" onClick={() => setDialog('drafts')} data-testid="my-stairs">
                  {t('myStairs')} ({account.drafts.length})
                </button>
              ) : (
                <button type="button" className="ghost" onClick={() => setDialog('login:')} data-testid="login">
                  {t('login')}
                </button>
              )}
            </>
          )}
          <button type="button" className="ghost" onClick={switchLanguage} data-testid="lang">
            {t('language')}
          </button>
        </div>
        <p className="print-only">{today}</p>
      </header>

      {current && (
        <p className="current no-print" data-testid="current">
          {t('draft')}: <strong>{current.name}</strong>
          {dirty ? ` · ${t('unsaved')}` : ''}
        </p>
      )}
      {notice && (
        <p className={`notice no-print ${notice.kind}`} role="status" data-testid="notice">
          {typeof t(notice.key) === 'function' ? t(notice.key)(notice.arg) : t(notice.key)}{' '}
          <button type="button" className="link" onClick={() => setNotice(null)}>
            {t('close')}
          </button>
        </p>
      )}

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
          <Checks d={d} t={t} f={f} applyFix={(fix) => update({ run: fix.run, risers: null })} />
          <Alternatives d={d} t={t} f={f} choose={(n) => update({ risers: n })} />
          <Stringer d={d} t={t} f={f} />
          <section className="card pro no-print" data-testid="pro">
            <h2>{t('proTitle')}</h2>
            <p>{t('proIntro')}</p>
            <ul>
              <li>{t('proPlan')}</li>
              <li>{t('proWorkshop')}</li>
              <li>{t('proTemplate')}</li>
            </ul>
            <div className="actions">
              {['plan', 'workshop', 'template'].map((kind) => (
                <button type="button" key={kind} data-pdf={kind} disabled={busyPdf !== null} onClick={() => download(kind)}>
                  {t(`btn_${kind}`)}
                </button>
              ))}
            </div>
            <p className="help" data-testid="pro-status">
              {current?.pro.ok && !dirty ? t('proHave') : t('proPrice').replace('{price}', PRICE_NOK)}
            </p>
          </section>
        </div>
      </main>

      {dialog?.startsWith('login:') && <LoginDialog t={t} intent={dialog.slice(6)} onClose={() => setDialog(null)} />}
      {dialog?.startsWith('save') && (
        <SaveDialog
          t={t}
          forPro={dialog === 'save:pro'}
          suggestion={current ? `${current.name} 2` : t('defaultName').replace('{h}', f.len(d.height))}
          onSave={saveAs}
          onClose={() => setDialog(null)}
          onDone={() => setDialog(dialog === 'save:pro' ? 'pro' : null)}
        />
      )}
      {dialog === 'drafts' && account.user && (
        <DraftsDialog t={t} lang={lang} account={account} current={current} onOpen={openDraft} onClose={() => setDialog(null)} onSaveAs={() => setDialog('save')} onForget={() => remember(null)} />
      )}
      {dialog === 'pro' && account.user && current && <ProDialog t={t} draft={current} open={account.info.pro === 'on'} test={account.info.test} onClose={() => setDialog(null)} />}

      <footer>
        <p className="no-print">
          {t('footer')} <a href="/vilkar">{t('termsLink')}</a>
        </p>
        <p className="print-only">
          {t('printedFrom')} {window.location.host}
        </p>
      </footer>
    </div>
  );
}

export default App;
