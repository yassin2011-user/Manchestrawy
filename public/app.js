const TEAM = 66;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = { tab: 'matches', mview: 'upcoming', stand: 'PL', newsLang: 'ar', newsCat: 'all', cfg: {}, matches: null, news: null };
const LIVE = ['IN_PLAY', 'PAUSED', 'LIVE'];

const fDay = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
const fShort = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });
const fTime = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true });
const num = (n) => new Intl.NumberFormat('ar-EG-u-nu-latn').format(n);

async function api(p) {
  const r = await fetch('/api/' + p);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'حصلت مشكلة في الاتصال');
  return j;
}

// ---------- أدوات عرض ----------
function crest(t, cls = '') {
  if (t.crest) return `<img class="crest ${cls}" src="${esc(t.crest)}" alt="" loading="lazy" data-n="${esc(t.name)}">`;
  return `<span class="crest fb ${cls}">${esc((t.name || '?').trim()[0])}</span>`;
}
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName === 'IMG' && el.classList.contains('crest')) {
    const s = document.createElement('span');
    s.className = el.className + ' fb';
    s.textContent = (el.dataset.n || '?').trim()[0];
    el.replaceWith(s);
  }
}, true);

const skeleton = (n = 3) => Array.from({ length: n }, () => '<div class="skeleton"></div>').join('');
const empty = (msg) => `<div class="empty">${esc(msg)}</div>`;

function banner(msg, err = false) {
  const b = $('#banner');
  if (!msg) { b.hidden = true; return; }
  b.hidden = false;
  b.className = 'banner' + (err ? ' err' : '');
  b.textContent = msg;
}

function chanHtml(m) {
  if (m.channels?.length) return `<div class="chan"><span>📺 القناة الناقلة:</span>${m.channels.map((c) => `<span class="pill">${esc(c)}</span>`).join('')}</div>`;
  return `<div class="chan"><span class="pill none">القناة غير محددة - راجع الجدول الرسمي</span></div>`;
}
const compLine = (m) => [m.competition.name, m.stage, m.competition.code === 'PL' && m.matchday ? `الجولة ${num(m.matchday)}` : ''].filter(Boolean).join(' · ');

function result(m) {
  if (m.status !== 'FINISHED' || m.score.home == null) return '';
  const my = m.isHome ? m.score.home : m.score.away;
  const op = m.isHome ? m.score.away : m.score.home;
  const [c, l] = my > op ? ['w', 'فوز'] : my < op ? ['l', 'خسارة'] : ['d', 'تعادل'];
  return `<span class="res ${c}">${l}</span>`;
}

// ---------- المباريات ----------
function heroHtml(m) {
  const live = LIVE.includes(m.status);
  const d = new Date(m.utcDate);
  const mid = live || m.status === 'FINISHED'
    ? `<div class="mid">${num(m.score.home ?? 0)} - ${num(m.score.away ?? 0)}</div>`
    : `<div class="mid vs-txt">ضد</div>`;
  return `
  <div class="card hero" data-id="${m.id}">
    <div class="meta"><span class="tag">${esc(compLine(m))}</span>${live ? '<span class="live-dot">مباشر</span>' : '<span>المباراة الجاية</span>'}</div>
    <div class="vs">
      <div class="side">${crest(m.home)}<span>${esc(m.home.name)}</span></div>
      ${mid}
      <div class="side">${crest(m.away)}<span>${esc(m.away.name)}</span></div>
    </div>
    <div class="when"><b>${fDay.format(d)}</b> · الساعة <b>${fTime.format(d)}</b> بتوقيتك${m.venue ? ` · ${esc(m.venue)}` : ''}</div>
    ${live ? '' : `<div class="cd" id="cd" data-t="${d.getTime()}"></div>`}
    ${chanHtml(m)}
  </div>`;
}

