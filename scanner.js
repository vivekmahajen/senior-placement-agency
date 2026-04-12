const axios  = require('axios');
const crypto = require('crypto');
const db     = require('./db');

// ─── Keywords ─────────────────────────────────────────────────────────────────
const KEYWORDS = [
  // Direct placement intent
  'assisted living', 'nursing home', 'care home', 'memory care',
  'skilled nursing', 'skilled nursing facility', 'SNF', 'long term care',
  'residential care', 'senior living', 'senior care facility',
  'board and care', 'RCFE', 'adult family home', 'group home for elderly',
  'memory unit', 'locked unit', 'dementia unit', 'secure memory care',

  // Natural language "looking for" phrases
  'looking for a care home', 'looking for care home', 'looking for assisted living',
  'looking for a nursing home', 'looking for memory care', 'looking for a facility',
  'trying to find a care home', 'trying to find assisted living',
  'trying to find a nursing home', 'trying to find placement',
  'need to find a care home', 'need to find assisted living',
  'searching for assisted living', 'searching for a nursing home',
  'find a care home', 'find assisted living', 'find a nursing home',
  'find memory care', 'find placement', 'find a facility',
  'help finding a care home', 'help finding assisted living',

  // Placement intent by relationship
  'placing my mom', 'placing my dad', 'placing my mother', 'placing my father',
  'placing my wife', 'placing my husband', 'placing my spouse',
  'placing my grandmother', 'placing my grandfather', 'placing my grandparent',
  'placing my parent', 'placing my in-law', 'placing my aunt', 'placing my uncle',
  'placement for my mom', 'placement for my dad', 'placement for my mother',
  'placement for my father', 'placement for my parent', 'placement for my spouse',
  'placement for a loved one', 'placement for my loved one',
  'moving mom to assisted living', 'moving dad to assisted living',
  'moving mom to memory care', 'moving dad to memory care',
  'transitioning to assisted living', 'transitioning to memory care',
  'transitioning to nursing home', 'transitioning to a facility',

  // ADL / clinical need phrases
  'help with ADLs', 'help with ADL', 'activities of daily living',
  'help with bathing', 'help with dressing', 'help with toileting',
  'help with feeding', 'help with grooming', 'help with mobility',
  'needs assistance with', 'needs help with daily activities',
  'needs 24 hour care', 'needs 24/7 care', 'needs round the clock care',
  'needs daily care', 'needs personal care', 'personal care needs',
  'can no longer do for herself', 'can no longer do for himself',
  'no longer safe living alone', 'not safe to live alone',
  'unsafe to live at home', 'too much care to be at home',

  // Age-descriptive phrases
  'elderly mom needs', 'elderly dad needs', 'elderly parent needs',
  'elderly mother needs', 'elderly father needs', 'elderly spouse needs',
  '90 year old mom', '90 year old dad', '90 year old mother', '90 year old father',
  '85 year old mom', '85 year old dad', '80 year old mom', '80 year old dad',
  '75 year old mom', '75 year old dad', 'older parent needs care',
  'aging parent needs', 'aging parent placement',

  // Diagnoses driving placement
  'dementia care', 'dementia placement', 'alzheimer care', 'alzheimer placement',
  'alzheimers care', "alzheimer's placement", "alzheimer's care",
  'parkinson care', "parkinson's care", 'parkinson placement',
  'stroke recovery care', 'post stroke care', 'after stroke placement',
  'hospice placement', 'palliative care placement',

  // Can't care anymore
  "can't care for parent anymore", 'can no longer care for',
  'caregiver burnout', 'overwhelmed caregiver', 'burnt out caregiver',
  'can no longer provide care', 'unable to care for',
  'need more help than I can give', 'home care not enough',

  // Financial / process
  'how to pay for assisted living', 'medicaid for nursing home',
  'medicare nursing home', 'long term care insurance',
  'veteran benefits assisted living', 'VA assisted living',
  'how to apply for medicaid nursing home', 'medicaid waiver',

  // Hospital-to-facility transitions
  'discharge to skilled nursing', 'hospital discharge placement',
  'rehab to nursing home', 'rehab to assisted living',
  'after hospital care', 'post hospital placement',
  'skilled nursing after surgery', 'short term rehab placement'
];

// ─── Subreddits ───────────────────────────────────────────────────────────────
const SUBREDDITS = [
  'AgingParents', 'CaregiverSupport', 'eldercare', 'assistedliving',
  'dementia', 'AlzheimersSupport', 'Parkinson', 'CancerSupport',
  'nursing', 'Senior', 'socialwork', 'Caregiving', 'medicaid',
  'Alzheimers', 'SeniorLiving', 'hospice', 'StrokeSurvivors', 'snf'
];

