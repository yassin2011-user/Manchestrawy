import { apiRoute, configure } from '../lib/core.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
  }
};