function itemHtml(m) {
  const d = new Date(m.utcDate);
  const fin = m.status === 'FINISHED';
  const live = LIVE.includes(m.status);
  let status = '';
  if (m.status === 'POSTPONED') status = 'مؤجلة';
  else if (m.status === 'CANCELLED') status = 'ملغاة';
  else if (m.status === 'SUSPENDED') status = 'موقوفة';
  const sc = fin || live
    ? `<div class="sc">${num(m.score.home ?? 0)} - ${num(m.score.away ?? 0)}</div>`
    : `<div class="sc time">${status || fTime.format(d)}</div>`;
  const foot = fin || live
    ? `<span>${m.isHome ? 'على ملعبنا' : 'خارج الأرض'}</span>${result(m)}${live ? '<span class="live-dot">مباشر</span>' : ''}`
    : `<span>${m.venue ? '📍 ' + esc(m.venue) : 'خارج الأرض'}</span><span>${m.channels?.length ? '📺 ' + esc(m.channels.join(' · ')) : ''}</span>`;
  return `
  <div class="card m">
    <div class="head"><span>${esc(compLine(m))}</span><span>${fDay.format(d)}</span></div>
    <div class="row">
      <div class="t">${crest(m.home, 'sm')}<span>${esc(m.home.name)}</span></div>
      ${sc}
      <div class="t away">${crest(m.away, 'sm')}<span>${esc(m.away.name)}</span></div>
    </div>
    <div class="foot">${foot}</div>
  </div>`;
}

function renderMatches() {
  const root = $('#tab-matches');
  const all = state.matches?.matches || [];
  const live = all.filter((m) => LIVE.includes(m.status));
  const upcoming = all.filter((m) => !['FINISHED', 'CANCELLED'].includes(m.status) && !LIVE.includes(m.status));
  const past = all.filter((m) => m.status === 'FINISHED').reverse();
  const next = live[0] || upcoming[0];

  const list = state.mview === 'upcoming' ? [...live, ...upcoming].filter((m) => m !== next) : past;
  root.innerHTML = `
    ${next ? heroHtml(next) : empty('مفيش مباريات جاية متسجلة حاليًا')}
    <div class="seg">
      <button data-mv="upcoming" class="${state.mview === 'upcoming' ? 'on' : ''}">القادمة</button>
      <button data-mv="past" class="${state.mview === 'past' ? 'on' : ''}">النتائج</button>
    </div>
    <div class="mlist">${list.length ? list.map(itemHtml).join('') : empty(state.mview === 'upcoming' ? 'مفيش مباريات تانية قادمة' : 'مفيش نتائج بعد')}</div>
    <p class="note">المواعيد معروضة بتوقيت جهازك. القنوات بتتحدد من ملف الإعدادات وممكن تتغير، راجع الجدول الرسمي قبل المباراة.</p>`;
  root.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { state.mview = b.dataset.mv; renderMatches(); });
  tickCountdown();
}

function tickCountdown() {
  const el = $('#cd');
  if (!el) return;
  const diff = Math.max(0, Number(el.dataset.t) - Date.now());
  const d = Math.floor(diff / 864e5), h = Math.floor(diff / 36e5) % 24, mi = Math.floor(diff / 6e4) % 60, s = Math.floor(diff / 1e3) % 60;
  const box = (v, l) => `<div><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`;
  el.innerHTML = box(d, 'يوم') + box(h, 'ساعة') + box(mi, 'دقيقة') + box(s, 'ثانية');
}
setInterval(tickCountdown, 1000);

async function loadMatches() {
  const root = $('#tab-matches');
  if (!state.matches) root.innerHTML = skeleton(4);
  try {
    state.matches = await api('matches');
    renderMatches();
  } catch (e) {
    if (!state.matches) root.innerHTML = empty(e.message);
    else banner(e.message, true);
  }
}

// ---------- الأخبار ----------
const CATS = { all: 'الكل', transfers: 'انتقالات', injuries: 'إصابات', matches: 'المباريات', general: 'أخبار عامة' };
const CAT_LABEL = { transfers: 'انتقالات', injuries: 'إصابات', matches: 'مباريات', general: 'عام' };
const LANGS = { ar: 'عربي', en: 'English', all: 'الكل' };

