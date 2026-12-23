// The account side as the page sees it. A visitor who has never logged in makes no request at all: the server sets a
// small hint cookie at login, and only then is /api/me asked.
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  // A host without the Worker (plain static hosting) answers with the front page: that is not our API.
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok || !isJson) throw new ApiError(res.status, data?.error ?? 'unavailable');
  return data;
}

const hasHint = () => /(?:^|;\s*)tk_in=1/.test(document.cookie);

export const loginUrl = () => `/auth/login?til=${encodeURIComponent(window.location.pathname + window.location.search)}`;

export function useAccount() {
  // undefined: not known yet; null: not logged in.
  const [user, setUser] = useState(() => (hasHint() ? undefined : null));
  const [info, setInfo] = useState({ pro: 'off', test: false });
  const [drafts, setDrafts] = useState([]);

  const refresh = useCallback(async () => {
    try {
      const me = await api('GET', '/api/me');
      setUser(me.user);
      setInfo({ pro: me.pro ?? 'off', test: me.test === true });
      if (me.user) setDrafts((await api('GET', '/api/drafts')).drafts);
      return me.user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    // Fetching is exactly what this effect is for; the state is set when the answer arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hasHint()) refresh();
  }, [refresh]);

  const saveNew = useCallback(async (name, data) => {
    const { draft } = await api('POST', '/api/drafts', { name, data });
    setDrafts((list) => [draft, ...list]);
    return draft;
  }, []);

  const update = useCallback(async (id, changes) => {
    const { draft } = await api('PUT', `/api/drafts/${id}`, changes);
    setDrafts((list) => [draft, ...list.filter((d) => d.id !== id)]);
    return draft;
  }, []);

  const remove = useCallback(async (id) => {
    await api('DELETE', `/api/drafts/${id}`);
    setDrafts((list) => list.filter((d) => d.id !== id));
  }, []);

  const deleteAccount = useCallback(async () => {
    await api('DELETE', '/api/me');
    setUser(null);
    setDrafts([]);
  }, []);

  /** Back from Stripe's page: the server asks Stripe about the session and answers with the draft it opened. */
  const confirmPurchase = useCallback(async (session) => {
    const { draft } = await api('POST', '/api/pro/confirm', { session });
    if (draft) setDrafts((list) => list.map((d) => (d.id === draft.id ? draft : d)));
    return draft;
  }, []);

  return { user, info, drafts, refresh, confirmPurchase, saveNew, update, remove, deleteAccount };
}
