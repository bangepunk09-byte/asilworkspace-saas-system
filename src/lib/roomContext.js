/**
 * Client-side multi-tenant Room context utilities.
 * Keeps room selection, storage isolation, and URL/domain formatting consistent
 * without circular imports across api, persistentMirror, caches, and UI pages.
 */

export const DEFAULT_ROOM_ID = 'default';
export const DEFAULT_SUBDOMAIN_ROOT = 'circlespace.app';

const SESSION_ROOM_KEY = 'circle_active_room_id';
const LOCAL_ROOM_KEY = 'circle_last_room_id';
const HOST_CACHE_KEY = 'circle_room_host_cache';

const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'root',
  'system',
  'static',
  'assets',
  'public',
  'auth',
  'login',
  'mail',
  'smtp',
  'ws',
  'wss',
  'cdn',
  'status',
  'support',
  'help',
  'billing',
]);

let memoryRoomId = null;

export function sanitizeRoomSubdomain(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function normalizeCustomDomainClient(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');
}

export function cacheRoomHostMapping(meta) {
  if (!meta || !meta.room_id) return;
  try {
    const raw = localStorage.getItem(HOST_CACHE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    if (meta.custom_domain) {
      map[String(meta.custom_domain).toLowerCase()] = meta.room_id;
    }
    if (meta.subdomain) {
      map[`sub:${String(meta.subdomain).toLowerCase()}`] = meta.room_id;
    }
    localStorage.setItem(HOST_CACHE_KEY, JSON.stringify(map));
  } catch {}
}

function detectRoomFromPath() {
  if (typeof window === 'undefined') return null;
  const path = String(window.location.pathname || '');
  const match = path.match(/^\/w\/([a-z0-9_-]+)/i);
  if (match && match[1]) {
    return sanitizeRoomSubdomain(match[1]) || match[1].toLowerCase();
  }
  return null;
}

function detectRoomFromHostname() {
  if (typeof window === 'undefined') return null;
  const host = String(window.location.hostname || '').toLowerCase();
  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.endsWith('.run.app')) {
    return null;
  }
  try {
    const raw = localStorage.getItem(HOST_CACHE_KEY);
    if (raw) {
      const map = JSON.parse(raw);
      if (map[host]) return String(map[host]);
    }
  } catch {}

  const labels = host.split('.');
  const sub = labels[0];
  if (
    labels.length >= 3 &&
    sub &&
    !RESERVED_SUBDOMAINS.has(sub) &&
    !sub.startsWith('ais-dev-') &&
    !sub.startsWith('ais-pre-')
  ) {
    if (sub === 'asliri') return DEFAULT_ROOM_ID;
    return sub;
  }
  return null;
}

export function getActiveRoomId() {
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const qRoom = params.get('room');
      if (qRoom && qRoom.trim()) {
        const clean = qRoom.trim();
        memoryRoomId = clean;
        try {
          sessionStorage.setItem(SESSION_ROOM_KEY, clean);
          localStorage.setItem(LOCAL_ROOM_KEY, clean);
        } catch {}
        return clean;
      }
    } catch {}

    const pathRoom = detectRoomFromPath();
    if (pathRoom) {
      memoryRoomId = pathRoom;
      try {
        sessionStorage.setItem(SESSION_ROOM_KEY, pathRoom);
        localStorage.setItem(LOCAL_ROOM_KEY, pathRoom);
      } catch {}
      return pathRoom;
    }
  }

  const hostRoom = detectRoomFromHostname();
  if (hostRoom) {
    memoryRoomId = hostRoom;
    return hostRoom;
  }

  if (memoryRoomId) return memoryRoomId;

  if (typeof window !== 'undefined') {
    try {
      const sRoom = sessionStorage.getItem(SESSION_ROOM_KEY);
      if (sRoom && sRoom.trim()) {
        memoryRoomId = sRoom.trim();
        return memoryRoomId;
      }
      const lRoom = localStorage.getItem(LOCAL_ROOM_KEY);
      if (lRoom && lRoom.trim()) {
        memoryRoomId = lRoom.trim();
        return memoryRoomId;
      }
    } catch {}
  }

  return DEFAULT_ROOM_ID;
}

export function setActiveRoomId(roomId, options = {}) {
  const clean = String(roomId || DEFAULT_ROOM_ID).trim() || DEFAULT_ROOM_ID;
  memoryRoomId = clean;
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(SESSION_ROOM_KEY, clean);
      localStorage.setItem(LOCAL_ROOM_KEY, clean);
    } catch {}
    if (options.syncUrl !== false) {
      try {
        const url = new URL(window.location.href);
        if (clean === DEFAULT_ROOM_ID) {
          url.searchParams.delete('room');
        } else {
          url.searchParams.set('room', clean);
        }
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      } catch {}
    }
  }
  return clean;
}

export function roomStorageKey(baseKey, explicitRoomId) {
  const rid = String(explicitRoomId || getActiveRoomId() || DEFAULT_ROOM_ID).trim() || DEFAULT_ROOM_ID;
  if (rid === DEFAULT_ROOM_ID) return baseKey;
  return `${baseKey}__room_${rid}`;
}

export function appendRoomQuery(url, explicitRoomId) {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('data:') || url.startsWith('blob:') || /^https?:\/\//i.test(url)) {
    return url;
  }
  const rid = String(explicitRoomId || getActiveRoomId() || DEFAULT_ROOM_ID).trim() || DEFAULT_ROOM_ID;
  if (/[?&]room=/.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}room=${encodeURIComponent(rid)}`;
}

export function getRoomPortalUrl(meta, originOverride) {
  const origin =
    originOverride ||
    (typeof window !== 'undefined' ? window.location.origin : `https://${DEFAULT_SUBDOMAIN_ROOT}`);
  if (meta?.custom_domain) {
    return `https://${String(meta.custom_domain).replace(/^https?:\/\//i, '')}`;
  }
  const slug = sanitizeRoomSubdomain(
    meta?.subdomain || meta?.room_id || getActiveRoomId() || 'workspace'
  ) || 'workspace';
  return `${origin.replace(/\/$/, '')}/w/${slug}`;
}

export function getRoomDisplayHost(meta) {
  const sub = sanitizeRoomSubdomain(
    meta?.subdomain || (meta?.room_id === DEFAULT_ROOM_ID ? 'utama' : meta?.room_id) || 'workspace'
  ) || 'workspace';
  if (meta?.custom_domain) return String(meta.custom_domain);
  if (typeof window !== 'undefined' && window.location.host) {
    return `${window.location.host}/w/${sub}`;
  }
  return `${DEFAULT_SUBDOMAIN_ROOT}/w/${sub}`;
}
