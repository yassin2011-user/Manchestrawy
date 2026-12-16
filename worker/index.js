import { apiRoute, configure, getMatchesFresh, getMatchDetail, isDemo } from '../lib/core.js';
import { computeEvents, inWindow } from '../lib/notify.js';
export { Hub } from './hub.js';

const J = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const hubOf = (env) => env.HUB.get(env.HUB.idFromName('main'));
const hubCall = (env, path, init) => hubOf(env).fetch('https://hub' + path, init);
const hubGet = async (env, k) => (await (await hubCall(env, '/get?k=' + encodeURIComponent(k))).json()).value;
const hubSet = (env, k, v) => hubCall(env, '/set', { method: 'POST', body: JSON.stringify({ k, v }) });

// تشغيل كل دقيقة: بيشوف في أحداث جديدة ويبعتها لكل المشتركين
async function runCron(env) {
  configure(env);
  if (isDemo() || !env.VAPID_PRIVATE_KEY) return;
  const now = Date.now();

  let sched = await hubGet(env, 'sched');
  if (!sched || now - sched.t > 30 * 60e3) {
    const all = await getMatchesFresh();
    sched = { t: now, matches: all.matches.map((m) => ({ id: m.id, utcDate: m.utcDate })) };
    await hubSet(env, 'sched', sched);
  }
  if (!sched.matches.some((m) => inWindow(m, now))) return;

  const fresh = await getMatchesFresh();
  const active = fresh.matches.filter((m) => inWindow(m, now));
  const details = {};
  for (const m of active.filter((x) => ['IN_PLAY', 'PAUSED', 'LIVE'].includes(x.status))) {
    try { details[m.id] = await getMatchDetail(m.id); } catch {}
  }

  const state = (await hubGet(env, 'state')) || {};
  const { events, state: next } = computeEvents(fresh.matches, state, now, details);
  // نحفظ الحالة قبل الإرسال عشان ما نكرّرش الإشعار لو حصل خطأ
  await hubSet(env, 'state', next);

  for (const ev of events) {
    let cursor = null;
    for (let i = 0; i < 40; i++) {
      const res = await hubCall(env, '/send', { method: 'POST', body: JSON.stringify({ message: ev, cursor }) });
      const r = await res.json();
      if (!r.next) break;
      cursor = r.next;
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/push-key') {
      return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? J({ key: env.VAPID_PUBLIC_KEY }) : J({ error: 'الإشعارات غير مفعّلة' }, 503);
    }
    if (url.pathname === '/api/subscribe' || url.pathname === '/api/unsubscribe') {
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      if (!env.VAPID_PRIVATE_KEY) return J({ error: 'الإشعارات غير مفعّلة' }, 503);
      const text = await request.text();
      if (text.length > 4000) return J({ error: 'too large' }, 413);
      return hubCall(env, url.pathname.replace('/api', ''), { method: 'POST', body: text });
    }

    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      configure(env);
      const { code, body, ttl } = await apiRoute(url.pathname, url.searchParams);
      return new Response(JSON.stringify(body), {
        status: code,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': ttl ? `public, max-age=${Math.min(ttl, 60)}` : 'no-store'
        }
      });
    }

    // باقي الطلبات: الملفات الثابتة من فولدر public
    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env).catch((e) => console.error('[cron]', e.message)));
  }
};
