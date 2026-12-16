// Durable Object: بيحفظ المشتركين في الإشعارات وحالة المباريات، وبيبعت الإشعارات على دفعات
import { buildPushPayload } from '@block65/webcrypto-web-push';

const MAX_SUBS = 400;
const BATCH = 10; // كل دفعة بتتبعت في طلب منفصل عشان حدود الخطة المجانية
const HOSTS = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|apple\.com|windows\.com|microsoft\.com)$/i;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

async function keyOf(endpoint) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return 'sub:' + [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validSub(sub) {
  try {
    const u = new URL(sub.endpoint);
    return u.protocol === 'https:' && HOSTS.test(u.hostname) &&
      typeof sub.keys?.p256dh === 'string' && typeof sub.keys?.auth === 'string' &&
      sub.endpoint.length < 1000 && sub.keys.p256dh.length < 200 && sub.keys.auth.length < 100;
  } catch { return false; }
}

export class Hub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  vapid() {
    return { subject: this.env.VAPID_SUBJECT || 'https://github.com/yassin2011-user/Manchestrawy', publicKey: this.env.VAPID_PUBLIC_KEY, privateKey: this.env.VAPID_PRIVATE_KEY };
  }

  async push(sub, message) {
    const payload = await buildPushPayload(
      { data: JSON.stringify(message), options: { ttl: 3600, urgency: 'high' } },
      { endpoint: sub.endpoint, expirationTime: null, keys: sub.keys },
      this.vapid()
    );
    return fetch(sub.endpoint, payload);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const st = this.ctx.storage;

    if (url.pathname === '/subscribe') {
      const sub = await request.json().catch(() => null);
      if (!sub || !validSub(sub)) return json({ error: 'اشتراك غير صالح' }, 400);
      const key = await keyOf(sub.endpoint);
      const exists = await st.get(key);
      if (!exists) {
        const count = (await st.list({ prefix: 'sub:', limit: MAX_SUBS + 1 })).size;
        if (count >= MAX_SUBS) return json({ error: 'عدد المشتركين وصل للحد الأقصى حاليًا' }, 503);
      }
      await st.put(key, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, t: Date.now() });
      // إشعار ترحيب عشان المستخدم يتأكد إن كل شيء شغال
      try {
        await this.push(sub, { title: 'تم تفعيل الإشعارات ✅', body: 'هنبلغك قبل المباراة وعند الأهداف ونهاية المباراة.', tag: 'welcome', url: '/' });
      } catch (e) { console.error('[welcome]', e.message); }
      return json({ ok: true });
    }

    if (url.pathname === '/unsubscribe') {
      const sub = await request.json().catch(() => null);
      if (sub?.endpoint) await st.delete(await keyOf(sub.endpoint));
      return json({ ok: true });
    }

    if (url.pathname === '/get') {
      return json({ value: (await st.get('kv:' + url.searchParams.get('k'))) ?? null });
    }
    if (url.pathname === '/set') {
      const { k, v } = await request.json();
      await st.put('kv:' + k, v);
      return json({ ok: true });
    }

    // بعت دفعة من الإشعارات: cursor = آخر مفتاح اتبعتله
    if (url.pathname === '/send') {
      const { message, cursor } = await request.json();
      const opts = { prefix: 'sub:', limit: BATCH };
      if (cursor) opts.startAfter = cursor;
      const batch = await st.list(opts);
      let sent = 0, removed = 0, last = null;
      await Promise.all([...batch].map(async ([key, sub]) => {
        last = !last || key > last ? key : last;
        try {
          const res = await this.push(sub, message);
          if (res.status === 404 || res.status === 410) { await st.delete(key); removed++; }
          else if (res.ok) sent++;
          else console.error('[push]', res.status);
        } catch (e) { console.error('[push]', e.message); }
      }));
      return json({ sent, removed, next: batch.size === BATCH ? last : null });
    }

    if (url.pathname === '/count') {
      return json({ count: (await st.list({ prefix: 'sub:', limit: MAX_SUBS + 1 })).size });
    }
    return json({ error: 'not found' }, 404);
  }
}