function dayLabel(iso) {
  const d = new Date(iso), now = new Date();
  const k = (x) => x.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (k(d) === k(now)) return 'النهاردة';
  if (k(d) === k(y)) return 'امبارح';
  return fDay.format(d);
}

function renderNews() {
  const root = $('#tab-news');
  const items = (state.news?.items || []).filter((n) =>
    (state.newsLang === 'all' || n.lang === state.newsLang) && (state.newsCat === 'all' || n.category === state.newsCat));
  let html = `
    <div class="chips" data-f="lang">${Object.entries(LANGS).map(([k, v]) => `<button class="chip ${state.newsLang === k ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
    <div class="chips" data-f="cat">${Object.entries(CATS).map(([k, v]) => `<button class="chip ${state.newsCat === k ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}</div>`;
  if (!items.length) html += empty('مفيش أخبار بالفلتر ده دلوقتي');
  let last = '';
  for (const n of items) {
    const lbl = dayLabel(n.date);
    if (lbl !== last) { html += `<div class="day">${esc(lbl)}</div>`; last = lbl; }
    html += `
      <a class="card news" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">
        <h3 dir="auto">${esc(n.title)}</h3>
        <div class="info">
          <span>${esc(n.source)}</span><span>${fTime.format(new Date(n.date))}</span>
          <span class="badge cat">${CAT_LABEL[n.category] || 'عام'}</span>
          ${n.badge === 'confirmed' ? '<span class="badge confirmed">مؤكد</span>' : ''}
          ${n.badge === 'rumour' ? '<span class="badge rumour">إشاعة</span>' : ''}
        </div>
      </a>`;
  }
  html += '<p class="note">الأخبار بتتجمع من مصادر خارجية وبتفتح في موقع المصدر. تصنيف "مؤكد/إشاعة" تلقائي من العنوان وتقديري، اتأكد من المصدر.</p>';
  root.innerHTML = html;
  root.querySelectorAll('.chips').forEach((c) => c.querySelectorAll('.chip').forEach((b) => b.onclick = () => {
    state[c.dataset.f === 'lang' ? 'newsLang' : 'newsCat'] = b.dataset.v;
    renderNews();
  }));
}

async function loadNews() {
  const root = $('#tab-news');
  if (!state.news) root.innerHTML = skeleton(5);
  try {
    state.news = await api('news');
    renderNews();
  } catch (e) {
    if (!state.news) root.innerHTML = empty(e.message);
  }
}

// ---------- الترتيب ----------
const STANDS = { PL: 'الدوري', CL: 'دوري الأبطال', CUPS: 'الكؤوس' };

function tableHtml(rows) {
  return `<div class="card tbl-wrap"><table>
    <thead><tr><th>#</th><th style="text-align:right">الفريق</th><th>لعب</th><th>ف</th><th>ت</th><th>خ</th><th>+/-</th><th>نقاط</th></tr></thead>
    <tbody>${rows.map((r) => `
      <tr class="${r.isUnited ? 'me' : ''}">
        <td>${num(r.position)}</td>
        <td class="tm">${crest(r.team, 'sm')}<span>${esc(r.team.name)}</span></td>
        <td>${num(r.played)}</td><td>${num(r.won)}</td><td>${num(r.draw)}</td><td>${num(r.lost)}</td>
        <td dir="ltr">${r.gd > 0 ? '+' : ''}${num(r.gd)}</td><td class="pts">${num(r.points)}</td>
      </tr>`).join('')}
    </tbody></table></div>`;
}

function cupsHtml() {
  const all = (state.matches?.matches || []).filter((m) => !['PL', 'CL'].includes(m.competition.code));
  if (!all.length) return empty('مفيش مباريات كؤوس متاحة. خطة football-data المجانية ممكن متشملش كأس الاتحاد وكأس الرابطة.');
  const by = {};
  all.forEach((m) => (by[m.competition.name] ||= []).push(m));
  return Object.entries(by).map(([name, ms]) => `
    <div class="cup"><h3>${esc(name)}</h3><div class="mlist">${ms.map(itemHtml).join('')}</div></div>`).join('') +
    '<p class="note">مسار الفريق في الكؤوس بيتعرض كمباريات (مش شجرة أدوار كاملة).</p>';
}

async function renderStandings() {
  const root = $('#tab-standings');
  const seg = `<div class="seg">${Object.entries(STANDS).map(([k, v]) => `<button data-s="${k}" class="${state.stand === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
  root.innerHTML = seg + (state.stand === 'CUPS' ? '' : skeleton(2));
  root.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { state.stand = b.dataset.s; renderStandings(); });

  if (state.stand === 'CUPS') {
    if (!state.matches) await loadMatches();
    root.insertAdjacentHTML('beforeend', cupsHtml());
    return;
  }
  try {
    const st = await api('standings?comp=' + state.stand);
    let body = st.groups.map((g) => (g.name ? `<div class="grp">${esc(g.name)}</div>` : '') + tableHtml(g.table)).join('');
    if (!st.groups.length) body = empty('الترتيب مش متاح حاليًا');
    if (state.stand === 'PL') {
      try {
        const sc = await api('scorers');
        if (sc.scorers?.length) {
          body += `<div class="sec-title">هدافو الفريق في الدوري</div><div class="scorers">${sc.scorers.map((s) =>
            `<div class="s"><span>${esc(s.name)}<small>${num(s.assists)} صناعة</small></span><b>${num(s.goals)}</b></div>`).join('')}</div>`;
        }
      } catch {}
    }
    root.querySelector('.skeleton')?.remove();
    root.querySelectorAll('.skeleton').forEach((e) => e.remove());
    root.insertAdjacentHTML('beforeend', body);
  } catch (e) {
    root.querySelectorAll('.skeleton').forEach((x) => x.remove());
    root.insertAdjacentHTML('beforeend', empty(e.message));
  }
}

// ---------- حول ----------
async function renderAbout() {
  const root = $('#tab-about');
  if (root.dataset.done) return;
  root.innerHTML = skeleton(3);
  try {
    const a = await api('about');
    root.innerHTML = `
      <img class="about-logo" src="/logo.png" alt="مانشستراوي" width="260" height="260">
      <div class="card intro">${esc(a.intro)}</div>
      <div class="sec-title">البطولات</div>
      <div class="honors">${a.honors.map((h) => `<div class="honor"><b>${num(h.value)}</b><span>${esc(h.label)}</span></div>`).join('')}</div>
      <div class="sec-title">رحلة النادي</div>
      <div class="tl">${a.timeline.map((e) => `<div class="ev"><div class="y">${esc(e.year)}</div><h4>${esc(e.title)}</h4><p>${esc(e.text)}</p></div>`).join('')}</div>
      <div class="sec-title">الأساطير</div>
      <div class="legends">${a.legends.map((l) => `<div class="card lg"><h4>${esc(l.name)}</h4><div class="role">${esc(l.role)}</div><p>${esc(l.text)}</p></div>`).join('')}</div>
      <div class="sec-title">المدربون الكبار</div>
      <div class="legends">${a.managers.map((l) => `<div class="card lg"><h4>${esc(l.name)}</h4><p>${esc(l.text)}</p></div>`).join('')}</div>
      <div class="sec-title">${esc(a.stadium.name)} · ${esc(a.stadium.nickname)}</div>
      <div class="card intro">${esc(a.stadium.text)}</div>
      <p class="foot-note">${esc(a.asOf)}<br>مانشستراوي تطبيق معجبين غير رسمي وغير تابع لنادي مانشستر يونايتد. الأسماء والشعارات ملك أصحابها.</p>`;
    root.dataset.done = '1';
  } catch (e) {
    root.innerHTML = empty(e.message);
  }
}

// ---------- التنقل والتحديث ----------
function go(tab) {
  state.tab = tab;
  try { localStorage.setItem('tab', tab); } catch {}
  document.querySelectorAll('.tab').forEach((s) => (s.hidden = s.dataset.tab !== tab));
  document.querySelectorAll('.bottom button').forEach((b) => b.classList.toggle('on', b.dataset.go === tab));
  window.scrollTo({ top: 0 });
  if (tab === 'matches') loadMatches();
  if (tab === 'news') loadNews();
  if (tab === 'standings') renderStandings();
  if (tab === 'about') renderAbout();
}
document.querySelectorAll('.bottom button').forEach((b) => (b.onclick = () => go(b.dataset.go)));

$('#refreshBtn').onclick = async () => {
  const btn = $('#refreshBtn');
  btn.classList.add('spin');
  banner('');
  state.matches = state.tab === 'matches' || state.tab === 'standings' ? null : state.matches;
  state.news = state.tab === 'news' ? null : state.news;
  await Promise.allSettled([go(state.tab)]);
  setTimeout(() => btn.classList.remove('spin'), 600);
};

// تحديث تلقائي: كل دقيقة لو في مباراة شغالة، وإلا كل 5 دقايق
let lastAuto = 0;
setInterval(() => {
  if (document.hidden || state.tab !== 'matches') return;
  const live = state.matches?.matches?.some((m) => LIVE.includes(m.status));
  if (live || Date.now() - lastAuto > 5 * 60_000) {
    lastAuto = Date.now();
    loadMatches();
  }
}, 60_000);

// تثبيت كتطبيق
let deferred;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').onclick = async () => {
  if (!deferred) return;
  deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  $('#installBtn').hidden = true;
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// ---------- الإشعارات ----------
const bell = $('#bellBtn');
const b64ToBytes = (s) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
async function pushReg() { return navigator.serviceWorker.ready; }

async function refreshBell() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // مثلًا آيفون من غير تثبيت التطبيق: الجرس يفضل ظاهر ويشرح
    bell.hidden = false;
    bell.onclick = () => banner('الإشعارات مش مدعومة في المتصفح ده. ثبّت التطبيق على الشاشة الرئيسية وافتحه منها.', true);
    return;
  }
  try {
    const r = await fetch('/api/push-key');
    if (!r.ok) return; // الإشعارات غير مفعّلة على السيرفر
    state.pushKey = (await r.json()).key;
  } catch { return; }
  bell.hidden = false;
  const sub = await (await pushReg()).pushManager.getSubscription();
  bell.classList.toggle('on', !!sub && Notification.permission === 'granted');
  bell.onclick = toggleBell;
}

