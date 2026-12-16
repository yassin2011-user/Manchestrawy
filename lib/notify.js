// منطق الإشعارات (دوال صافية: بتاخد المباريات والحالة السابقة وبترجّع الأحداث الجديدة)

const LIVE = ['IN_PLAY', 'PAUSED', 'LIVE'];
const HOUR = 3600e3;

const fmtTime = (iso) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Cairo' })
    .format(new Date(iso));

const title = (m) => `${m.home.name} × ${m.away.name}`;

// هل المباراة قريبة من وقتها (عشان نبدأ نسأل الـ API كل دقيقة)
export function inWindow(m, now) {
  const ko = Date.parse(m.utcDate);
  return now >= ko - 70 * 60e3 && now <= ko + 3.5 * HOUR;
}

function redCards(detail, teamId) {
  const b = Array.isArray(detail?.bookings) ? detail.bookings : [];
  return b.filter((x) => (x.card === 'RED' || x.card === 'YELLOW_RED') && (teamId == null || x.team?.id === teamId));
}

/**
 * @param matches  مباريات مطبّعة (من core)
 * @param state    { [matchId]: {...} } الحالة السابقة
 * @param now      وقت الآن (ms)
 * @param details  { [matchId]: بيانات تفصيلية أو null }
 * @param myId     رقم يونايتد
 */
export function computeEvents(matches, state, now, details = {}, myId = 66) {
  const events = [];
  const next = { ...state };

  for (const m of matches) {
    const ko = Date.parse(m.utcDate);
    const st = { ...(next[m.id] || {}) };
    const live = LIVE.includes(m.status);
    const finished = m.status === 'FINISHED';
    const upcoming = ['TIMED', 'SCHEDULED'].includes(m.status);
    const url = '/';

    // 1) قبل المباراة بساعة
    if (upcoming && ko > now && ko - now <= HOUR && !st.pre) {
      st.pre = true;
      const ch = m.channels?.length ? ` · 📺 ${m.channels.join(' / ')}` : '';
      events.push({
        tag: `pre-${m.id}`, url,
        title: `⏰ بعد ساعة: ${title(m)}`,
        body: `${m.competition.name} · الساعة ${fmtTime(m.utcDate)} بتوقيت القاهرة${ch}`
      });
    }

    // 2) أهداف
    if (live || finished) {
      const h = m.score.home ?? 0, a = m.score.away ?? 0;
      const prev = st.score ?? '0-0';
      const cur = `${h}-${a}`;
      if ((live || (finished && st.score !== undefined && now - ko < 6 * HOUR)) && cur !== prev) {
        const [ph, pa] = prev.split('-').map(Number);
        const mine = m.isHome ? h : a, mineBefore = m.isHome ? ph : pa;
        const oppo = m.isHome ? a : h, oppoBefore = m.isHome ? pa : ph;
        const d = details[m.id];
        const goals = Array.isArray(d?.goals) ? d.goals : [];
        const last = goals.length ? goals[goals.length - 1] : null;
        const who = last?.scorer?.name ? ` (${last.scorer.name}${last.minute ? ` ${last.minute}'` : ''})` : '';
        let head;
        if (mine > mineBefore) head = '⚽ جوووول ليونايتد!';
        else if (oppo > oppoBefore) head = `😬 هدف لـ ${m.isHome ? m.away.name : m.home.name}`;
        else head = '🔄 تعديل في النتيجة';
        events.push({ tag: `goal-${m.id}-${cur}`, url, title: head, body: `${title(m)}: ${h} - ${a}${who}` });
        st.score = cur;
      } else if (st.score === undefined && live) {
        st.score = cur;
      }
    }

    // 3) كروت حمرا (لو الـ API وفّرها)
    if (live) {
      const d = details[m.id];
      const reds = redCards(d, null);
      const seen = st.reds ?? 0;
      if (reds.length > seen) {
        const r = reds[reds.length - 1];
        const mineRed = r.team?.id === myId;
        events.push({
          tag: `red-${m.id}-${reds.length}`, url,
          title: mineRed ? '🟥 طرد في صفوف يونايتد' : '🟥 طرد للخصم',
          body: `${title(m)}${r.player?.name ? ` · ${r.player.name}` : ''}${r.minute ? ` ${r.minute}'` : ''}`
        });
        st.reds = reds.length;
      }
    }

    // 4) نهاية المباراة
    if (finished && !st.post && now - ko < 6 * HOUR) {
      const my = m.isHome ? m.score.home : m.score.away;
      const op = m.isHome ? m.score.away : m.score.home;
      const res = my > op ? '✅ فوز' : my < op ? '❌ خسارة' : '➖ تعادل';
      events.push({
        tag: `ft-${m.id}`, url,
        title: `🏁 انتهت المباراة: ${res}`,
        body: `${title(m)}: ${m.score.home ?? 0} - ${m.score.away ?? 0}`
      });
      st.post = true;
    }

    // نخزّن الحالة فقط لو اتغيّرت أو المباراة لسه قريبة
    if (Object.keys(st).length) next[m.id] = st;
  }

  // تنضيف مباريات قديمة
  const ids = new Set(matches.filter((m) => now - Date.parse(m.utcDate) < 2 * 24 * HOUR).map((m) => String(m.id)));
  for (const k of Object.keys(next)) if (!ids.has(String(k))) delete next[k];

  return { events, state: next };
}
