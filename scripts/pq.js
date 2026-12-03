'use strict';
/* Post-quantum check: does a public host agree to a post-quantum key exchange when a client offers one?
   The probe opens a TLS 1.3 handshake offering only hybrid post-quantum groups. If the server completes it,
   the answer is yes. If not, a second ordinary handshake tells "no" (the host answers, classically) from
   "unreachable". It never logs in, sends no request and reads nothing behind the handshake.
   Hosts live in data/pq-hosts.json, written by hand, each with the public page that names it. */
const fs = require('fs');
const path = require('path');
const tls = require('tls');

const FILE = path.join(__dirname, '..', 'data', 'pq-hosts.json');
const PQ_GROUPS = ['X25519MLKEM768', 'SecP256r1MLKEM768', 'SecP384r1MLKEM1024'];
const TIMEOUT_MS = 10000;

/* The groups this runtime can offer. An empty list means the scan must not run: every host would read "no". */
function supportedPqGroups() {
  return PQ_GROUPS.filter(g => {
    try { tls.createSecureContext({ ecdhCurve: g }); return true; } catch (e) { return false; }
  });
}

function handshake(host, port, opts) {
  return new Promise(resolve => {
    let done = false;
    const finish = r => { if (done) return; done = true; try { sock.destroy(); } catch (e) { /* closed */ } resolve(r); };
    const sock = tls.connect({ host, port, servername: /^[\d.:]+$/.test(host) ? undefined : host, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'], ...opts }, () => {
      const cert = sock.getPeerX509Certificate && sock.getPeerX509Certificate();
      let certKey = '';
      try { certKey = cert ? cert.publicKey.asymmetricKeyType || '' : ''; } catch (e) { certKey = ''; }
      const eph = sock.getEphemeralKeyInfo ? sock.getEphemeralKeyInfo() : {};
      finish({ ok: true, tls: sock.getProtocol() || '', group: (eph && eph.name) || '', certKey });
    });
    sock.setTimeout(TIMEOUT_MS, () => finish({ ok: false, error: 'timeout' }));
    sock.on('error', e => finish({ ok: false, error: e.code || e.message }));
  });
}

/* { pq: true|false|null, tls, group, certKey, error }. pq null means the host could not be reached. */
async function probe(host, { port = 443, groups } = {}) {
  const offer = groups || supportedPqGroups();
  if (!offer.length) throw new Error('this runtime cannot offer a post-quantum group (needs OpenSSL 3.5 or later)');
  const pq = await handshake(host, port, { ecdhCurve: offer.join(':'), minVersion: 'TLSv1.3' });
  if (pq.ok) return { pq: true, tls: pq.tls, group: pq.group || offer[0], certKey: pq.certKey, error: '' };
  const plain = await handshake(host, port, {});
  if (plain.ok) return { pq: false, tls: plain.tls, group: plain.group, certKey: plain.certKey, error: '' };
  return { pq: null, tls: '', group: '', certKey: '', error: plain.error || pq.error || 'unreachable' };
}

let data = null;
function load() {
  if (!data) data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  return data;
}

async function saveScan(pool, row) {
  await pool.query(
    'insert into pq_scans (host, vendor, role, pq, tls, grp, cert_key, error) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [row.host, row.vendor, row.role, row.pq, row.tls, row.group, row.certKey, row.error]);
}

/* Scans every host of the list, one at a time, and keeps one row per host per run. */
async function scanAll(pool, { list = load().vendors, probeFn = probe, log = console.log } = {}) {
  const groups = supportedPqGroups();
  if (!groups.length) throw new Error('refusing to scan: this runtime cannot offer a post-quantum group');
  const out = { hosts: 0, yes: 0, no: 0, unreachable: 0 };
  for (const v of list) {
    for (const h of v.hosts || []) {
      const r = await probeFn(h.host, { groups });
      await saveScan(pool, { host: h.host, vendor: v.system, role: h.role, ...r });
      out.hosts++;
      if (r.pq === true) out.yes++; else if (r.pq === false) out.no++; else out.unreachable++;
      log(h.host + ' ' + (r.pq === true ? 'post-quantum' : r.pq === false ? 'classical' : 'unreachable (' + r.error + ')') + (r.tls ? ' ' + r.tls : '') + (r.group ? ' ' + r.group : ''));
    }
  }
  return out;
}

/* Latest result per host, plus the first time it was seen post-quantum. */
async function latest(pool) {
  const { rows } = await pool.query(`
    select distinct on (host) host, vendor, role, pq, tls, grp, cert_key, error, at,
      (select min(at) from pq_scans p where p.host = s.host and p.pq) as pq_since,
      (select min(at) from pq_scans p where p.host = s.host) as first_at
    from pq_scans s order by host, at desc`);
  const by = {};
  for (const r of rows) by[r.host] = r;
  return by;
}

if (require.main === module) {
  const { makePool } = require('./db');
  const pool = makePool();
  scanAll(pool).then(r => { console.log('pq scan: ' + JSON.stringify(r)); return pool.end(); })
    .catch(e => { console.error(e); process.exit(1); });
}

module.exports = { probe, supportedPqGroups, scanAll, latest, load, PQ_GROUPS };
