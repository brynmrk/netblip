/**
 * Minimal Fast.com HTTP response fixtures for deterministic provider tests.
 */
export const CDN_URL = 'https://example.nflxvideo.net/range/0-0';

export function fastHomepage() {
  return {
    ok: true,
    status: 200,
    text: async () => '<script src="/app-abc123.js"></script>',
  };
}

export function fastBundle(token) {
  return {
    ok: true,
    status: 200,
    text: async () => `token: "${token}"`,
  };
}

export function fastTargets(targets = [{ url: CDN_URL }]) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ targets }),
  };
}

export function fastRejected(status = 403) {
  return { ok: false, status };
}

export function fastRange() {
  return {
    ok: true,
    status: 206,
    arrayBuffer: async () => new ArrayBuffer(1),
  };
}
