/**
 * Provider definitions for netblip.
 *
 * Each provider resolves to a set of URLs used for latency, download, and upload tests.
 *
 * Built-in providers:
 *   cloudflare  — Cloudflare speed.cloudflare.com (default)
 *   fast        — Netflix fast.com CDN (download + latency only; upload falls back to Cloudflare)
 */

const CLOUDFLARE = {
  latencyUrl:  'https://speed.cloudflare.com/__down?bytes=0',
  downloadUrl: 'https://speed.cloudflare.com/__down?bytes=25000000',
  uploadUrl:   'https://speed.cloudflare.com/__up',
};

/**
 * Fetch fast.com's API token from their app bundle, then resolve CDN test URLs.
 * Returns Cloudflare fallback URLs for upload (fast.com has no upload endpoint).
 */
async function resolveFast() {
  // 1. Find the app bundle URL in the fast.com homepage
  const html = await fetch('https://fast.com/', { cache: 'no-store' }).then(r => r.text());
  const scriptMatch = html.match(/src="(\/app-[a-z0-9]+\.js)"/);
  if (!scriptMatch) throw new Error('[netblip] fast.com: could not locate app bundle');

  // 2. Extract the API token from the bundle
  const bundle = await fetch(`https://fast.com${scriptMatch[1]}`).then(r => r.text());
  const tokenMatch = bundle.match(/token\s*:\s*"([a-zA-Z0-9]+)"/);
  if (!tokenMatch) throw new Error('[netblip] fast.com: could not extract API token');

  // 3. Get test server URLs from the API
  const token = tokenMatch[1];
  const data = await fetch(
    `https://api.fast.com/netflix/speedtest/v2?https=true&token=${token}&urlCount=3`,
    { cache: 'no-store' }
  ).then(r => r.json());

  const targets = data?.targets;
  if (!targets?.length) throw new Error('[netblip] fast.com: no test servers returned');

  // Use the first target for download; build a latency URL from the same host
  const downloadUrl = targets[0].url;
  const latencyUrl  = new URL(downloadUrl).origin + '/';

  return {
    latencyUrl,
    downloadUrl,
    // fast.com has no upload endpoint — fall back to Cloudflare
    uploadUrl: CLOUDFLARE.uploadUrl,
    _uploadNote: 'fast.com has no upload endpoint; upload measured via Cloudflare',
  };
}

/**
 * Resolve provider URLs by name.
 *
 * @param {string} [name='cloudflare'] - Provider name: 'cloudflare' | 'fast'
 * @returns {Promise<{ latencyUrl: string, downloadUrl: string, uploadUrl: string, _uploadNote?: string }>}
 */
export async function resolveProvider(name = 'cloudflare') {
  switch (name.toLowerCase()) {
    case 'cloudflare':
      return { ...CLOUDFLARE };
    case 'fast':
      return resolveFast();
    default:
      throw new Error(`[netblip] Unknown provider "${name}". Available: cloudflare, fast`);
  }
}

export const PROVIDERS = ['cloudflare', 'fast'];
