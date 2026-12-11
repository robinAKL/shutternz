import assert from 'node:assert/strict';

process.env.ADMIN_PASSWORD = 'test-admin-pass';
delete process.env.STRIPE_SECRET_KEY;
const { app, buildOrder, useStripe, packWindow, unpackWindow } = await import('../server.js');
const { blankWindow, toOrderLine } = await import('../rules.js');

const server = app.listen(0); await new Promise(r => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
const get = (p, o) => fetch(base + p, o);
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const win = o => ({ ...blankWindow(), name: 'Lounge', widths: ['1620', '1622', '1621'], heights: ['1800', '1801', '1800'], diags: ['2421', '2423'], depth: '70', ...o });
const good = { windows: [win()], customer: { name: 'Test', email: 'test@example.com', phone: '000' }, delivery: { address: '1 Test St', region: 'Canterbury' } };

try {
  // public pages only
  for (const [p, code] of [['/', 200], ['/design.html', 200], ['/rules.js', 200], ['/order.html', 200], ['/server.js', 404], ['/package.json', 404],
    ['/docs/ecommerce-design.md', 404], ['/node_modules/stripe/package.json', 404], ['/tests/server.test.mjs', 404], ['/..%2fserver.js', 404]])
    assert.equal((await get(p)).status, code, p);

  // payments off without a key
  assert.deepEqual(await (await get('/api/config')).json(), { payments: false });
  assert.equal((await post('/api/checkout', good)).status, 503);

  // pricing comes from the rules, not from the browser
  const { order } = buildOrder({ ...good, windows: [{ ...win(), exGst: 1, incGst: 1 }], totals: { total: 1 } });
  assert.equal(order.totals.goods_ex_gst, 1076.7);
  assert.equal(order.totals.freight_ex_gst, 180);
  assert.equal(order.totals.total, Math.round((1076.7 + 180) * 1.15 * 100) / 100);
  assert.equal(Math.round((order.totals.goods_inc_gst + order.totals.freight_inc_gst) * 100), Math.round(order.totals.total * 100));
  assert.match(buildOrder({ ...good, windows: [win({ widths: ['5000', '5000', '5000'] })] }).error, /cannot be ordered/);
  assert.match(buildOrder({ ...good, delivery: { address: 'x', region: 'Mars' } }).error, /region/);
  assert.match(buildOrder({ ...good, customer: { ...good.customer, email: 'nope' } }).error, /email/);
  assert.match(buildOrder({ ...good, windows: Array(31).fill(win()) }).error, /30 windows/);
  assert.equal(buildOrder({ ...good, install: true }).order.installation_requested, false);  // Auckland only
  assert.equal(buildOrder({ ...good, install: true, delivery: { address: 'x', region: 'Auckland' } }).order.installation_requested, true);

  // a window survives the trip through Stripe metadata, and fits in 500 characters
  for (const w of [win(), win({ fit: 'outside', series: 'prime', colour: 'Golden Oak 61', heights: ['2300', '2300', '2301'], name: 'x'.repeat(40) })]) {
    const p = packWindow({ ...w, colour: w.colour }); assert.ok(p.length <= 500, `${p.length} chars`);
    const back = unpackWindow(p), line = toOrderLine(w);
    assert.equal(back.charged, undefined);
    assert.deepEqual({ ...back }, line);
  }
  // a changed rule after payment is flagged, not hidden
  { const p = JSON.parse(packWindow(win())); p.x[2] = 1; assert.equal(unpackWindow(JSON.stringify(p)).charged.ex_gst, 1); }
  assert.equal(unpackWindow('not json'), null);

  // full flow with a stand-in Stripe that keeps sessions like the real one
  const sessions = new Map(); let created;
  const fake = { checkout: { sessions: {
    create: async p => { created = p; const s = { id: 'cs_test_' + (sessions.size + 1), url: 'https://checkout.stripe.test/pay', created: 1765400000 + sessions.size,
      metadata: p.metadata, customer_email: p.customer_email, payment_status: 'unpaid', status: 'open', amount_total: p.line_items.reduce((t, l) => t + l.price_data.unit_amount * l.quantity, 0) };
      for (const [k, v] of Object.entries(p.metadata)) { assert.ok(k.length <= 40); assert.ok(String(v).length <= 500, k); }
      assert.ok(Object.keys(p.metadata).length <= 50); sessions.set(s.id, s); return s; },
    retrieve: async id => { if (!sessions.has(id)) throw new Error('No such session'); return sessions.get(id); },
    list: async () => ({ data: [...sessions.values()].reverse(), has_more: false }),
  } } };
  useStripe(fake);
  const r = await post('/api/checkout', { ...good, windows: [win(), win({ name: 'Bedroom' })] }); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.url, 'https://checkout.stripe.test/pay');
  const sum = created.line_items.reduce((s, l) => s + l.price_data.unit_amount * l.quantity, 0);
  const two = buildOrder({ ...good, windows: [win(), win({ name: 'Bedroom' })] }).order;
  assert.equal(sum, Math.round(two.totals.total * 100));       // Stripe charges exactly the shown total
  assert.equal(created.line_items[1].price_data.unit_amount, 20700);
  assert.equal(created.metadata.order_id, j.id);
  // the biggest order still fits Stripe's metadata limits
  assert.equal((await post('/api/checkout', { ...good, windows: Array.from({ length: 30 }, (_, i) => win({ name: `Window number ${i + 1} ${'z'.repeat(20)}` })) })).status, 200);

  // not visible without the right session id
  assert.equal((await get(`/api/order?id=${j.id}`)).status, 404);
  assert.equal((await get(`/api/order?id=${j.id}&session_id=cs_wrong`)).status, 404);
  assert.equal((await get(`/api/order?id=SNZ-OTHER&session_id=cs_test_1`)).status, 404);
  assert.equal((await (await get(`/api/order?id=${j.id}&session_id=cs_test_1`)).json()).status, 'awaiting_payment');

  // paid in Stripe -> paid here
  Object.assign(sessions.get('cs_test_1'), { payment_status: 'paid', status: 'complete', payment_intent: 'pi_1', customer_details: { email: 'test@example.com' } });
  const paid = await (await get(`/api/order?id=${j.id}&session_id=cs_test_1`)).json();
  assert.equal(paid.status, 'paid'); assert.deepEqual(paid.windows.map(w => w.name), ['Lounge', 'Bedroom']);

  // admin needs the password; shows paid orders, all on request
  assert.equal((await get('/admin')).status, 401);
  const auth = p => ({ headers: { Authorization: 'Basic ' + Buffer.from('admin:' + p).toString('base64') } });
  assert.equal((await get('/admin', auth('wrong'))).status, 401);
  const page = await (await get('/admin', auth('test-admin-pass'))).text();
  assert.match(page, new RegExp(j.id)); assert.match(page, /Paid orders \(1\)/);
  assert.match(await (await get('/admin?all=1', auth('test-admin-pass'))).text(), /All checkouts \(2\)/);
  const full = await (await get('/admin/orders/cs_test_1', auth('test-admin-pass'))).json();
  assert.equal(full.payment.amount_paid, sum / 100); assert.equal(full.payment.amount_mismatch, undefined);
  assert.equal(full.windows[0].product, 'Shutters_PVC'); assert.equal(full.customer.phone, '000'); assert.equal(full.delivery.region, 'Canterbury');
  // the $1 test payment is admin-only and shows as TEST
  assert.equal((await get('/admin/test-payment', { redirect: 'manual' })).status, 401);
  const tp = await get('/admin/test-payment', { ...auth('test-admin-pass'), redirect: 'manual' });
  assert.equal(tp.status, 303); assert.equal(tp.headers.get('location'), 'https://checkout.stripe.test/pay');
  assert.equal(created.line_items[0].price_data.unit_amount, 100); assert.equal(created.line_items[0].price_data.currency, 'nzd');
  const tid = created.metadata.order_id, tsid = [...sessions.keys()].pop();
  Object.assign(sessions.get(tsid), { payment_status: 'paid', status: 'complete' });
  const tpaid = await (await get(`/api/order?id=${tid}&session_id=${tsid}`)).json();
  assert.equal(tpaid.status, 'paid'); assert.equal(tpaid.total, 1); assert.deepEqual(tpaid.windows, []);
  assert.match(await (await get('/admin', auth('test-admin-pass'))).text(), /TEST/);
  console.log('server: all checks passed');
} finally { server.close(); }
