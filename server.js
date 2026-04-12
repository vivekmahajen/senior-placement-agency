require('dotenv').config();
const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const session    = require('express-session');
const bcrypt     = require('bcryptjs');
const cron       = require('node-cron');
const crypto     = require('crypto');
const path       = require('path');
const db         = require('./db');
const { runAllScans } = require('./scanner');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

const SCAN_INTERVAL = process.env.SCAN_INTERVAL_MINUTES || 30;
const TOKENS = {
  twitter:   process.env.TWITTER_BEARER_TOKEN   || null,
  facebook:  process.env.FACEBOOK_ACCESS_TOKEN  || null,
  instagram: process.env.INSTAGRAM_ACCESS_TOKEN || null,
  igUserId:  process.env.INSTAGRAM_USER_ID      || null,
  linkedin:  process.env.LINKEDIN_ACCESS_TOKEN  || null,
  youtube:   process.env.YOUTUBE_API_KEY || process.env.GOOGLE_API_KEY || null,
};

app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'social-leads-secret-2024',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 12 * 60 * 60 * 1000 } // 12h
}));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Auth middleware ─────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (req.session?.userId) return next();
  res.redirect('/login');
}

// ─── Page routes ─────────────────────────────────────────────────────────────
app.get('/',          requireAuth, (_, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/dashboard', requireAuth, (_, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/reports',   requireAuth, (_, res) => res.sendFile(path.join(__dirname, 'public', 'reports.html')));
app.get('/login',     (_, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/signup',    (_, res) => res.sendFile(path.join(__dirname, 'public', 'signup.html')));

// ─── Auth API ─────────────────────────────────────────────────────────────────
app.post('/api/auth/signup', async (req, res) => {
  const { full_name, email, password, role } = req.body;
  if (!full_name || !email || !password) return res.status(400).json({ error: 'All fields required.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (db.getUserByEmail(email)) return res.status(409).json({ error: 'Email already registered.' });
  const id = crypto.randomUUID();
  db.createUser({ id, full_name, email, password: await bcrypt.hash(password, 10), role: role || 'agent' });
  req.session.userId   = id;
  req.session.userName = full_name;
  res.json({ id, full_name, email });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required.' });
  const user = db.getUserByEmail(email);
  if (!user || !(await bcrypt.compare(password, user.password)))
    return res.status(401).json({ error: 'Invalid email or password.' });
  req.session.userId   = user.id;
  req.session.userName = user.full_name;
  res.json({ id: user.id, full_name: user.full_name, email: user.email, role: user.role });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ success: true }));
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session?.userId) return res.status(401).json({ error: 'Not authenticated' });
  res.json(db.getUserById(req.session.userId));
});

// ─── Leads API ────────────────────────────────────────────────────────────────
app.get('/api/leads', requireAuth, (req, res) => {
  const { status, platform, search, state, city, zip, from, to, limit, offset } = req.query;
  const result = db.getLeads({
    status, platform, search, state, city, zip, from, to,
    limit:  Math.min(parseInt(limit)  || 50, 500),
    offset: parseInt(offset) || 0
  });
  res.json(result);
});

app.get('/api/leads/:id', requireAuth, (req, res) => {
  const lead = db.getLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(lead);
});

app.patch('/api/leads/:id', requireAuth, (req, res) => {
  const { status, notes } = req.body;
  db.updateLeadStatus(req.params.id, status, notes);
  res.json({ success: true });
});

// Export leads as CSV
app.get('/api/leads/export/csv', requireAuth, (req, res) => {
  const { status, platform, search, state, city, zip, from, to } = req.query;
  const { rows } = db.getLeads({ status, platform, search, state, city, zip, from, to, limit: 10000, offset: 0 });

  const headers = ['ID','Platform','Author','Title','City','State','ZIP','Location','Email','Phone','Keywords','Score','Post Date','Detected At','Status','URL'];
  const escape  = v => `"${String(v || '').replace(/"/g, '""')}"`;
  const lines   = [
    headers.join(','),
    ...rows.map(r => [
      r.id, r.platform, r.author, r.title, r.city, r.state, r.zip, r.location,
      r.email, r.phone, r.keywords, r.score, r.post_created, r.detected_at, r.status, r.url
    ].map(escape).join(','))
  ];

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${Date.now()}.csv"`);
  res.send(lines.join('\n'));
});

// Stats
app.get('/api/stats', requireAuth, (req, res) => {
  res.json(db.getStats());
});

// Manual scan trigger
app.post('/api/scan/run', requireAuth, async (req, res) => {
  res.json({ message: 'Scan started' });
  runAllScans(io, TOKENS).catch(e => console.error(e));
});

// ─── Socket.io ───────────────────────────────────────────────────────────────
io.on('connection', socket => {
  console.log('Dashboard connected:', socket.id);
  socket.emit('stats', db.getStats());
});

// ─── Cron: scan every 30 minutes ─────────────────────────────────────────────
const cronExpr = `*/${SCAN_INTERVAL} * * * *`;
console.log(`Scheduled scan every ${SCAN_INTERVAL} minutes (${cronExpr})`);
cron.schedule(cronExpr, () => {
  runAllScans(io, TOKENS).catch(e => console.error('[Cron error]', e));
});

// ─── Initial scan on startup (after 5 seconds) ───────────────────────────────
setTimeout(() => {
  console.log('[Startup] Running initial scan...');
  runAllScans(io, TOKENS).catch(e => console.error('[Startup scan error]', e));
}, 5000);

// ─── Auto port selection ──────────────────────────────────────────────────────
const PORT_CANDIDATES = process.env.PORT
  ? [Number(process.env.PORT)]
  : [4000, 4001, 4002, 5001, 8081, 8090];

function tryListen(ports) {
  if (!ports.length) { console.error('No available port found.'); process.exit(1); }
  const port = ports[0];
  server.listen(port)
    .once('listening', () => {
      console.log('\n======================================');
      console.log(`  Care Leads Agent is running!`);
      console.log(`  http://localhost:${port}`);
      console.log(`  http://127.0.0.1:${port}`);
      console.log('======================================\n');
    })
    .once('error', err => {
      if (err.code === 'EADDRINUSE') {
        console.log(`Port ${port} in use, trying ${ports[1]}...`);
        server.removeAllListeners('error');
        server.removeAllListeners('listening');
        tryListen(ports.slice(1));
      } else { console.error(err); process.exit(1); }
    });
}

tryListen(PORT_CANDIDATES);
