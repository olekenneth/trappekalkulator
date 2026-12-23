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
    for (const alter of ['ALTER TABLE users ADD COLUMN pro_live INTEGER', 'ALTER TABLE purchases ADD COLUMN livemode INTEGER']) {
      try {
        this.sql.exec(alter);
      } catch {
        // the column is there already
      }
    }
  }

  #user(row) {
    return row ? { id: row.id, createdAt: row.created_at, proSince: row.pro_since, proLive: row.pro_live === 1 } : null;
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
    return { id: r.id, name: r.name, data: JSON.parse(r.data), createdAt: r.created_at, updatedAt: r.updated_at };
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

  /** Records a paid Checkout session and gives its account Pro. Safe to call again for the same session. */
  grantPro(userId, purchase, now) {
    if (!this.userById(userId)) return false;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO purchases (id, user_id, payment_intent, amount, currency, status, at, livemode) VALUES (?, ?, ?, ?, ?, 'paid', ?, ?) ON CONFLICT (id) DO NOTHING",
        purchase.id,
        userId,
        purchase.paymentIntent,
        purchase.amount,
        purchase.currency,
        now,
        purchase.live ? 1 : 0,
      );
      // A refunded session must not give Pro back when its event is delivered again.
      if (this.sql.exec("SELECT 1 FROM purchases WHERE id = ? AND status = 'paid'", purchase.id).toArray().length) {
        // A live purchase replaces Pro that came from a test purchase; a test purchase never replaces a live one.
        this.sql.exec('UPDATE users SET pro_since = CASE WHEN pro_since IS NULL OR pro_live < ?1 THEN ?2 ELSE pro_since END, pro_live = MAX(COALESCE(pro_live, 0), ?1) WHERE id = ?3', purchase.live ? 1 : 0, now, userId);
      }
    });
    return true;
  }

  /** A full refund: the purchase is marked, and Pro goes unless another paid purchase remains. */
  refund(paymentIntent) {
    const row = this.sql.exec('SELECT * FROM purchases WHERE payment_intent = ?', paymentIntent).toArray()[0];
    if (!row) return false;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE purchases SET status = 'refunded' WHERE id = ?", row.id);
      if (row.user_id && !this.sql.exec("SELECT 1 FROM purchases WHERE user_id = ? AND status = 'paid'", row.user_id).toArray().length) {
        this.sql.exec('UPDATE users SET pro_since = NULL, pro_live = NULL WHERE id = ?', row.user_id);
      }
    });
    return true;
  }

  // --- Local tests only (guarded by the Worker) -----------------------------------------------------------------

  devSetPro(userId, on, now) {
    this.sql.exec('UPDATE users SET pro_since = ?, pro_live = 0 WHERE id = ?', on ? now : null, userId);
  }
}
