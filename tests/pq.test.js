'use strict';
/* Post-quantum check: the probe tells post-quantum, classical and unreachable apart on real local TLS servers;
   the hand-kept host list follows its rules; scans are stored and the page reads the latest one. */
const test = require('node:test');
const assert = require('node:assert');
const tls = require('tls');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { probe, supportedPqGroups, scanAll, latest, load } = require('../scripts/pq');
const { pqPage, tally } = require('../scripts/pq-page');
const { ready } = require('./setup');
const { makePool } = require('../scripts/db');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
  '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
const creds = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
const serve = opts => new Promise(r => { const s = tls.createServer({ ...creds, ...opts }, c => c.end()).listen(0, '127.0.0.1', () => r(s)); });
const canPq = supportedPqGroups().length > 0;

test('the probe answers yes only when the server completes a post-quantum handshake', { skip: !canPq && 'runtime without ML-KEM' }, async () => {
  const pqS = await serve({ ecdhCurve: 'X25519MLKEM768:X25519' });
  const tls13 = await serve({ ecdhCurve: 'X25519:P-256' });
  const tls12 = await serve({ ecdhCurve: 'P-256', maxVersion: 'TLSv1.2' });
  try {
    const a = await probe('127.0.0.1', { port: pqS.address().port });
    assert.strictEqual(a.pq, true); assert.strictEqual(a.group, 'X25519MLKEM768'); assert.strictEqual(a.tls, 'TLSv1.3'); assert.strictEqual(a.certKey, 'ec');
    const b = await probe('127.0.0.1', { port: tls13.address().port });
    assert.strictEqual(b.pq, false); assert.strictEqual(b.tls, 'TLSv1.3'); assert.strictEqual(b.group, 'X25519');
    const c = await probe('127.0.0.1', { port: tls12.address().port });
    assert.strictEqual(c.pq, false); assert.strictEqual(c.tls, 'TLSv1.2');
    const port = tls12.address().port;
    tls12.close();
    await new Promise(r => setTimeout(r, 50));
    const d = await probe('127.0.0.1', { port });
    assert.strictEqual(d.pq, null); assert.ok(d.error);
  } finally { pqS.close(); tls13.close(); tls12.close(); }
});

test('a runtime that cannot offer a post-quantum group refuses to probe instead of answering no', async () => {
  await assert.rejects(probe('127.0.0.1', { port: 1, groups: [] }), /cannot offer a post-quantum group/);
});