// ─── Reddit global search terms ───────────────────────────────────────────────
const REDDIT_SEARCH_TERMS = [
  'find care home for mom',
  'assisted living placement help',
  'nursing home placement advice',
  'memory care facility recommendation',
  'help with ADLs senior',
  'care home 90 year old',
  'transitioning parent to memory care',
  'can no longer care for parent',
  'caregiver burnout nursing home',
  'medicaid nursing home placement',
  'hospital discharge skilled nursing',
  'mom needs 24 hour care'
];

// ─── Twitter/X search queries ─────────────────────────────────────────────────
const TWITTER_QUERIES = [
  '"care home" mom OR dad OR parent -is:retweet lang:en',
  '"assisted living" looking OR need OR help -is:retweet lang:en',
  '"memory care" placement OR facility -is:retweet lang:en',
  '"nursing home" placement OR find OR help -is:retweet lang:en',
  '"help with ADLs" OR "activities of daily living" senior -is:retweet lang:en',
  '"no longer safe" OR "can\'t care for" elderly OR parent -is:retweet lang:en',
  '"skilled nursing facility" OR "SNF" placement -is:retweet lang:en',
  '"caregiver burnout" facility OR placement -is:retweet lang:en',
  'need "care home" recommendation -is:retweet lang:en',
  '"board and care" OR "RCFE" looking -is:retweet lang:en'
];

// ─── State maps ───────────────────────────────────────────────────────────────
const STATE_ABBR_SET = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA',
  'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
  'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT',
  'VA','WA','WV','WI','WY','DC'
]);

const STATE_NAME_MAP = {
  'alabama':'AL','alaska':'AK','arizona':'AZ','arkansas':'AR','california':'CA',
  'colorado':'CO','connecticut':'CT','delaware':'DE','florida':'FL','georgia':'GA',
  'hawaii':'HI','idaho':'ID','illinois':'IL','indiana':'IN','iowa':'IA',
  'kansas':'KS','kentucky':'KY','louisiana':'LA','maine':'ME','maryland':'MD',
  'massachusetts':'MA','michigan':'MI','minnesota':'MN','mississippi':'MS',
  'missouri':'MO','montana':'MT','nebraska':'NE','nevada':'NV',
  'new hampshire':'NH','new jersey':'NJ','new mexico':'NM','new york':'NY',
  'north carolina':'NC','north dakota':'ND','ohio':'OH','oklahoma':'OK',
  'oregon':'OR','pennsylvania':'PA','rhode island':'RI','south carolina':'SC',
  'south dakota':'SD','tennessee':'TN','texas':'TX','utah':'UT','vermont':'VT',
  'virginia':'VA','washington':'WA','west virginia':'WV','wisconsin':'WI',
  'wyoming':'WY','district of columbia':'DC'
};

const STATE_NAMES_RE = new RegExp(
  `\\b(${Object.keys(STATE_NAME_MAP).join('|')})\\b`, 'i'
);

// ─── Extractors ───────────────────────────────────────────────────────────────

function extractEmail(text) {
  if (!text) return null;
  const m = text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
  return m ? m[0] : null;
}

function extractPhone(text) {
  if (!text) return null;
  const m = text.match(/(\+?1[\s\-.]?)?\(?\d{3}\)?[\s\-.]?\d{3}[\s\-.]?\d{4}/);
  return m ? m[0].trim() : null;
}

