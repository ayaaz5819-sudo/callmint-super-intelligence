// Run on the phone:  node scripts/check-network.mjs
// Free and key-free: DNS lookups + TLS handshakes only. No HTTP request, no API key, no credits.
import dns from 'node:dns/promises';
import tls from 'node:tls';
import { runNetCheck } from './netcheck-lib.mjs';

function tlsProbe(ip, servername, timeoutMs) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const s = tls.connect({ host: ip, port: 443, servername, timeout: timeoutMs }, () => { resolve(`ok`); s.end(); });
    s.on('timeout', () => { resolve('timeout'); s.destroy(); });
    s.on('error', e => resolve(String(e.code || 'error')));
  });
}
const r = await runNetCheck({ resolve4: h => dns.resolve4(h), resolve6: h => dns.resolve6(h), tlsProbe });
console.log('host                 dns_v4      tls_v4      dns_v6      tls_v6');
for (const x of [r.target, ...r.controls]) console.log([x.host.padEnd(20), x.dns_v4.padEnd(11), x.tls_v4.padEnd(11), x.dns_v6.padEnd(11), x.tls_v6].join(' '));
console.log(`\nVERDICT: ${r.verdict.code}\n${r.verdict.text}\n(No API key read, no API request sent, no credits used.)`);
