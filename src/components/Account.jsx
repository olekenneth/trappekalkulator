import { useEffect, useRef, useState } from 'react';
import { api, loginUrl } from '../account';
import { PRICE_NOK } from '../config';

export function Dialog({ title, onClose, children, testid }) {
  const ref = useRef(null);
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="overlay no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} data-testid={testid}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Asks the visitor to log in, and says what that means: a passkey, no e-mail address. */
export function LoginDialog({ t, onClose, intent }) {
  const go = () => {
    try {
      if (intent) window.sessionStorage.setItem('afterLogin', intent);
    } catch {
      // the stair is in the address anyway; only the reopened dialog is lost
    }
    window.location.href = loginUrl();
  };
  return (
    <Dialog title={t('loginTitle')} onClose={onClose} testid="login-dialog">
      <p>{t(intent === 'pro' ? 'loginWhyPro' : 'loginWhy')}</p>
      <p className="help">{t('loginHow')}</p>
      <div className="actions">
        <button type="button" className="ghost" onClick={onClose}>
          {t('cancel')}
        </button>
        <button type="button" onClick={go} data-testid="login-go">
          {t('loginGo')}
        </button>
      </div>
    </Dialog>
  );
}

export function SaveDialog({ t, onClose, onSave, onDone, suggestion, forPro = false }) {
  const [name, setName] = useState(suggestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(name.trim());
      (onDone ?? onClose)();
    } catch (err) {
      setError(err.code === 'too_many' ? t('tooMany') : t('saveFailed'));
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('saveTitle')} onClose={onClose} testid="save-dialog">
      <form onSubmit={submit}>
        {forPro && <p>{t('saveForPro')}</p>}
        <label htmlFor="draft-name">{t('draftName')}</label>
        <input id="draft-name" className="text-input" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
        {error && <p className="notice error">{error}</p>}
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" disabled={busy || !name.trim()}>
            {t('save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function DraftsDialog({ t, lang, account, current, onOpen, onClose, onSaveAs, onForget }) {
  const [confirmAccount, setConfirmAccount] = useState(false);
  const date = (ms) => new Date(ms).toLocaleString(lang === 'no' ? 'nb-NO' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  const rename = async (d) => {
    const name = window.prompt(t('draftName'), d.name);
    if (name && name.trim() && name.trim() !== d.name) await account.update(d.id, { name: name.trim().slice(0, 80) });
  };
  const remove = async (d) => {
    if (!window.confirm(t(d.pro?.paid ? 'confirmDeletePaid' : 'confirmDelete').replace('{name}', d.name))) return;
    await account.remove(d.id);
    if (current?.id === d.id) onForget();
  };
  const logout = () => {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/auth/logout';
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <Dialog title={t('myStairs')} onClose={onClose} testid="drafts-dialog">
      {account.drafts.length === 0 ? (
        <p>{t('noDrafts')}</p>
      ) : (
        <ul className="drafts">
          {account.drafts.map((d) => (
            <li key={d.id} data-draft={d.name}>
              <div className="name">
                <button type="button" className="link" onClick={() => onOpen(d)}>
                  {d.name}
                </button>
                {current?.id === d.id && <span className="tag">{t('open')}</span>}
                {d.pro?.paid && <span className="tag paid">{t('paidTag')}</span>}
                <small>
                  {t('changed')} {date(d.updatedAt)}
                </small>
              </div>
              <button type="button" className="ghost" onClick={() => rename(d)}>
                {t('rename')}
              </button>
              <button type="button" className="danger" onClick={() => remove(d)}>
                {t('delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button type="button" onClick={onSaveAs}>
          {t('saveAsNew')}
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          {t('close')}
        </button>
      </div>

      <h3>{t('account')}</h3>
      <p className="help">{t('accountAbout')}</p>
      <div className="actions">
        <button type="button" className="ghost" onClick={logout} data-testid="logout">
          {t('logout')}
        </button>
        {confirmAccount ? (
          <button type="button" className="danger" data-testid="delete-account-confirm" onClick={async () => (await account.deleteAccount(), onForget(), onClose())}>
            {t('deleteAccountConfirm')}
          </button>
        ) : (
          <button type="button" className="danger" data-testid="delete-account" onClick={() => setConfirmAccount(true)}>
            {t('deleteAccount')}
          </button>
        )}
      </div>
      {confirmAccount && <p className="help">{account.drafts.some((x) => x.pro?.paid) ? t('deleteAccountWarnPro') : t('deleteAccountWarn')}</p>}
    </Dialog>
  );
}

/** What Pro is and what it costs, and the way to Stripe's payment page. */
export function ProDialog({ t, onClose, open, test, draft }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const buy = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api('POST', '/api/pro/checkout', { draftId: draft.id, returnTo: window.location.pathname + window.location.search });
      window.location.href = url;
    } catch (e) {
      setError(e.code === 'already_pro' ? t('proHave') : t('buyFailed'));
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('proDialogTitle')} onClose={onClose} testid="pro-dialog">
      <div className="pro">
        <p data-testid="pro-for">{t('proFor').replace('{name}', draft.name)}</p>
        <ul>
          <li>{t('proPlan')}</li>
          <li>{t('proWorkshop')}</li>
          <li>{t('proTemplate')}</li>
        </ul>
        <p className="price">{t('proPrice').replace('{price}', PRICE_NOK)}</p>
        <p className="help">
          {t('proTerms')}{' '}
          <a href="/vilkar" target="_blank" rel="noreferrer">
            {t('termsLink')}
          </a>
        </p>
        {!open && <p className="notice">{t('proClosed')}</p>}
        {open && test && (
          <p className="notice" data-testid="test-mode">
            {t('proTestMode')}
          </p>
        )}
        {error && <p className="notice error">{error}</p>}
      </div>
      <div className="actions">
        <button type="button" className="ghost" onClick={onClose}>
          {t('cancel')}
        </button>
        <button type="button" onClick={buy} disabled={busy || !open} data-testid="buy">
          {t('buy').replace('{price}', PRICE_NOK)}
        </button>
      </div>
    </Dialog>
  );
}
