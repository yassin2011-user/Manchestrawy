import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// تحميل ملف .env (بسيط، من غير مكتبات)
try {
  const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const PORT = Number(process.env.PORT) || 3000;
const TOKEN = process.env.FOOTBALL_DATA_TOKEN || '';
const API = 'https://api.football-data.org/v4';
const TEAM_ID = 66; // مانشستر يونايتد في football-data.org
const DEMO = !TOKEN;

// ---------- أسماء عربية ----------
const TEAMS_AR = {
  57: 'آرسنال', 58: 'أستون فيلا', 61: 'تشيلسي', 62: 'إيفرتون', 63: 'فولهام', 64: 'ليفربول',
  65: 'مانشستر سيتي', 66: 'مانشستر يونايتد', 67: 'نيوكاسل', 71: 'سندرلاند', 73: 'توتنهام',
  76: 'وولفرهامبتون', 328: 'بيرنلي', 338: 'ليستر سيتي', 340: 'ساوثهامبتون', 341: 'ليدز يونايتد',
  349: 'إبسويتش', 351: 'نوتنغهام فورست', 354: 'كريستال بالاس', 397: 'برايتون', 402: 'برينتفورد',
  563: 'وست هام', 1044: 'بورنموث',
  5: 'بايرن ميونخ', 81: 'برشلونة', 86: 'ريال مدريد', 78: 'أتلتيكو مدريد', 98: 'ميلان',
  108: 'إنتر', 109: 'يوفنتوس', 4: 'دورتموند', 524: 'باريس سان جيرمان', 498: 'سبورتينغ لشبونة',
  503: 'بورتو', 1903: 'بنفيكا'
};
const COMP_AR = {
  PL: 'الدوري الإنجليزي', CL: 'دوري أبطال أوروبا', EL: 'الدوري الأوروبي',
  FAC: 'كأس الاتحاد الإنجليزي', EFL: 'كأس الرابطة', ELC: 'التشامبيونشيب'
};
const STAGE_AR = {
  GROUP_STAGE: 'دور المجموعات', LEAGUE_STAGE: 'مرحلة الدوري', PLAYOFFS: 'الملحق',
  LAST_64: 'دور الـ64', LAST_32: 'دور الـ32', LAST_16: 'دور الـ16', QUARTER_FINALS: 'ربع النهائي',
  SEMI_FINALS: 'نصف النهائي', FINAL: 'النهائي', THIRD_PLACE: 'المركز الثالث',
  ROUND_1: 'الدور الأول', ROUND_2: 'الدور الثاني', ROUND_3: 'الدور الثالث', ROUND_4: 'الدور الرابع',
  ROUND_5: 'الدور الخامس', REGULAR_SEASON: ''
};

// ---------- كاش بسيط ----------
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttlMs) return c.v;
  try {
    const v = await fn();
    cache.set(key, { t: Date.now(), v });
    return v;
  } catch (e) {
    if (c) return c.v; // لو فشل التحديث نرجّع آخر نسخة
    throw e;
  }
}

