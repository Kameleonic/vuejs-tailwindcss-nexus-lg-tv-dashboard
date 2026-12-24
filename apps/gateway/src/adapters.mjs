// Read-only local/private-network adapters for Alt-F NAS and DevSwarm.
// Every outbound target is validated against a strict loopback/RFC1918 allowlist
// to prevent SSRF to public or link-local metadata addresses.

const ADAPTER_TIMEOUT_MS = 1000;
const MAX_ADAPTER_BODY_BYTES = 256 * 1024;

/**
 * Checks whether an IPv4 address is loopback (127.0.0.0/8) or RFC1918 private.
 * Explicitly excludes link-local (169.254.0.0/16) and public ranges.
 * @param {string} host
 * @returns {boolean}
 */
function isPrivateIpv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^(0|[1-9][0-9]{0,2})$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Validates that a configured upstream base URL uses an allowed protocol and targets
 * only localhost, ::1, or an RFC1918/loopback IPv4 address, with no embedded credentials.
 * @param {string | undefined} rawUrl
 * @param {readonly string[]} [allowedProtocols]
 * @returns {URL | null}
 */
export function parsePrivateUpstreamUrl(rawUrl, allowedProtocols = ['http:', 'https:']) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!allowedProtocols.includes(parsed.protocol)) return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  const host = parsed.hostname.toLowerCase();
  const allowed = host === 'localhost' || host === '::1' || host === '[::1]' || isPrivateIpv4(host);
  return allowed ? parsed : null;
}

/**
 * Validates a private/loopback WebSocket URL (ws: or wss:).
 * @param {string | undefined} rawUrl
 * @returns {URL | null}
 */
export function parsePrivateWsUrl(rawUrl) {
  return parsePrivateUpstreamUrl(rawUrl, ['ws:', 'wss:']);
}

/** Reads at most MAX_ADAPTER_BODY_BYTES of a reply and drops the rest. */
async function readBoundedText(res) {
  if (!res.body?.getReader) return (await res.text()).slice(0, MAX_ADAPTER_BODY_BYTES);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < MAX_ADAPTER_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString('utf8');
    chunks.push(value);
    total += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, MAX_ADAPTER_BODY_BYTES).toString('utf8');
}

/**
 * Performs a GET request whose whole reply, headers and body, must arrive within the timeout.
 * The body is already read when this resolves, so `text()` and `json()` cannot stall.
 * @param {string} url
 * @param {Record<string, string>} headers
 * @param {typeof fetch} fetchImpl
 * @param {number} timeoutMs
 */
