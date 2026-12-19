// SSRF guard: refuse to make the server fetch private / loopback / link-local addresses.
import dns from 'node:dns';
import net from 'node:net';

const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE === '1';

function isPrivateV4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateV4(ip);
  const v = ip.toLowerCase();
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') ||
    v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}

export class BlockedHostError extends Error {}

// Resolve and verify a hostname. Throws BlockedHostError for private targets.
export async function assertPublicHost(hostname) {
  if (ALLOW_PRIVATE) return;
  const host = hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BlockedHostError(`Blocked private host: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new BlockedHostError(`Blocked private address: ${host}`);
    return;
  }
  const addrs = await dns.promises.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new BlockedHostError(`Blocked: ${host} resolves to a private address`);
  }
}

// dns.lookup replacement for http.request that re-checks at connect time (prevents DNS rebinding).
export function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err);
    if (!ALLOW_PRIVATE && addrs.some((a) => isPrivateIp(a.address))) {
      return callback(new BlockedHostError(`Blocked: ${hostname} resolves to a private address`));
    }
    if (options && options.all) return callback(null, addrs);
    callback(null, addrs[0].address, addrs[0].family);
  });
}