async function fd(pathname) {
  const res = await fetch(API + pathname, {
    headers: { 'X-Auth-Token': TOKEN },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    const err = new Error(`football-data ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---------- القنوات ----------
let channelsCfg = { competitions: {}, overrides: {} };
function loadChannels() {
  try {
    channelsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'channels.json'), 'utf8'));
  } catch {}
}
loadChannels();
function channelsFor(m) {
  const ov = channelsCfg.overrides?.[String(m.id)];
  if (Array.isArray(ov)) return ov;
  const code = m.competition?.code;
  return channelsCfg.competitions?.[code]?.channels || [];
}

// ---------- تطبيع البيانات ----------
const team = (t) => ({
  id: t?.id ?? null,
  name: TEAMS_AR[t?.id] || t?.shortName || t?.name || 'يحدد لاحقًا',
  crest: t?.crest || ''
});

function norm(m) {
  const homeId = m.homeTeam?.id;
  return {
    id: m.id,
    utcDate: m.utcDate,
    status: m.status,
    competition: {
      code: m.competition?.code || '',
      name: COMP_AR[m.competition?.code] || m.competition?.name || '',
      emblem: m.competition?.emblem || ''
    },
    stage: STAGE_AR[m.stage] ?? m.stage ?? '',
    matchday: m.matchday ?? null,
    home: team(m.homeTeam),
    away: team(m.awayTeam),
    score: { home: m.score?.fullTime?.home ?? null, away: m.score?.fullTime?.away ?? null },
    isHome: homeId === TEAM_ID,
    venue: homeId === TEAM_ID ? 'أولد ترافورد' : null,
    channels: channelsFor(m)
  };
}

// ---------- بيانات تجريبية (لحد ما تحط المفتاح) ----------
function demoRaw() {
  const D = 86400e3, now = Date.now();
  const t = (id, shortName) => ({ id, shortName, crest: '' });
  const PL = { code: 'PL', name: 'Premier League', emblem: '' };
  const CL = { code: 'CL', name: 'Champions League', emblem: '' };
  const FAC = { code: 'FAC', name: 'FA Cup', emblem: '' };
  const mk = (id, off, comp, home, away, fh, fa, status) => ({
    id, utcDate: new Date(now + off * D).toISOString(), status, competition: comp,
    homeTeam: home, awayTeam: away, matchday: 1, stage: 'REGULAR_SEASON',
    score: { fullTime: { home: fh, away: fa } }
  });
  const mu = t(66, 'Man United');
  return [
    mk(9001, -21, PL, t(57, 'Arsenal'), mu, 1, 1, 'FINISHED'),
    mk(9002, -14, PL, mu, t(61, 'Chelsea'), 2, 1, 'FINISHED'),
    mk(9003, -7, FAC, t(67, 'Newcastle'), mu, 0, 2, 'FINISHED'),
    mk(9004, -3, CL, mu, t(5, 'Bayern'), 1, 1, 'FINISHED'),
    mk(9005, 2.2, PL, mu, t(64, 'Liverpool'), null, null, 'TIMED'),
    mk(9006, 6, CL, t(86, 'Real Madrid'), mu, null, null, 'TIMED'),
    mk(9007, 10, PL, t(65, 'Man City'), mu, null, null, 'TIMED'),
    mk(9008, 16, FAC, mu, t(73, 'Tottenham'), null, null, 'SCHEDULED')
  ];
}
function demoTable() {
  const rows = [
    [57, 'Arsenal', 17, 12, 3, 2, 38, 14, 39], [64, 'Liverpool', 17, 11, 3, 3, 35, 17, 36],
    [65, 'Man City', 17, 10, 4, 3, 33, 18, 34], [61, 'Chelsea', 17, 9, 4, 4, 30, 20, 31],
    [66, 'Man United', 17, 8, 5, 4, 28, 22, 29], [67, 'Newcastle', 17, 8, 4, 5, 26, 21, 28],
    [73, 'Tottenham', 17, 7, 5, 5, 27, 24, 26], [58, 'Aston Villa', 17, 7, 4, 6, 24, 23, 25]
  ];
  return rows.map((r, i) => ({
    position: i + 1, team: { id: r[0], shortName: r[1], crest: '' }, playedGames: r[2], won: r[3],
    draw: r[4], lost: r[5], goalsFor: r[6], goalsAgainst: r[7], goalDifference: r[6] - r[7], points: r[8]
  }));
}

// ---------- المباريات / الترتيب / الهدافين ----------
async function getMatches() {
  return cached('matches', 60_000, async () => {
    const raw = DEMO ? demoRaw() : (await fd(`/teams/${TEAM_ID}/matches`)).matches;
    const matches = raw.map(norm).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    return { demo: DEMO, updated: new Date().toISOString(), matches };
  });
}

function normRow(r) {
  return {
    position: r.position, team: team(r.team), played: r.playedGames, won: r.won, draw: r.draw,
    lost: r.lost, gf: r.goalsFor, ga: r.goalsAgainst, gd: r.goalDifference, points: r.points,
    isUnited: r.team?.id === TEAM_ID
  };
}

async function getStandings(comp) {
  return cached('st:' + comp, 5 * 60_000, async () => {
    if (DEMO) {
      return { demo: true, groups: [{ name: '', table: demoTable().map(normRow) }] };
    }
    const j = await fd(`/competitions/${comp}/standings`);
    const groups = (j.standings || [])
      .filter((s) => s.type === 'TOTAL')
      .map((s) => ({
        name: s.group ? s.group.replace('_', ' ') : (STAGE_AR[s.stage] || ''),
        table: s.table.map(normRow)
      }));
    return { demo: false, groups };
  });
}

async function getScorers() {
  return cached('scorers', 15 * 60_000, async () => {
    if (DEMO) return { demo: true, scorers: [] };
    const j = await fd('/competitions/PL/scorers?limit=100');
    const scorers = (j.scorers || [])
      .filter((s) => s.team?.id === TEAM_ID)
      .map((s) => ({
        name: s.player?.name, goals: s.goals ?? 0, assists: s.assists ?? 0, penalties: s.penalties ?? 0
      }));
    return { demo: false, scorers };
  });
}

// ---------- الأخبار (RSS) ----------
const decode = (s = '') =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};

function parseRss(xml, defaultSource, lang) {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  return items.map((it) => {
    let title = tag(it, 'title');
    let source = tag(it, 'source') || defaultSource;
    // جوجل نيوز بيضيف " - اسم المصدر" في آخر العنوان
    const m = title.match(/^(.*) - ([^-]{2,40})$/);
    if (m && tag(it, 'source')) title = m[1].trim();
    const link = tag(it, 'link');
    const date = new Date(tag(it, 'pubDate') || Date.now());
    return { title, link, source, lang, date: isNaN(date) ? new Date().toISOString() : date.toISOString() };
  }).filter((x) => x.title && /^https?:\/\//.test(x.link));
}

const FEEDS = [
  { url: 'https://news.google.com/rss/search?q=%22Manchester+United%22+when:2d&hl=en-GB&gl=GB&ceid=GB:en', source: 'Google News', lang: 'en' },
  { url: 'https://news.google.com/rss/search?q=%D9%85%D8%A7%D9%86%D8%B4%D8%B3%D8%AA%D8%B1+%D9%8A%D9%88%D9%86%D8%A7%D9%8A%D8%AA%D8%AF+when:3d&hl=ar&gl=EG&ceid=EG:ar', source: 'Google News', lang: 'ar' },
  { url: 'https://feeds.bbci.co.uk/sport/football/teams/manchester-united/rss.xml', source: 'BBC Sport', lang: 'en' }
];

const RX = {
  transfer: /transfer|sign(s|ing|ed)?\b|\bdeal\b|\bbid\b|loan|fee|contract|target|انتقال|صفقة|ضم|تعاقد|يقترب من|إعارة|عقد/i,
  injury: /injur|ruled out|fitness|doubt|scan|setback|إصاب|غياب|يغيب|عودة/i,
  match: /\bvs?\b|beat|win|draw|defeat|lose|goal|score|preview|report|ratings|reaction|مباراة|فوز|تعادل|خسارة|هدف|يواجه|تشكيل/i,
  rumour: /reportedly|rumou?r|linked|interest(ed)?|target|could|set to|eyes|considering|monitor|تقارير|يقترب|مهتم|مستهدف|يفكر|إشاعة|شائعة/i,
  confirmed: /official|confirmed|announce|completes|here we go|رسميًا|رسميا|رسمي|يعلن|تأكيد/i
};
function classify(n) {
  const t = n.title;
  n.category = RX.injury.test(t) ? 'injuries' : RX.transfer.test(t) ? 'transfers' : RX.match.test(t) ? 'matches' : 'general';
  n.badge = RX.confirmed.test(t) ? 'confirmed' : RX.rumour.test(t) ? 'rumour' : null;
  return n;
}

async function getNews() {
  return cached('news', 10 * 60_000, async () => {
    const results = await Promise.allSettled(
      FEEDS.map(async (f) => {
        const res = await fetch(f.url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Manchestrawy fan app)', Accept: 'application/rss+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(10000)
        });
        if (!res.ok) throw new Error(`${f.url} ${res.status}`);
        return parseRss(await res.text(), f.source, f.lang);
      })
    );
    const seen = new Set();
    const items = results
      .filter((r) => r.status === 'fulfilled')
      .flatMap((r) => r.value)
      .filter((n) => {
        const k = n.title.toLowerCase().slice(0, 60);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map(classify)
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 60);
    if (!items.length) throw new Error('no news feeds reachable');
    return { updated: new Date().toISOString(), items };
  });
}

// ---------- الخادم ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const sendJson = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function handleApi(url, res) {
  try {
    switch (url.pathname) {
      case '/api/config':
        return sendJson(res, 200, { demo: DEMO, teamId: TEAM_ID });
      case '/api/matches':
        return sendJson(res, 200, await getMatches());
      case '/api/standings': {
        const comp = (url.searchParams.get('comp') || 'PL').toUpperCase();
        if (!['PL', 'CL'].includes(comp)) return sendJson(res, 400, { error: 'unsupported competition' });
        return sendJson(res, 200, await getStandings(comp));
      }
      case '/api/scorers':
        return sendJson(res, 200, await getScorers());
      case '/api/news':
        return sendJson(res, 200, await getNews());
      case '/api/about':
        return sendJson(res, 200, JSON.parse(await fsp.readFile(path.join(ROOT, 'data', 'about.json'), 'utf8')));
      default:
        return sendJson(res, 404, { error: 'not found' });
    }
  } catch (e) {
    const code = e.status === 429 ? 429 : 502;
    const msg =
      e.status === 403 ? 'المفتاح مش مسموح له بالبيانات دي (خطة football-data المجانية محدودة).' :
      e.status === 401 ? 'مفتاح football-data غير صحيح.' :
      e.status === 429 ? 'تم تجاوز حد الطلبات، جرّب بعد دقيقة.' :
      'تعذّر جلب البيانات حاليًا.';
    console.error('[api]', url.pathname, e.message);
    return sendJson(res, code, { error: msg });
  }
}

const PUBLIC = path.join(ROOT, 'public');
async function serveStatic(url, res) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const data = await fsp.readFile(file);
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') {
      res.writeHead(405);
      return res.end();
    }
    if (url.pathname.startsWith('/api/')) return handleApi(url, res);
    return serveStatic(url, res);
  })
  .listen(PORT, () => {
    console.log(`مانشستراوي شغال على http://localhost:${PORT}`);
    console.log(DEMO ? '⚠️  وضع تجريبي: حط FOOTBALL_DATA_TOKEN في ملف .env عشان البيانات الحقيقية' : '✅ متصل بـ football-data.org');
  });