async function fetchWithTimeout(url, headers, fetchImpl, timeoutMs = ADAPTER_TIMEOUT_MS) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('adapter_timeout'));
    }, timeoutMs);
  });
  const request = async () => {
    const res = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) {
      res.body?.cancel?.().catch(() => {});
      return { ok: false, status: res.status, text: async () => '', json: async () => null };
    }
    const text = await readBoundedText(res);
    return { ok: true, status: res.status, text: async () => text, json: async () => JSON.parse(text) };
  };
  try {
    return await Promise.race([request(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probes an Alt-F 1.0 NAS read-only status endpoint (GET /cgi-bin/status.cgi).
 * @param {{ rawUrl?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export async function probeAltFNas({ rawUrl, fetchImpl = globalThis.fetch, timeoutMs = ADAPTER_TIMEOUT_MS }) {
  if (!rawUrl || rawUrl.trim() === '') {
    return { id: 'nas', name: 'Network storage', state: 'unknown', detail: 'Not configured' };
  }
  const baseUrl = parsePrivateUpstreamUrl(rawUrl);
  if (!baseUrl) {
    return { id: 'nas', name: 'Network storage', state: 'unknown', detail: 'Rejected non-private host' };
  }
  const target = new URL('/cgi-bin/status.cgi', baseUrl).toString();
  try {
    const res = await fetchWithTimeout(target, { Accept: 'text/html, text/plain' }, fetchImpl, timeoutMs);
    if (!res.ok) {
      return { id: 'nas', name: 'Network storage', state: 'offline', detail: `HTTP ${res.status}` };
    }
    const text = (await res.text()).slice(0, 4096);
    const isAltF = /alt-f/i.test(text);
    return {
      id: 'nas',
      name: 'Network storage',
      state: 'available',
      detail: isAltF ? 'Alt-F NAS reachable' : 'NAS HTTP reachable',
    };
  } catch {
    return { id: 'nas', name: 'Network storage', state: 'offline', detail: 'Unreachable' };
  }
}

/**
 * Probes DevSwarm read-only summary endpoint (GET /api/v1/nexus/summary).
 * Never forwards secrets or sensitive fields into the returned service object.
 * @param {{ rawUrl?: string, token?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export async function probeDevSwarm({ rawUrl, token, fetchImpl = globalThis.fetch, timeoutMs = ADAPTER_TIMEOUT_MS }) {
  if (!rawUrl || rawUrl.trim() === '') {
    return { id: 'devswarm', name: 'DevSwarm', state: 'unknown', detail: 'Not configured' };
  }
  const baseUrl = parsePrivateUpstreamUrl(rawUrl);
  if (!baseUrl) {
    return { id: 'devswarm', name: 'DevSwarm', state: 'unknown', detail: 'Rejected non-private host' };
  }
  const target = new URL('/api/v1/nexus/summary', baseUrl).toString();
  const headers = { Accept: 'application/json' };
  if (typeof token === 'string' && token.trim() !== '') {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  try {
    const res = await fetchWithTimeout(target, headers, fetchImpl, timeoutMs);
    if (res.status === 401 || res.status === 403) {
      return { id: 'devswarm', name: 'DevSwarm', state: 'offline', detail: 'Token rejected' };
    }
    if (res.status === 503) {
      return { id: 'devswarm', name: 'DevSwarm', state: 'unknown', detail: 'Summary endpoint disabled' };
    }
    if (!res.ok) {
      return { id: 'devswarm', name: 'DevSwarm', state: 'offline', detail: `HTTP ${res.status}` };
    }
    const body = await res.json();
    const counts = body && typeof body.counts === 'object' && body.counts !== null ? body.counts : {};
    const safeCounts = {
      running: Number(counts.running) || 0,
      queued: Number(counts.queued) || 0,
      blocked: Number(counts.blocked) || 0,
      needs_review: Number(counts.needs_review) || 0,
      done_today: Number(counts.done_today) || 0,
      projects_active: Number(counts.projects_active) || 0,
    };
    const rawActivity = Array.isArray(body?.recent_activity) ? body.recent_activity : [];
    const safeActivity = rawActivity.slice(0, 10).map((item) => ({
      id: Number(item?.id) || 0,
      status: typeof item?.status === 'string' ? item.status : 'unknown',
      specialist: typeof item?.specialist === 'string' ? item.specialist : '',
      updated_at: typeof item?.updated_at === 'string' ? item.updated_at : '',
    }));
    return {
      id: 'devswarm',
      name: 'DevSwarm',
      state: 'available',
      detail: `${safeCounts.running} running · ${safeCounts.needs_review} review`,
      summary: {
        emergency_stop: Boolean(body?.emergency_stop),
        counts: safeCounts,
        recent_activity: safeActivity,
        checked_at: typeof body?.checked_at === 'string' ? body.checked_at : new Date().toISOString(),
      },
    };
  } catch {
    return { id: 'devswarm', name: 'DevSwarm', state: 'offline', detail: 'Unreachable' };
  }
}

const SUNSHINE_GAMESTREAM_PORT = '47989';
const SUNSHINE_SERVERINFO_MAX_BYTES = 16 * 1024;
const SUNSHINE_STATE_PATTERN = /<state>(SUNSHINE_SERVER_(?:BUSY|FREE))<\/state>/;

/**
 * Probes a local Sunshine PC streaming host (private/loopback allowlisted).
 * Plain HTTP targets the unauthenticated GameStream `serverinfo` endpoint (port 47989 when
 * none is given; see ADR 0013) and is online only when it reports a Sunshine server state.
 * HTTPS targets the admin page, where HTTP 200, 401 or 403 means Sunshine is responding.
 * @param {{ rawUrl?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export async function probeSunshine({ rawUrl, fetchImpl = globalThis.fetch, timeoutMs = ADAPTER_TIMEOUT_MS }) {
  if (!rawUrl || rawUrl.trim() === '') {
    return { id: 'sunshine', name: 'Sunshine PC host', state: 'unknown', detail: 'Unconfigured' };
  }
  const baseUrl = parsePrivateUpstreamUrl(rawUrl);
  if (!baseUrl) {
    return { id: 'sunshine', name: 'Sunshine PC host', state: 'unknown', detail: 'Rejected non-private host' };
  }
  if (baseUrl.protocol === 'http:') {
    if (baseUrl.port === '') baseUrl.port = SUNSHINE_GAMESTREAM_PORT;
    try {
      const res = await fetchWithTimeout(new URL('/serverinfo', baseUrl).toString(), { Accept: 'application/xml, text/xml' }, fetchImpl, timeoutMs);
      if (!res.ok) {
        return { id: 'sunshine', name: 'Sunshine PC host', state: 'offline', detail: `HTTP ${res.status}` };
      }
      const body = (await res.text()).slice(0, SUNSHINE_SERVERINFO_MAX_BYTES);
      const serverState = SUNSHINE_STATE_PATTERN.exec(body)?.[1];
      if (!serverState) {
        return { id: 'sunshine', name: 'Sunshine PC host', state: 'offline', detail: 'Not a Sunshine host' };
      }
      return {
        id: 'sunshine',
        name: 'Sunshine PC host',
        state: 'available',
        detail: serverState === 'SUNSHINE_SERVER_BUSY' ? 'Online · streaming' : 'Online',
      };
    } catch {
      return { id: 'sunshine', name: 'Sunshine PC host', state: 'offline', detail: 'Offline' };
    }
  }
  const target = new URL('/', baseUrl).toString();
  try {
    const res = await fetchWithTimeout(target, { Accept: 'text/html, application/json' }, fetchImpl, timeoutMs);
    if (res.ok || res.status === 401 || res.status === 403) {
      return {
        id: 'sunshine',
        name: 'Sunshine PC host',
        state: 'available',
        detail: res.ok ? 'Online' : 'Online (auth enabled)',
      };
    }
    return { id: 'sunshine', name: 'Sunshine PC host', state: 'offline', detail: `HTTP ${res.status}` };
  } catch {
    return { id: 'sunshine', name: 'Sunshine PC host', state: 'offline', detail: 'Offline' };
  }
}

/**
 * Builds the aggregated /api/v1/status payload from configured adapters, doorbell, and media catalog.
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   doorbellStatus?: { lastEvent?: { type?: string, reason?: string, at?: string } | null } | null,
 *   libraryCatalog?: { mode?: string, items?: Array<{ id: string, title: string, extension?: string, streamUrl?: string }> } | null
 * }} options
 */
export async function buildStatusPayload({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = ADAPTER_TIMEOUT_MS,
  doorbellStatus = null,
  libraryCatalog = null,
}) {
  const [nas, devswarm, sunshine] = await Promise.all([
    probeAltFNas({ rawUrl: env.NEXUS_NAS_URL, fetchImpl, timeoutMs }),
    probeDevSwarm({
      rawUrl: env.NEXUS_DEVSWARM_URL,
      token: env.NEXUS_DEVSWARM_TOKEN,
      fetchImpl,
      timeoutMs,
    }),
    probeSunshine({ rawUrl: env.NEXUS_SUNSHINE_URL, fetchImpl, timeoutMs }),
  ]);

  const hasLiveAdapter = Boolean(
    parsePrivateUpstreamUrl(env.NEXUS_NAS_URL) ||
      parsePrivateUpstreamUrl(env.NEXUS_DEVSWARM_URL) ||
      parsePrivateUpstreamUrl(env.NEXUS_SUNSHINE_URL) ||
      libraryCatalog?.mode === 'live',
  );

  const services = [
    { id: nas.id, name: nas.name, state: nas.state, detail: nas.detail },
    { id: devswarm.id, name: devswarm.name, state: devswarm.state, detail: devswarm.detail },
    { id: sunshine.id, name: sunshine.name, state: sunshine.state, detail: sunshine.detail },
    { id: 'home-assistant', name: 'Home Assistant', state: 'unknown', detail: 'Not configured' },
  ];

  const recentActivity = [];
  for (const run of devswarm.summary?.recent_activity ?? []) {
    const spec = run.specialist ? ` (${run.specialist})` : '';
    recentActivity.push({
      id: `devswarm-${run.id}`,
      label: `DevSwarm Run #${run.id} · ${run.status}${spec}`,
      source: 'devswarm',
      timestamp: run.updated_at || undefined,
    });
  }
  if (doorbellStatus?.lastEvent?.type) {
    const labelType = String(doorbellStatus.lastEvent.type).replace(/_/g, ' ');
    recentActivity.push({
      id: `doorbell-${doorbellStatus.lastEvent.at ?? 'latest'}`,
      label: `Front Door · ${labelType}`,
      source: 'doorbell',
      timestamp: doorbellStatus.lastEvent.at || undefined,
    });
  }
  const liveMediaItems = libraryCatalog?.mode === 'live' && Array.isArray(libraryCatalog.items)
    ? libraryCatalog.items
    : [];
  for (const item of liveMediaItems.slice(0, 3)) {
    recentActivity.push({
      id: `media-${item.id}`,
      label: `Media · ${item.title}`,
      source: 'library',
    });
  }

  const firstMedia = liveMediaItems[0];
  const featuredMedia = firstMedia
    ? {
        id: firstMedia.id,
        title: firstMedia.title,
        subtitle: `Local ${String(firstMedia.extension ?? 'video').toUpperCase()} · Ready to play`,
        streamUrl: firstMedia.streamUrl,
      }
    : null;

  return {
    mode: hasLiveAdapter ? 'live' : 'mock',
    updatedAt: new Date().toISOString(),
    services,
    recentActivity,
    featuredMedia,
    integrations: {
      nas,
      devswarm,
      sunshine,
      doorbell: doorbellStatus,
    },
  };
}
