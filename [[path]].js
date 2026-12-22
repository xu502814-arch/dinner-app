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

  const route = url.pathname.replace('/api', '');
  const body = request.method === 'POST' ? await request.json() : {};

  try {
    if (route === '/createParty') {
      const id = crypto.randomUUID().slice(0, 8);
      await env.DB.prepare('INSERT INTO parties (id, title, event_date) VALUES (?, ?, ?)')
        .bind(id, body.title, body.event_date).run();
      return new Response(JSON.stringify({ id }), { headers: cors });
    }

    if (route === '/getData') {
      const pid = url.searchParams.get('party_id');
      const party = await env.DB.prepare('SELECT * FROM parties WHERE id = ?').bind(pid).first();
      const { results: dishes } = await env.DB.prepare('SELECT * FROM dishes WHERE party_id = ?').bind(pid).all();
      return new Response(JSON.stringify({ party, dishes }), { headers: cors });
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