// Returns { city, state, zip, location } — all may be null
function extractLocationDetails(text) {
  if (!text) return { city: null, state: null, zip: null, location: null };

  let city = null, state = null, zip = null;

  // 1. ZIP code (5-digit; ignore pure year numbers by requiring non-digit boundary)
  const zipMatch = text.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (zipMatch && !/^\d{4}$/.test(zipMatch[1])) zip = zipMatch[1];

  // 2. "City, ST" — abbreviated state (most reliable)
  const cityAbbr = /\b([A-Z][a-zA-Z](?:[a-zA-Z\s]{0,20}[a-zA-Z])?),\s*([A-Z]{2})\b/g;
  let m;
  while ((m = cityAbbr.exec(text)) !== null) {
    if (STATE_ABBR_SET.has(m[2])) {
      city  = m[1].trim();
      state = m[2];
      break;
    }
  }

  // 3. "in/near/from City, FullStateName"
  if (!state) {
    const fullStateNames = Object.keys(STATE_NAME_MAP).join('|');
    const re = new RegExp(
      `\\b(?:in|near|from|at|around|located in|live in|living in|area of)\\s+([A-Z][a-zA-Z](?:[a-zA-Z\\s]{0,20}[a-zA-Z])?),?\\s+(${fullStateNames})\\b`, 'i'
    );
    const fm = text.match(re);
    if (fm) {
      city  = fm[1].trim();
      state = STATE_NAME_MAP[fm[2].toLowerCase()];
    }
  }

  // 4. "City, FullStateName" without preposition
  if (!state) {
    const fullStateNames = Object.keys(STATE_NAME_MAP).join('|');
    const re = new RegExp(
      `\\b([A-Z][a-zA-Z](?:[a-zA-Z\\s]{0,20}[a-zA-Z])?),?\\s+(${fullStateNames})\\b`, 'i'
    );
    const fm = text.match(re);
    if (fm) {
      city  = fm[1].trim();
      state = STATE_NAME_MAP[fm[2].toLowerCase()];
    }
  }

  // 5. Standalone full state name (no city found yet)
  if (!state) {
    const sm = text.match(STATE_NAMES_RE);
    if (sm) state = STATE_NAME_MAP[sm[1].toLowerCase()];
  }

  // 6. Standalone state abbreviation with context word
  if (!state) {
    const sm = text.match(/\b(?:in|near|from|at),?\s+([A-Z]{2})\b/);
    if (sm && STATE_ABBR_SET.has(sm[1])) state = sm[1];
  }

  // Build combined location string
  const parts = [city, state ? (city ? state : state) : null, zip].filter(Boolean);
  let location = null;
  if (city && state && zip) location = `${city}, ${state} ${zip}`;
  else if (city && state)   location = `${city}, ${state}`;
  else if (city && zip)     location = `${city} ${zip}`;
  else if (state && zip)    location = `${state} ${zip}`;
  else if (city)            location = city;
  else if (state)           location = state;
  else if (zip)             location = zip;

  return { city, state, zip, location };
}

// ─── Offensive content filter ─────────────────────────────────────────────────
const BLOCKED_TERMS = [
  'porn', 'sex', 'nude', 'naked', 'nsfw', 'erotic', 'fetish', 'xxx',
  'onlyfans', 'escort', 'hooker', 'prostitut', 'camgirl', 'sexting',
  'masturbat', 'orgasm', 'penis', 'vagina', 'cock ', 'pussy ', 'ass ',
  'boob', 'breast', 'nipple', 'dick ', 'fuck', 'shit', 'cunt', 'bitch',
  'slut', 'whore', 'rape', 'molest', 'sexual assault', 'child porn',
  'loli', 'underage', 'minor sex', 'cp ', 'incest', 'beastiality'
];

function isOffensive(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return BLOCKED_TERMS.some(t => lower.includes(t));
}

function matchedKeywords(text) {
  if (!text) return [];
  const lower = text.toLowerCase();
  return KEYWORDS.filter(k => lower.includes(k.toLowerCase()));
}

function isRelevant(title, body) {
  const combined = `${title} ${body}`.toLowerCase();
  return KEYWORDS.some(k => combined.includes(k.toLowerCase()));
}

// ─── Reddit ───────────────────────────────────────────────────────────────────

async function scanRedditSubreddit(subreddit) {
  const url = `https://www.reddit.com/r/${subreddit}/new.json?limit=100`;
  const resp = await axios.get(url, {
    timeout: 10000,
    headers: { 'User-Agent': 'CareLeadsAgent/1.0 (care placement research)' }
  });
  return resp.data?.data?.children?.map(c => c.data) || [];
}

async function scanRedditSearch(term) {
  const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(term)}&sort=new&t=day&limit=50`;
  const resp = await axios.get(url, {
    timeout: 10000,
    headers: { 'User-Agent': 'CareLeadsAgent/1.0 (care placement research)' }
  });
  return resp.data?.data?.children?.map(c => c.data) || [];
}

async function runRedditScan(io) {
  let newLeads = 0, totalScanned = 0;
  const seen = new Set();

  const processPost = async (post, source) => {
    if (!post?.id || seen.has(post.id)) return;
    seen.add(post.id);
    totalScanned++;
    const title    = post.title    || '';
    const body     = post.selftext || '';
    const combined = `${title} ${body}`;
    if (isOffensive(combined)) return;
    if (!isRelevant(title, body)) return;
    const keywords = matchedKeywords(combined);
    if (!keywords.length) return;
    const loc = extractLocationDetails(combined);
    const lead = {
      id:           crypto.randomUUID(),
      platform:     'reddit',
      post_id:      post.id,
      author:       post.author || '[deleted]',
      title:        title.slice(0, 500),
      content:      body.slice(0, 2000),
      url:          `https://reddit.com${post.permalink}`,
      subreddit:    post.subreddit || source,
      location:     loc.location,
      city:         loc.city,
      state:        loc.state,
      zip:          loc.zip,
      email:        extractEmail(combined),
      phone:        extractPhone(combined),
      keywords:     keywords.join(', '),
      score:        post.score || 0,
      post_created: post.created_utc ? new Date(post.created_utc * 1000).toISOString() : null
    };
    const inserted = db.insertLead(lead);
    if (inserted) {
      newLeads++;
      if (io) io.emit('new-lead', { ...lead, detected_at: new Date().toISOString() });
      console.log(`[Reddit] New lead: "${title.slice(0, 60)}..." by u/${lead.author}`);
    }
  };

  for (const sub of SUBREDDITS) {
    try {
      const posts = await scanRedditSubreddit(sub);
      for (const p of posts) await processPost(p, sub);
      await sleep(800);
    } catch (e) { console.warn(`[Reddit] r/${sub} failed: ${e.message}`); }
  }

  for (const term of REDDIT_SEARCH_TERMS) {
    try {
      const posts = await scanRedditSearch(term);
      for (const p of posts) await processPost(p, 'search');
      await sleep(1000);
    } catch (e) { console.warn(`[Reddit] Search "${term}" failed: ${e.message}`); }
  }

  db.logScan('reddit', newLeads, totalScanned);
  console.log(`[Reddit] Scanned: ${totalScanned} | New: ${newLeads}`);
  return { newLeads, totalScanned };
}

