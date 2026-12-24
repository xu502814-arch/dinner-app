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

  const PUSH_TOKENS = {
    '徐': '9d95ee872f6a49aea1af3e68e90c64d8',
    '大花': 'e750b9f88cf4429599784445eb6439f1'
  };

  function getAdminName(pwd) {
    return Object.prototype.hasOwnProperty.call(ADMINS, pwd) ? ADMINS[pwd] : null;
  }

  async function buildMenuSummaryHtml(partyId) {
    const { results: dishes } = await env.DB.prepare('SELECT name, price, status, suggested_by, claimed_by FROM dishes WHERE party_id = ?').bind(partyId).all();
    const list = dishes || [];
    if (list.length === 0) {
      return '<br><div style="color:#6b7280;font-size:13px;">📋 当前菜单暂无菜品</div>';
    }
    const approved = list.filter(d => d.status === 'approved');
    const pending = list.filter(d => d.status === 'pending');
    const claimedCount = approved.filter(d => d.claimed_by).length;

    let lines = ['<br><div style="background:#f9fafb;padding:10px;border-radius:8px;border:1px solid #e5e7eb;font-size:13px;">'];
    lines.push('<b>📋 最新菜单汇总（已选 ' + claimedCount + '/' + approved.length + ' 道）：</b><br>');
    approved.forEach(d => {
      const statusText = d.claimed_by ? ('✅ <b>' + d.claimed_by + '</b> 已选') : '⭕ 未认领';
      lines.push('· ' + d.name + '（¥' + (d.price || 0) + '）— ' + statusText + '<br>');
    });
    if (pending.length > 0) {
      lines.push('<br><b style="color:#b45309;">⏳ 待审核加菜（' + pending.length + ' 道）：</b><br>');
      pending.forEach(d => {
        lines.push('· ' + d.name + '（¥' + (d.price || 0) + '）— ' + d.suggested_by + ' 申请<br>');
      });
    }
    lines.push('</div>');
    return lines.join('');
  }

  async function sendWechatNotify(targetAdmins, title, content, partyId) {
    const loginUrl = url.origin + '/';
    const menuHtml = partyId ? await buildMenuSummaryHtml(partyId) : '';
    const fullHtml = content + menuHtml + '<br><a href="' + loginUrl + '">👉 点击前往管理后台 / 登录界面</a>';
    const tasks = targetAdmins.map(name => {
      const token = PUSH_TOKENS[name];
      if (!token) return Promise.resolve();
      return fetch('https://www.pushplus.plus/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token,
          title: title,
          content: fullHtml,
          template: 'html'
        })
      }).catch(() => {});
    });
    if (context.waitUntil) {
      context.waitUntil(Promise.all(tasks));
    } else {
      await Promise.all(tasks);
    }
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
        party: { id: party.id, title: party.title, event_date: party.event_date, creator_name: party.creator_name || '徐' },
        dishes: dishes || [],
        isAdmin: !!adminName
      }), { headers: cors });
    }

    if (route === '/addDish') {
      const id = crypto.randomUUID().slice(0, 8);
      await env.DB.prepare('INSERT INTO dishes (id, party_id, name, price, status, suggested_by) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, body.party_id, body.name, body.price || 0, body.status, body.suggested_by).run();

      const party = await env.DB.prepare('SELECT title FROM parties WHERE id = ?').bind(body.party_id).first();
      const pTitle = party ? party.title : '聚餐';

      if (body.status === 'pending') {
        await sendWechatNotify(
          ['徐', '大花'],
          '【加菜申请】' + body.suggested_by + ' 申请加菜',
          '聚餐：<b>' + pTitle + '</b><br>申请人：' + body.suggested_by + '<br>申请菜品：<b>' + body.name + '</b>（¥' + (body.price || 0) + '）<br>说明：通过审核后将自动归其认领。',
          body.party_id
        );
      } else if (body.suggested_by === '徐' || body.suggested_by === '大花') {
        const otherAdmin = body.suggested_by === '徐' ? ['大花'] : ['徐'];
        await sendWechatNotify(
          otherAdmin,
          '【菜单更新】' + body.suggested_by + ' 新增了菜品',
          '聚餐：<b>' + pTitle + '</b><br>' + body.suggested_by + ' 在菜单中添加了：<b>' + body.name + '</b>（¥' + (body.price || 0) + '）。',
          body.party_id
        );
      }

      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/claimDish') {
      const res = await env.DB.prepare('UPDATE dishes SET claimed_by = ? WHERE id = ? AND claimed_by IS NULL AND status = "approved"')
        .bind(body.user_name, body.id).run();

      if (res.meta.changes > 0 && (body.user_name === '徐' || body.user_name === '大花')) {
        const dish = await env.DB.prepare('SELECT party_id, name, price FROM dishes WHERE id = ?').bind(body.id).first();
        if (dish) {
          const party = await env.DB.prepare('SELECT title FROM parties WHERE id = ?').bind(dish.party_id).first();
          const pTitle = party ? party.title : '聚餐';
          const otherAdmin = body.user_name === '徐' ? ['大花'] : ['徐'];
          await sendWechatNotify(
            otherAdmin,
            '【抢菜提醒】' + body.user_name + ' 选了新菜',
            '聚餐：<b>' + pTitle + '</b><br>' + body.user_name + ' 刚刚认领了：<b>' + dish.name + '</b>（¥' + (dish.price || 0) + '）。',
            dish.party_id
          );
        }
      }

      return new Response(JSON.stringify({ ok: res.meta.changes > 0 }), { headers: cors });
    }

    if (route === '/releaseDish') {
      await env.DB.prepare('UPDATE dishes SET claimed_by = NULL WHERE id = ? AND claimed_by = ?')
        .bind(body.id, body.user_name).run();
      return new Response(JSON.stringify({ ok: true }), { headers: cors });
    }

    if (route === '/approveDish') {
      if (body.pass) {
        await env.DB.prepare('UPDATE dishes SET status = "approved", claimed_by = COALESCE(claimed_by, suggested_by) WHERE id = ?').bind(body.id).run();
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
