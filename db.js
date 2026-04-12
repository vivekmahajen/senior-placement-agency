const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'leads.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         TEXT PRIMARY KEY,
    full_name  TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE,
    password   TEXT NOT NULL,
    role       TEXT DEFAULT 'agent',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS leads (
    id           TEXT PRIMARY KEY,
    platform     TEXT NOT NULL,
    post_id      TEXT NOT NULL,
    author       TEXT,
    title        TEXT,
    content      TEXT,
    url          TEXT,
    subreddit    TEXT,
    location     TEXT,
    city         TEXT,
    state        TEXT,
    zip          TEXT,
    email        TEXT,
    phone        TEXT,
    keywords     TEXT,
    score        INTEGER DEFAULT 0,
    post_created TEXT,
    detected_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    status       TEXT DEFAULT 'new',
    notes        TEXT,
    UNIQUE(platform, post_id)
  );

  CREATE TABLE IF NOT EXISTS scan_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ran_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    platform      TEXT,
    new_leads     INTEGER DEFAULT 0,
    total_scanned INTEGER DEFAULT 0,
    error         TEXT
  );
`);

// ── Migrate: add city/state/zip to existing databases that predate this schema
['city','state','zip'].forEach(col => {
  try { db.exec(`ALTER TABLE leads ADD COLUMN ${col} TEXT`); } catch (_) {}
});

module.exports = {
  // ── Users ──────────────────────────────────────────────────────────────────
  createUser(data) {
    db.prepare(`INSERT INTO users (id,full_name,email,password,role) VALUES (@id,@full_name,@email,@password,@role)`).run(data);
  },
  getUserByEmail(email) {
    return db.prepare('SELECT * FROM users WHERE email=?').get(email);
  },
  getUserById(id) {
    return db.prepare('SELECT id,full_name,email,role,created_at FROM users WHERE id=?').get(id);
  },

  // ── Leads ──────────────────────────────────────────────────────────────────
  insertLead(data) {
    try {
      db.prepare(`
        INSERT INTO leads (id,platform,post_id,author,title,content,url,subreddit,location,city,state,zip,email,phone,keywords,score,post_created)
        VALUES (@id,@platform,@post_id,@author,@title,@content,@url,@subreddit,@location,@city,@state,@zip,@email,@phone,@keywords,@score,@post_created)
      `).run(data);
      return true;
    } catch (e) {
      if (e.message.includes('UNIQUE')) return false;
      throw e;
    }
  },

  getLeads({ status, platform, search, state, city, zip, from, to, limit = 100, offset = 0 } = {}) {
    let where = [], params = [];
    if (status)   { where.push('status=?');        params.push(status); }
    if (platform) { where.push('platform=?');      params.push(platform); }
    if (state)    { where.push('state=?');         params.push(state.toUpperCase()); }
    if (city)     { where.push('city LIKE ?');     params.push(`%${city}%`); }
    if (zip)      { where.push('zip=?');           params.push(zip); }
    if (from)     { where.push('detected_at >= ?'); params.push(from); }
    if (to)       { where.push('detected_at <= ?'); params.push(to + ' 23:59:59'); }
    if (search)   {
      where.push('(title LIKE ? OR content LIKE ? OR author LIKE ? OR location LIKE ? OR city LIKE ? OR state LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q, q, q, q);
    }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows  = db.prepare(`SELECT * FROM leads ${clause} ORDER BY detected_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) as n FROM leads ${clause}`).get(...params).n;
    return { rows, total };
  },

  getLead(id) {
    return db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  },

  updateLeadStatus(id, status, notes) {
    db.prepare('UPDATE leads SET status=?, notes=? WHERE id=?').run(status, notes || null, id);
  },

  getStats() {
    return {
      total:     db.prepare('SELECT COUNT(*) as n FROM leads').get().n,
      new:       db.prepare("SELECT COUNT(*) as n FROM leads WHERE status='new'").get().n,
      reviewed:  db.prepare("SELECT COUNT(*) as n FROM leads WHERE status='reviewed'").get().n,
      contacted: db.prepare("SELECT COUNT(*) as n FROM leads WHERE status='contacted'").get().n,
      byPlatform: db.prepare("SELECT platform, COUNT(*) as n FROM leads GROUP BY platform").all(),
      lastScan:   db.prepare("SELECT ran_at, new_leads, total_scanned FROM scan_log ORDER BY ran_at DESC LIMIT 1").get()
    };
  },

  logScan(platform, new_leads, total_scanned, error = null) {
    db.prepare('INSERT INTO scan_log (platform,new_leads,total_scanned,error) VALUES (?,?,?,?)').run(platform, new_leads, total_scanned, error);
  }
};