// ─── Twitter / X ─────────────────────────────────────────────────────────────

async function runTwitterScan(bearerToken, io) {
  if (!bearerToken) {
    console.log('[Twitter/X] Skipped — add TWITTER_BEARER_TOKEN to .env to enable');
    return { newLeads: 0, totalScanned: 0 };
  }
  let newLeads = 0, totalScanned = 0;

  for (const q of TWITTER_QUERIES) {
    try {
      const resp = await axios.get('https://api.twitter.com/2/tweets/search/recent', {
        params: {
          query: q, max_results: 100,
          'tweet.fields': 'author_id,created_at,text,geo',
          'user.fields': 'name,username,location',
          expansions: 'author_id,geo.place_id'
        },
        headers: { Authorization: `Bearer ${bearerToken}` },
        timeout: 10000
      });
      const tweets = resp.data?.data || [];
      const users  = Object.fromEntries((resp.data?.includes?.users || []).map(u => [u.id, u]));
      for (const tweet of tweets) {
        totalScanned++;
        if (isOffensive(tweet.text)) continue;
        if (!isRelevant(tweet.text, '')) continue;
        const keywords = matchedKeywords(tweet.text);
        if (!keywords.length) continue;
        const user = users[tweet.author_id] || {};
        const tweetLoc = extractLocationDetails(`${tweet.text} ${user.location || ''}`);
        const lead = {
          id: crypto.randomUUID(), platform: 'twitter', post_id: tweet.id,
          author: user.username || tweet.author_id,
          title: tweet.text.slice(0, 280), content: tweet.text,
          url: `https://twitter.com/i/web/status/${tweet.id}`,
          subreddit: null,
          location: tweetLoc.location || user.location || null,
          city:     tweetLoc.city,
          state:    tweetLoc.state,
          zip:      tweetLoc.zip,
          email: extractEmail(tweet.text), phone: extractPhone(tweet.text),
          keywords: keywords.join(', '), score: 0,
          post_created: tweet.created_at || null
        };
        if (db.insertLead(lead)) {
          newLeads++;
          if (io) io.emit('new-lead', { ...lead, detected_at: new Date().toISOString() });
          console.log(`[Twitter/X] New lead: "${tweet.text.slice(0, 60)}..." by @${lead.author}`);
        }
      }
      await sleep(1500);
    } catch (e) {
      console.warn(`[Twitter/X] Query failed: ${e.response?.data?.detail || e.message}`);
    }
  }

  db.logScan('twitter', newLeads, totalScanned);
  console.log(`[Twitter/X] Scanned: ${totalScanned} | New: ${newLeads}`);
  return { newLeads, totalScanned };
}

// ─── Master runner ────────────────────────────────────────────────────────────

async function runAllScans(io, tokens = {}) {
  console.log(`\n[${new Date().toLocaleString()}] Starting social media scan...`);

  const run = async (name, fn) => {
    try { return await fn(); }
    catch (e) {
      console.error(`[${name} scan error]`, e.message);
      db.logScan(name.toLowerCase(), 0, 0, e.message);
      return { newLeads: 0, totalScanned: 0 };
    }
  };

  const r1 = await run('Reddit',  () => runRedditScan(io));
  const r2 = await run('Twitter', () => runTwitterScan(tokens.twitter, io));

  const total = r1.newLeads + r2.newLeads;
  if (io) io.emit('scan-complete', { at: new Date().toISOString(), stats: db.getStats(), newLeads: total });
  console.log(`[Scan finished at ${new Date().toLocaleString()}] Total new leads: ${total}\n`);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { runAllScans };
