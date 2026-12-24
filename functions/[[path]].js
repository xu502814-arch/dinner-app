export async function onRequest(context) {
  const { request, env } = context;
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    return context.next();
  }

  const ADMINS = {
    '8888': '徐',
    '6666': '大花'
  };

  function getAdminName(pwd) {
    return Object.prototype.hasOwnProperty.call(ADMINS, pwd) ? ADMINS[pwd] : null;
  }

  const route = url.pathname.replace('/api', '');
  const body = request.method === 'POST' ? await request.json() : {};

  try {
    try { await env.DB.prepare('ALTER TABLE parties ADD COLUMN admin_token TEXT').run(); } catch (e) {}
    try { await env.DB.prepare('ALTER TABLE parties ADD COLUMN creator_name TEXT').run(); } catch (e) {}

    if (route === '/verifyOwner') {
      const adminName = getAdminName(body.password || '');
      if (!adminName) {
        return new Response(JSON.stringify({ ok: false, error: '密码错误，仅限徐或大花登录' }), { status: 403, headers: cors });
      }
      return new Response(JSON.stringify({ ok: true, adminName }), { headers: cors });
    }

    if (route === '/createParty') {
      const adminName = getAdminName(body.password || '');
      if (!adminName) {
        return new Response(JSON.stringify({ error: '管理员密码错误，无权创建聚餐' }), { status: 403, headers: cors });
      }
      const id = crypto.randomUUID().slice(0, 8);
      const creator = (body.creator_name || '').trim() || adminName;
      await env.DB.prepare('INSERT INTO parties (id, title, event_date, admin_token, creator_name) VALUES (?, ?, ?, ?, ?)')
        .bind(id, body.title, body.event_date, 'shared_admin', creator).run();
      return new Response(JSON.stringify({ id }), { headers: cors });
    }

    if (route === '/myParties') {
      const adminName = getAdminName(url.searchParams.get('pwd') || '');
      if (!adminName) {
        return new Response(JSON.stringify({ parties: [] }), { headers: cors });
      }
      const { results: allParties } = await env.DB.prepare('SELECT id, title, event_date, creator_name FROM parties ORDER BY rowid DESC').all();
      return new Response(JSON.stringify({ parties: allParties || [] }), { headers: cors });
    }

    if (route === '/deleteParty') {
      const adminName = getAdminName(body.password || '');
      if (!adminName) {
        return new Response(JSON.stringify({ error: '无权删除' }), { status: 403, headers: cors });
      }
      await env.DB.prepare('DELETE FROM dishes WHERE party_id = ?').bind(body.id).run();
      await env.DB.prepare('DELETE FROM parties WHERE id = ?').bind(body.id).run();
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/getData') {
      const pid = url.searchParams.get('party_id');
      const adminName = getAdminName(url.searchParams.get('pwd') || '');
      const party = await env.DB.prepare('SELECT id, title, event_date, creator_name FROM parties WHERE id = ?').bind(pid).first();
      if (!party) return new Response(JSON.stringify({ party: null, dishes: [], isAdmin: false }), { headers: cors });
      const { results: dishes } = await env.DB.prepare('SELECT * FROM dishes WHERE party_id = ?').bind(pid).all();
      return new Response(JSON.stringify({
        party: { id: party.id, title: party.title, event_date: party.event_date, creator_name: party.creator_name || '管理员' },
        dishes: dishes || [],
        isAdmin: !!adminName
      }), { headers: cors });
    }

    if (route === '/addDish') {
      const id = crypto.randomUUID().slice(0, 8);
      await env.DB.prepare('INSERT INTO dishes (id, party_id, name, price, status, suggested_by) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, body.party_id, body.name, body.price || 0, body.status, body.suggested_by).run();
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/claimDish') {
      const res = await env.DB.prepare('UPDATE dishes SET claimed_by = ? WHERE id = ? AND claimed_by IS NULL AND status = "approved"')
        .bind(body.user_name, body.id).run();
      return new Response(JSON.stringify({ ok: res.meta.changes > 0 }), { headers: cors });
    }

    if (route === '/releaseDish') {
      await env.DB.prepare('UPDATE dishes SET claimed_by = NULL WHERE id = ? AND claimed_by = ?')
        .bind(body.id, body.user_name).run();
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/approveDish') {
      if (body.pass) {
        const dish = await env.DB.prepare('SELECT suggested_by FROM dishes WHERE id = ?').bind(body.id).first();
        const claimer = (dish && dish.suggested_by && dish.suggested_by !== '组织者') ? dish.suggested_by : null;
        await env.DB.prepare('UPDATE dishes SET status = "approved", claimed_by = COALESCE(claimed_by, ?) WHERE id = ?')
          .bind(claimer, body.id).run();
      } else {
        await env.DB.prepare('DELETE FROM dishes WHERE id = ?').bind(body.id).run();
      }
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/deleteDish') {
      await env.DB.prepare('DELETE FROM dishes WHERE id = ?').bind(body.id).run();
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: cors });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: cors });
  }
}