test('every listed host has a role, a bare hostname and the public page it came from; K-φ is marked as the owner', () => {
  const d = load();
  const seen = new Set();
  for (const v of d.vendors) {
    assert.ok(['TMS', 'EPM', 'Bank', 'Both'].includes(v.segment), v.system);
    for (const h of v.hosts || []) {
      assert.ok(['login', 'api'].includes(h.role), v.system + ' ' + h.host);
      assert.match(h.host, /^[a-z0-9.-]+\.[a-z]{2,}$/, v.system + ' host must be a bare hostname');
      assert.match(h.src || '', /^https:\/\//, v.system + ' ' + h.host + ' needs a source');
      assert.ok(!/linkedin\.com/i.test(h.src), 'LinkedIn is never a source');
      assert.ok(!seen.has(h.host), h.host + ' listed twice');
      seen.add(h.host);
    }
  }
  assert.strictEqual(d.vendors.filter(v => v.self).length, 1);
});

test('a scan is stored per host, the page shows the latest result and counts only vendors, never K-φ', async () => {
  await ready({ reset: true });
  const pool = makePool();
  try {
    const list = [
      { system: 'Acme TMS', segment: 'TMS', hosts: [{ role: 'login', host: 'app.acme.test' }, { role: 'api', host: 'api.acme.test' }] },
      { system: 'K-φ', segment: 'Both', self: true, hosts: [{ role: 'login', host: 'us.k-phi.com' }] },
    ];
    const answers = { 'app.acme.test': { pq: false, tls: 'TLSv1.3', group: 'X25519', certKey: 'rsa', error: '' },
      'api.acme.test': { pq: null, tls: '', group: '', certKey: '', error: 'ENOTFOUND' },
      'us.k-phi.com': { pq: true, tls: 'TLSv1.3', group: 'X25519MLKEM768', certKey: 'ec', error: '' } };
    const r = await scanAll(pool, { list, probeFn: async h => answers[h], log: () => {} });
    assert.deepStrictEqual(r, { hosts: 3, yes: 1, no: 1, unreachable: 1 });
    answers['app.acme.test'] = { pq: true, tls: 'TLSv1.3', group: 'X25519MLKEM768', certKey: 'rsa', error: '' };
    await scanAll(pool, { list, probeFn: async h => answers[h], log: () => {} });
    const scans = await latest(pool);
    assert.strictEqual(scans['app.acme.test'].pq, true, 'latest run wins');
    assert.ok(scans['app.acme.test'].pq_since, 'first post-quantum date kept');
    assert.strictEqual(scans['api.acme.test'].pq, null);
    assert.deepStrictEqual(tally(list.filter(v => !v.self), scans), { listed: 2, checked: 1, yes: 1 });
  } finally { await pool.end(); }
});

test('the page says what it does not check, never claims more than key exchange, and has no em dashes', () => {
  const html = pqPage('https://synapse.example', {});
  assert.ok(html.includes('The first weekly check has not run yet.'));
  assert.ok(html.includes('does not check anything behind that host'));
  assert.ok(!/quantum[- ](resilient|safe|proof)/i.test(html), 'only "post-quantum key exchange", never a blanket claim');
  assert.ok(!/—/.test(html.replace(/<style[\s\S]*?<\/style>/, '')), 'no em dashes in copy');
  for (const v of load().vendors) assert.ok(html.includes('id="hosts-'), v.system);
});

test('banks get their own section and their own count, never mixed into the vendor headline', () => {
  const list = load().vendors;
  const bank = list.find(v => v.segment === 'Bank' && v.hosts.length);
  const vendor = list.find(v => v.segment === 'TMS' && v.hosts.length);
  const scans = {
    [bank.hosts[0].host]: { pq: true, at: new Date(), pq_since: new Date() },
    [vendor.hosts[0].host]: { pq: false, at: new Date() },
  };
  const html = pqPage('https://synapse.example', scans);
  assert.ok(html.includes('0 of 1 vendor hosts agree to a post-quantum key exchange. Banks: 1 of 1.'));
  assert.ok(html.includes('Corporate banking portals and bank APIs'));
  assert.ok(html.indexOf('id="hosts-' ) > 0 && html.includes('id="hosts-' + require('../scripts/ai').slug(bank.system) + '"'));
});

test('cells say "not public", "pending" and "no answer" in words, a tag when the host is special, and a date only after a switch', () => {
  const { pqPage: page } = require('../scripts/pq-page');
  const list = load().vendors;
  const kyriba = list.find(v => v.system === 'Kyriba');
  const agicap = list.find(v => v.system === 'Agicap');
  const d1 = new Date('2026-12-03T10:00:00Z'), d2 = new Date('2026-12-10T10:00:00Z');
  const scans = {
    [kyriba.hosts[0].host]: { pq: false, at: d1, first_at: d1 },
    'app.agicap.com': { pq: true, at: d1, first_at: d1, pq_since: d1 },
    'api.agicap.com': { pq: true, at: d2, first_at: d1, pq_since: d2 },
  };
  const html = page('https://synapse.example', scans);
  const row = name => { const i = html.indexOf('<tr id="' + require('../scripts/ai').slug(name) + '"'); return html.slice(i, html.indexOf('</tr>', i)); };
  assert.ok(row('Kyriba').includes('<small>demo</small>'));
  assert.ok(row('AccessPay').includes('<small>not public</small>'));
  assert.ok(row(agicap.system).includes('since 10 Dec 2026'), 'a host that switched after the first check shows its date');
  assert.strictEqual((row(agicap.system).match(/since /g) || []).length, 1, 'a host post-quantum from the first check shows no date');
  assert.ok(!list.some(v => v.system === 'NatWest'), 'no bank tested on its marketing site');
  assert.ok(!list.find(v => v.system === 'Kantox').hosts.length);
});

test('/ai and /pq share the map theme key, start dark, and carry the switch', () => {
  const { aiPage } = require('../scripts/ai');
  for (const html of [pqPage('https://synapse.example', {}), aiPage('https://synapse.example')]) {
    assert.ok(html.includes('localStorage.getItem("synapse.theme")'), 'same key as the map');
    assert.ok(html.includes('id="theme-btn"'));
    assert.ok(html.includes(':root[data-theme="light"]{'), 'light palette keyed on the switch');
    assert.ok(!/prefers-color-scheme: light/.test(html), 'the system setting no longer overrides the choice');
    assert.ok(html.includes('startViewTransition') && html.includes('prefers-reduced-motion'));
  }
});

test('classical reads as an empty circle next to the filled one, never as a dash or in red', () => {
  const list = load().vendors;
  const v = list.find(x => x.segment === 'TMS' && x.hosts.length);
  const html = pqPage('https://synapse.example', { [v.hosts[0].host]: { pq: false, at: new Date(), first_at: new Date() } });
  const i = html.indexOf('<tr id="' + require('../scripts/ai').slug(v.system) + '"');
  assert.ok(html.slice(i, html.indexOf('</tr>', i)).includes('class="dot no"'));
  assert.ok(html.includes('<span class="dot no" aria-hidden="true"></span>Classical only'));
  assert.ok(/\.dot\{[^}]*width:10px;height:10px/.test(html), 'filled and empty marks are the same size');
  assert.ok(!/#(e5|f0|ff)[0-4][0-4][0-4][0-4]\b|\bred\b/i.test(html.replace(/<style[\s\S]*?<\/style>/, '').replace(/recorded/g, '')), 'no red on the page');
});
