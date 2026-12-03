'use strict';
/* The /pq page: which treasury and FP&A vendors' public hosts agree to a post-quantum key exchange, measured weekly. */
const { load } = require('./pq');
const { slug } = require('./ai');
const theme = require('./theme');

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { if (!d) return ''; const t = new Date(d); return t.getUTCDate() + ' ' + MON[t.getUTCMonth()] + ' ' + t.getUTCFullYear(); };
const ROLES = [['login', 'Login'], ['api', 'API']];
const CERT = { rsa: 'RSA', ec: 'Elliptic curve', ed25519: 'Elliptic curve', ed448: 'Elliptic curve' };
const certWord = k => (!k ? '' : /^ml-dsa|^slh-dsa/i.test(k) ? 'Post-quantum' : CERT[k] || k);

/* state of one host: yes (post-quantum), no (classical), down (unreachable), wait (listed, not checked yet), na (not listed) */
function state(host, scans) {
  if (!host) return { k: 'na' };
  const s = scans[host.host];
  if (!s) return { k: 'wait', host: host.host, tag: host.tag };
  return { k: s.pq === true ? 'yes' : s.pq === false ? 'no' : 'down', host: host.host, tag: host.tag, s };
}
const MARK = { yes: '●', no: '○', down: '?', wait: '·', na: '' };
const WORD = { yes: 'Post-quantum key exchange', no: 'Classical key exchange only', down: 'Could not be reached', wait: 'Not checked yet', na: 'No public host found' };
/* what the cell says under its mark: the dates only when a host switched after the first check, and plain words for the empty states */
const SMALL = { down: 'no answer', wait: 'pending', na: 'not public' };
const dayOf = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
function switchedLater(s) { return !!(s && s.pq_since && s.first_at && dayOf(s.pq_since) > dayOf(s.first_at)); }

function cell(st) {
  const detail = st.s ? [st.s.tls, st.s.grp, st.s.error].filter(Boolean).join(', ') : '';
  const lines = [];
  if (st.k === 'yes' && switchedLater(st.s)) lines.push('since ' + day(st.s.pq_since));
  if (st.tag) lines.push(st.tag);
  if (SMALL[st.k]) lines.push(SMALL[st.k]);
  return '<td class="c ' + st.k + '" title="' + esc(WORD[st.k] + (st.host ? ': ' + st.host : '') + (detail ? ' (' + detail + ')' : '')) + '">' +
    (st.k === 'yes' || st.k === 'no' ? '<span class="dot ' + st.k + '" aria-hidden="true"></span>' : '<span class="m" aria-hidden="true">' + MARK[st.k] + '</span>') +
    '<span class="sr">' + WORD[st.k] + '</span>' +
    lines.map(l => '<small>' + esc(l) + '</small>').join('') + '</td>';
}

function row(v, scans) {
  const states = ROLES.map(([r]) => state((v.hosts || []).find(h => h.role === r), scans));
  const first = states.find(s => s.s && s.s.cert_key);
  const cert = first ? certWord(first.s.cert_key) : '';
  return '<tr id="' + slug(v.system) + '"><th scope="row"><a href="#hosts-' + slug(v.system) + '">' + esc(v.system) + '</a></th>' +
    states.map(cell).join('') + '<td class="cert">' + esc(cert) + '</td></tr>';
}
function table(list, caption, scans) {
  return '<div class="tw"><table><caption>' + esc(caption) + '</caption><thead><tr><th scope="col">System</th>' +
    ROLES.map(([, l]) => '<th scope="col">' + l + '</th>').join('') + '<th scope="col">Certificate</th></tr></thead><tbody>' +
    list.map(v => row(v, scans)).join('') + '</tbody></table></div>';
}
function hostList(v, scans) {
  const items = (v.hosts || []).map(h => {
    const st = state(h, scans);
    const when = st.s ? ', checked ' + day(st.s.at) : '';
    return '<li><b>' + esc(h.role === 'api' ? 'API' : 'Login') + '</b> <code>' + esc(h.host) + '</code>: ' + esc(WORD[st.k]) + esc(when) +
      (h.note ? ' <small>(' + esc(h.note) + ')</small>' : '') +
      (h.src ? ' <a href="' + esc(h.src) + '" rel="noopener" target="_blank">where we found the host</a>' : '') + '</li>';
  });
  if (!items.length) items.push('<li>No shared login or API host named on the vendor\'s public pages (customers usually get their own address).</li>');
  return '<section class="src" id="hosts-' + slug(v.system) + '"><h3>' + esc(v.system) + (v.self ? ' <small>runs this site</small>' : '') + '</h3><ul>' + items.join('') + '</ul></section>';
}

