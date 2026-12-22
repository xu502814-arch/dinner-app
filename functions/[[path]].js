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

  // ⚠️ 在这里修改你的专属创建密码（默认 8888）
  const MASTER_CREATE_PWD = '8888';

  const route = url.pathname.replace('/api', '');
  const body = request.method === 'POST' ? await request.json() : {};

  try {
    try {
      await env.DB.prepare('ALTER TABLE parties ADD COLUMN admin_token TEXT').run();
    } catch (e) {}

    if (route === '/verifyOwner') {
      const pwd = body.password || '';
      if (pwd !== MASTER_CREATE_PWD) {
        return new Response(JSON.stringify({ ok: false, error: '密码错误，仅限网站管理员操作' }), { status: 403, headers: cors });
      }
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/createParty') {
      const pwd = body.password || '';
      if (pwd !== MASTER_CREATE_PWD) {
        return new Response(JSON.stringify({ error: '创建密码错误，仅限管理员创建聚餐' }), { status: 403, headers: cors });
      }
      const id = crypto.randomUUID().slice(0, 8);
      const token = body.admin_token || '';
      await env.DB.prepare('INSERT INTO parties (id, title, event_date, admin_token) VALUES (?, ?, ?, ?)')
        .bind(id, body.title, body.event_date, token).run();
      return new Response(JSON.stringify({ id }), { headers: cors });
    }

    if (route === '/myParties') {
      const token = url.searchParams.get('token') || '';
      const pwd = url.searchParams.get('pwd') || '';
      if (pwd === MASTER_CREATE_PWD) {
        const { results: allParties } = await env.DB.prepare('SELECT id, title, event_date FROM parties ORDER BY rowid DESC').all();
        return new Response(JSON.stringify({ parties: allParties || [] }), { headers: cors });
      }
      if (!token) return new Response(JSON.stringify({ parties: [] }), { headers: cors });
      const { results: parties } = await env.DB.prepare('SELECT id, title, event_date FROM parties WHERE admin_token = ? ORDER BY rowid DESC')
        .bind(token).all();
      return new Response(JSON.stringify({ parties: parties || [] }), { headers: cors });
    }

    if (route === '/deleteParty') {
      const pwd = body.password || '';
      const token = body.admin_token || '';
      if (pwd !== MASTER_CREATE_PWD && !token) {
        return new Response(JSON.stringify({ error: '无权删除' }), { status: 403, headers: cors });
      }
      await env.DB.prepare('DELETE FROM dishes WHERE party_id = ?').bind(body.id).run();
      if (pwd === MASTER_CREATE_PWD) {
        await env.DB.prepare('DELETE FROM parties WHERE id = ?').bind(body.id).run();
      } else {
        await env.DB.prepare('DELETE FROM parties WHERE id = ? AND admin_token = ?').bind(body.id, token).run();
      }
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/getData') {
      const pid = url.searchParams.get('party_id');
      const token = url.searchParams.get('token') || '';
      const pwd = url.searchParams.get('pwd') || '';
      const party = await env.DB.prepare('SELECT id, title, event_date, admin_token FROM parties WHERE id = ?').bind(pid).first();
      if (!party) return new Response(JSON.stringify({ party: null, dishes: [], isAdmin: false }), { headers: cors });
      const isAdmin = (pwd === MASTER_CREATE_PWD) || !!(token && party.admin_token && token === party.admin_token);
      const { results: dishes } = await env.DB.prepare('SELECT * FROM dishes WHERE party_id = ?').bind(pid).all();
      return new Response(JSON.stringify({
        party: { id: party.id, title: party.title, event_date: party.event_date },
        dishes: dishes || [],
        isAdmin: isAdmin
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
        await env.DB.prepare('UPDATE dishes SET status = "approved" WHERE id = ?').bind(body.id).run();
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
