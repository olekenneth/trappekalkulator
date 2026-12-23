// Everything that is stored: one Durable Object with SQLite. (The Cloudflare account has used its ten free D1
// databases; a SQLite Durable Object is on the free plan too and needs no slot.) One object holds all accounts, which
// is plenty for a calculator: every call is a few indexed rows.
import { DurableObject } from 'cloudflare:workers';

export const MAX_DRAFTS = 50;

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, sub TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, pro_since INTEGER);
      CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS drafts_user ON drafts (user_id, updated_at);
      CREATE TABLE IF NOT EXISTS purchases (id TEXT PRIMARY KEY, user_id TEXT, payment_intent TEXT, amount INTEGER, currency TEXT, status TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS purchases_intent ON purchases (payment_intent);
      CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS purge_events (jti TEXT PRIMARY KEY, at INTEGER NOT NULL);
    `);
    // Added later: whether a purchase was made with Stripe's live or test key. Pro from a test purchase must not
    // count once the live key is in place.
    // And later still: the drawings are bought for one saved stair, so the purchase is noted on the draft.
    // (users.pro_since and users.pro_live are from the short time Pro belonged to the account; nothing reads them.)
    const added = [
      'ALTER TABLE users ADD COLUMN pro_live INTEGER',
      'ALTER TABLE purchases ADD COLUMN livemode INTEGER',
      'ALTER TABLE purchases ADD COLUMN draft_id TEXT',
      'ALTER TABLE drafts ADD COLUMN paid_at INTEGER',
      'ALTER TABLE drafts ADD COLUMN paid_live INTEGER',
      'ALTER TABLE drafts ADD COLUMN paid_height REAL',
    ];
    for (const alter of added) {
      try {
        this.sql.exec(alter);
      } catch {
        // the column is there already
      }
    }
  }

  #user(row) {
    return row ? { id: row.id, createdAt: row.created_at } : null;
  }

  /** The account of a subject, made at first login. */
  ensureUser(sub, now) {
    this.sql.exec('INSERT INTO users (id, sub, created_at) VALUES (?, ?, ?) ON CONFLICT (sub) DO NOTHING', crypto.randomUUID(), sub, now);
    return this.userBySub(sub);
  }

  userBySub(sub) {
    return this.#user(this.sql.exec('SELECT * FROM users WHERE sub = ?', sub).toArray()[0]);
  }

  userById(id) {
    return this.#user(this.sql.exec('SELECT * FROM users WHERE id = ?', id).toArray()[0]);
  }

  /** Removes the account and its drafts. A payment keeps its reference and amount (bookkeeping), but not whose it was. */
  deleteUser(id) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM drafts WHERE user_id = ?', id);
      this.sql.exec('UPDATE purchases SET user_id = NULL WHERE user_id = ?', id);
      this.sql.exec('DELETE FROM users WHERE id = ?', id);
    });
  }

  /** A deletion event from Trygwe. True when it was new. */
  purge(sub, jti, now) {
    if (jti && this.sql.exec('SELECT 1 FROM purge_events WHERE jti = ?', jti).toArray().length) return false;
    const user = this.userBySub(sub);
    if (user) this.deleteUser(user.id);
    if (jti) this.sql.exec('INSERT OR IGNORE INTO purge_events (jti, at) VALUES (?, ?)', jti, now);
    return true;
  }

  // --- Drafts ---------------------------------------------------------------------------------------------------

  #draft(r) {
    const paid = r.paid_at != null ? { at: r.paid_at, live: r.paid_live === 1, height: r.paid_height } : null;
    return { id: r.id, name: r.name, data: JSON.parse(r.data), createdAt: r.created_at, updatedAt: r.updated_at, paid };
  }

  getDraft(userId, id) {
    const row = this.sql.exec('SELECT * FROM drafts WHERE id = ? AND user_id = ?', id, userId).toArray()[0];
    return row ? this.#draft(row) : null;
  }

  listDrafts(userId) {
    return this.sql.exec('SELECT * FROM drafts WHERE user_id = ? ORDER BY updated_at DESC', userId).toArray().map((r) => this.#draft(r));
  }

  createDraft(userId, name, data, now) {
    const count = this.sql.exec('SELECT COUNT(*) AS n FROM drafts WHERE user_id = ?', userId).one().n;
    if (count >= MAX_DRAFTS) return null;
    const id = crypto.randomUUID();
    this.sql.exec('INSERT INTO drafts (id, user_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', id, userId, name, JSON.stringify(data), now, now);
    return this.#draft(this.sql.exec('SELECT * FROM drafts WHERE id = ?', id).one());
  }

  /** Changes the name, the stair or both. Null when the draft is not this user's. */
  updateDraft(userId, id, name, data, now) {
    const row = this.sql.exec('SELECT * FROM drafts WHERE id = ? AND user_id = ?', id, userId).toArray()[0];
    if (!row) return null;
    this.sql.exec('UPDATE drafts SET name = ?, data = ?, updated_at = ? WHERE id = ?', name ?? row.name, data ? JSON.stringify(data) : row.data, now, id);
    return this.#draft(this.sql.exec('SELECT * FROM drafts WHERE id = ?', id).one());
  }

  deleteDraft(userId, id) {
    return this.sql.exec('DELETE FROM drafts WHERE id = ? AND user_id = ?', id, userId).rowsWritten > 0;
  }

  // --- Payments -------------------------------------------------------------------------------------------------

  /** True the first time an event id is seen. */
  newStripeEvent(id, now) {
    return this.sql.exec('INSERT OR IGNORE INTO stripe_events (id, at) VALUES (?, ?)', id, now).rowsWritten > 0;
  }

  /**
   * Records a paid Checkout session and opens the drawings of the draft it was for. `height` is the stair's height
   * at that moment: the purchase is for that stair. Safe to call again for the same session.
   */
  unlockDraft(userId, draftId, purchase, height, now) {
    if (!this.getDraft(userId, draftId)) return false;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO purchases (id, user_id, payment_intent, amount, currency, status, at, livemode, draft_id) VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?) ON CONFLICT (id) DO NOTHING",
        purchase.id,
        userId,
        purchase.paymentIntent,
        purchase.amount,
        purchase.currency,
        now,
        purchase.live ? 1 : 0,
        draftId,
      );
      // Only the first delivery opens anything: a refunded session must not open the draft again when its event is
      // replayed, and a replay must not move the height the purchase was for.
      const fresh = this.sql.exec("SELECT 1 FROM purchases WHERE id = ? AND status = 'paid' AND at = ?", purchase.id, now).toArray().length;
      if (fresh) this.sql.exec('UPDATE drafts SET paid_at = ?, paid_live = ?, paid_height = ? WHERE id = ?', now, purchase.live ? 1 : 0, height, draftId);
    });
    return true;
  }

  /** A full refund: the purchase is marked and its draft is closed again. */
  refund(paymentIntent) {
    const row = this.sql.exec('SELECT * FROM purchases WHERE payment_intent = ?', paymentIntent).toArray()[0];
    if (!row) return false;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE purchases SET status = 'refunded' WHERE id = ?", row.id);
      if (row.draft_id) this.sql.exec('UPDATE drafts SET paid_at = NULL, paid_live = NULL, paid_height = NULL WHERE id = ?', row.draft_id);
    });
    return true;
  }

  /** Whether a session has been recorded already (so its draft is not looked at twice). */
  hasPurchase(id) {
    return this.sql.exec('SELECT 1 FROM purchases WHERE id = ?', id).toArray().length > 0;
  }

  // --- Local tests only (guarded by the Worker) -----------------------------------------------------------------

  devUnlock(userId, draftId, height, now) {
    if (!this.getDraft(userId, draftId)) return false;
    this.sql.exec('UPDATE drafts SET paid_at = ?, paid_live = 0, paid_height = ? WHERE id = ?', now, height, draftId);
    return true;
  }
}