/* counts over the latest result of every listed host */
function tally(vendors, scans) {
  const t = { listed: 0, checked: 0, yes: 0 };
  for (const v of vendors) for (const h of v.hosts || []) {
    t.listed++;
    const s = scans[h.host];
    if (s && s.pq !== null) { t.checked++; if (s.pq) t.yes++; }
  }
  return t;
}

function pqPage(site, scans) {
  const d = load();
  const others = d.vendors.filter(v => !v.self);
  const self = d.vendors.filter(v => v.self);
  const by = seg => others.filter(v => v.segment === seg).sort((a, b) => a.system.localeCompare(b.system));
  const t = tally(others.filter(v => v.segment !== 'Bank'), scans);
  const tb = tally(others.filter(v => v.segment === 'Bank'), scans);
  const last = Object.values(scans).reduce((m, s) => (!m || s.at > m ? s.at : m), null);
  const head = t.checked ? t.yes + ' of ' + t.checked + ' vendor hosts agree to a post-quantum key exchange.' + (tb.checked ? ' Banks: ' + tb.yes + ' of ' + tb.checked + '.' : '') : 'The first weekly check has not run yet.';
  const desc = 'Which treasury and FP&A vendors\' and banks\' public login and API hosts agree to a post-quantum key exchange. Measured, not declared. ' + head;
  const url = site + '/pq';
  const segs = [['TMS', 'Treasury management', 'TMS and treasury platforms'], ['EPM', 'EPM and FP&A', 'EPM and planning platforms'], ['Bank', 'Banks', 'Corporate banking portals and bank APIs']]
    .filter(([s]) => by(s).length)
    .map(([s, h, c]) => '<h2>' + esc(h) + '</h2>\n' + table(by(s), c, scans)).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#07070f">${theme.HEAD}
<title>Post-quantum check · Treasury &amp; FP&amp;A Synapses</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article"><meta property="og:title" content="Post-quantum check: TMS, FP&amp;A platforms and banks"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(site)}/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
:root{--bg:#07070f;--sheet:#13131f;--line:#23233a;--fg:#e8ecf5;--dim:#9a9ab8;--faint:#6a6a8e;--accent:#E6FF00;--yes:#36d6a0;--down:#ffb000;--link:#8fb3ff;color-scheme:dark;
  --font:'DM Sans',system-ui,-apple-system,'Segoe UI',sans-serif;--mono:'JetBrains Mono',ui-monospace,Menlo,monospace}
:root[data-theme="light"]{--bg:#f6f6fa;--sheet:#ffffff;--line:#dcdce8;--fg:#14142a;--dim:#4a4a68;--faint:#73738f;--accent:#5b4bd6;--yes:#0f8a5f;--down:#a36400;--link:#2f5fd0;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:400 15px/1.55 var(--font)}
main{max-width:880px;margin:0 auto;padding-block:32px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
a{color:var(--link)}
.back{font:500 12px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;text-decoration:none;color:var(--dim)}
h1{font-size:clamp(26px,5vw,38px);line-height:1.15;margin:18px 0 10px;text-wrap:balance}
h2{font-size:19px;margin:36px 0 10px}
.lede{color:var(--dim);max-width:64ch;margin:0 0 14px}
.big{font-size:20px;font-weight:600;margin:20px 0 4px}
.asof{font:400 12px/1.4 var(--mono);color:var(--faint)}
.box{background:var(--sheet);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:20px 0;color:var(--dim);font-size:13.5px}
.box b{color:var(--fg)}
.box ul{margin:6px 0 0;padding-left:18px}
.legend{display:flex;flex-wrap:wrap;gap:14px;font:400 12.5px/1.4 var(--mono);color:var(--dim);margin:8px 0 4px}
.tw{overflow-x:auto;margin:10px 0}
table{border-collapse:collapse;width:100%;min-width:300px;font-size:14px}
caption{text-align:left;font:600 12px/1.3 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--faint);padding:0 0 8px}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:center}
thead th:first-child{text-align:left}
thead th{font:500 11.5px/1.3 var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
tbody th{text-align:left;font-weight:500}
tbody th a{color:var(--fg);text-decoration:none}
tbody th a:hover{text-decoration:underline}
.c .m{font-size:16px;line-height:1}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;box-sizing:border-box;vertical-align:middle}
.dot.yes{background:var(--yes)}
.dot.no{border:2px solid var(--dim)}
.legend .dot{margin-right:6px;vertical-align:-1px}
.c small{display:block;font:400 10.5px/1.3 var(--mono);color:var(--faint);margin-top:2px}
.yes .m{color:var(--yes)}.no .m{color:var(--dim)}.wait .m{color:var(--faint)}.down .m{color:var(--down)}
.cert{font-size:13px;color:var(--dim)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.self{margin-top:26px;border:1px dashed var(--line);border-radius:10px;padding:6px 10px 2px}
.self p{color:var(--dim);font-size:13.5px;margin:6px 4px 0}
.src{border-top:1px solid var(--line);padding:12px 0}
.src h3{font-size:15px;margin:0 0 6px}
.src h3 small{font:400 11px/1 var(--mono);color:var(--faint);margin-left:6px}
.src ul{margin:0;padding-left:18px;color:var(--dim);font-size:13.5px}
.src li{margin:3px 0}
.src b{color:var(--fg);font-weight:600}
code{font:400 12.5px/1 var(--mono)}
@media (max-width:520px){th,td{padding:8px 4px}tbody th{font-size:13px}thead th{font-size:10px;letter-spacing:.02em}}
footer{margin-top:40px;color:var(--faint);font-size:12.5px}${theme.CSS}
</style></head><body>${theme.BUTTON}<main>
<a class="back" href="/">← Treasury &amp; FP&amp;A Synapses</a>
<h1>Post-quantum check</h1>
<p class="lede">Encrypted traffic recorded today can be decrypted later, once a large enough quantum computer exists. A post-quantum key exchange closes that door for the connection itself. This page checks, every week, whether the public login and API hosts of treasury and FP&amp;A vendors, and of the banks treasurers connect to, agree to one. Measured, not declared. Alphabetical, not ranked.</p>
<p class="big">${esc(head)}</p>
<p class="asof">${last ? 'Last check ' + esc(day(last)) + '.' : 'Not checked yet.'} Same method for every host.</p>
<div class="legend"><span><span class="dot yes" aria-hidden="true"></span>Post-quantum key exchange</span><span><span class="dot no" aria-hidden="true"></span>Classical only</span><span><span style="color:var(--down)">?</span> Could not be reached</span><span>Not public: the vendor names no shared host</span></div>
${segs}
${self.length ? '<div class="self">' + table(self, 'The company that runs this site', scans) + '<p>K-φ runs this page, so it is shown apart. Its hosts are checked the same way, every week.</p></div>' : ''}
<div class="box"><b>What this checks, and what it does not</b><ul>
<li>It checks one thing: whether the connection between a browser and the vendor's public host can use a post-quantum key exchange. ${esc(d.method)}</li>
<li>${esc(d.rule)}</li>
<li>It does not check anything behind that host: internal systems, bank channels (EBICS, SWIFT, host-to-host file transfers), or how customer data is stored.</li>
<li>Many hosts sit behind a content delivery network. A yes then means the public leg is protected, not the vendor's whole chain.</li>
<li>The certificate column shows the key type of the host's certificate. Almost every certificate is still RSA or elliptic curve, because post-quantum certificates are not yet issued by public authorities. A classical certificate does not undo a post-quantum key exchange; it matters for impersonation once a quantum computer exists, not for recorded traffic.</li>
</ul></div>
<h2>Hosts checked</h2>
${by('TMS').concat(by('EPM'), by('Bank'), self).map(v => hostList(v, scans)).join('\n')}
<footer>Part of <a href="/">Treasury &amp; FP&amp;A Synapses</a>. Public hosts only. See also <a href="/ai">AI on the public record</a>.</footer>
</main>${theme.script('#07070f', '#f6f6fa')}</body></html>`;
}

module.exports = { pqPage, tally, state };
