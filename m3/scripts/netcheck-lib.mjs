// Key-free network check: DNS lookups + an encrypted (TLS) handshake per IP family. It sends NO HTTP request,
// reads NO API key and costs nothing. Testable: all network functions are injected.
export const TARGET = 'api.sinorouter.ai';
export const CONTROLS = ['example.com', 'google.com'];

export async function probeHost(host, { resolve4, resolve6, tlsProbe, timeoutMs = 8000 }) {
  const out = { host };
  for (const [fam, resolve] of [['v4', resolve4], ['v6', resolve6]]) {
    let ips = [];
    try { ips = await resolve(host); out[`dns_${fam}`] = ips.length ? 'ok' : 'none'; }
    catch (e) { out[`dns_${fam}`] = String(e && e.code || 'error'); }
    out[`tls_${fam}`] = ips.length ? await tlsProbe(ips[0], host, timeoutMs) : 'skipped';
  }
  return out;
}

const ok = r => r && (r.tls_v4 === 'ok' || r.tls_v6 === 'ok');
const dnsOk = r => r && (r.dns_v4 === 'ok' || r.dns_v6 === 'ok');

/** Plain-language verdict from probe results. */
export function verdict(target, controls) {
  const exampleOk = ok(controls.find(c => c.host === 'example.com'));
  const googleOk = ok(controls.find(c => c.host === 'google.com'));
  if (ok(target)) {
    const v6note = target.tls_v4 === 'ok' && target.tls_v6 !== 'ok' && target.tls_v6 !== 'skipped' ? ' IPv6 fails but IPv4 works.' : '';
    return { code: 'reachable', text: `SinoRouter is reachable from this phone.${v6note} If the backend still reports provider_unreachable, send the "net" word from its log line.` };
  }
  if (!controls.some(ok)) return { code: 'no_internet', text: 'No test site is reachable. This phone/Termux has no working internet path right now.' };
  if (!dnsOk(target)) return { code: 'dns', text: 'This phone cannot look up api.sinorouter.ai (DNS). Check Android Private DNS, any VPN or ad-blocker, or try the other network (Wi-Fi vs mobile data).' };
  if (exampleOk && !googleOk) return { code: 'filtered', text: 'Lookups work but secure connections to SinoRouter and Google fail while example.com works. The network (Wi-Fi/ISP, VPN or firewall) is blocking or breaking them. Try the other network (Wi-Fi vs mobile data).' };
  return { code: 'sinorouter_unreachable', text: 'Other sites work but SinoRouter does not answer a secure connection from this network. Try the other network; if it also fails, SinoRouter may be down.' };
}

export async function runNetCheck(deps) {
  const target = await probeHost(TARGET, deps);
  const controls = [];
  for (const h of CONTROLS) controls.push(await probeHost(h, deps));
  return { target, controls, verdict: verdict(target, controls) };
}