async function toggleBell() {
  try {
    const reg = await pushReg();
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await fetch('/api/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: existing.endpoint }) });
      await existing.unsubscribe();
      bell.classList.remove('on');
      banner('تم إيقاف الإشعارات.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { banner('لازم تسمح بالإشعارات من إعدادات المتصفح عشان تشتغل.', true); return; }
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(state.pushKey) });
    const r = await fetch('/api/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
    if (!r.ok) {
      await sub.unsubscribe();
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || 'تعذّر تفعيل الإشعارات');
    }
    bell.classList.add('on');
    banner('تم تفعيل الإشعارات ✅ هيوصلك إشعار ترحيب حالًا.');
    setTimeout(() => banner(''), 5000);
  } catch (e) {
    banner(e.message || 'تعذّر تفعيل الإشعارات', true);
  }
}

// ---------- البداية ----------
(async () => {
  try {
    state.cfg = await api('config');
    if (state.cfg.demo) banner('⚠️ بيانات تجريبية: ضيف مفتاح football-data.org في ملف .env عشان تظهر المباريات والترتيب الحقيقي.');
  } catch {}
  let tab = 'matches';
  try { tab = localStorage.getItem('tab') || 'matches'; } catch {}
  go(['matches', 'news', 'standings', 'about'].includes(tab) ? tab : 'matches');
  refreshBell();
})();
