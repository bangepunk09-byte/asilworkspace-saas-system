import axios from "axios";
import { getKnownAccountsFromVault, upsertAccountInVault, attemptAutoHydrateServer } from "./persistentMirror";
import { getActiveRoomId, roomStorageKey, appendRoomQuery } from "./roomContext";

export const BASE = "";
export const api = axios.create({ baseURL: `/api`, withCredentials: true });

let activeMemoryRoomId = null;
let activeTabUserId = null;
let activeAuthToken = null;
let authGeneration = 0;
let recoveryInFlight = null;
let cachedProfileHeader = { uid: null, token: null, roomId: null, value: "", expiresAt: 0 };

const CACHEABLE_GET_PREFIXES = [
  "/groups/browse",
  "/projects",
  "/boards",
  "/meetings",
  "/drive-shortcuts",
  "/posts",
  "/conversations",
  "/stats/team",
  "/stickers",
  "/workspace",
  "/users",
  "/labels",
  "/marketplace/state",
  "/org/units",
  "/admin/stats",
  "/admin/users",
  "/employee-archives",
  "/instagram-tracker",
  "/billing/plans",
  "/billing/status",
];
const GET_CACHE_TTL_MS = 10000;
const GET_CACHE_MAX_ENTRIES = 80;
const apiGetCache = new Map();
const apiInflightGets = new Map();

export function getAuthGeneration() {
  return authGeneration;
}

function buildGetCacheKey(url, params) {
  const rid = getActiveRoomId();
  const uid = getAuthUserId() || "anon";
  let paramKey = "";
  if (params && typeof params === "object") {
    const entries = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => a.localeCompare(b));
    if (entries.length > 0) {
      paramKey = `?${entries.map(([k, v]) => `${k}=${String(v)}`).join("&")}`;
    }
  }
  return `${rid}::${uid}::${url}${paramKey}`;
}

function isCacheableGetUrl(url) {
  if (typeof url !== "string") return false;
  const clean = url.split("?")[0];
  if (clean.includes("/messages")) return false;
  return CACHEABLE_GET_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

export function invalidateApiGetCache(prefix = "") {
  if (!prefix) {
    apiGetCache.clear();
    return;
  }
  for (const key of apiGetCache.keys()) {
    if (key.includes(prefix)) {
      apiGetCache.delete(key);
    }
  }
}

function syncApiRoomBoundary() {
  const rid = getActiveRoomId();
  if (activeMemoryRoomId !== rid) {
    activeMemoryRoomId = rid;
    activeTabUserId = null;
    activeAuthToken = null;
    authGeneration += 1;
    recoveryInFlight = null;
    cachedProfileHeader = { uid: null, token: null, roomId: null, value: "", expiresAt: 0 };
    apiGetCache.clear();
    apiInflightGets.clear();
  }
  return rid;
}

export function resetApiAuthCache() {
  activeMemoryRoomId = getActiveRoomId();
  activeTabUserId = null;
  activeAuthToken = null;
  authGeneration += 1;
  recoveryInFlight = null;
  cachedProfileHeader = { uid: null, token: null, roomId: null, value: "", expiresAt: 0 };
  apiGetCache.clear();
  apiInflightGets.clear();
}

export function invalidateProfileHeaderCache() {
  cachedProfileHeader = { uid: null, token: null, roomId: null, value: "", expiresAt: 0 };
}

export function setAuthToken(token) {
  syncApiRoomBoundary();
  const next = token || null;
  if (activeAuthToken !== next) {
    authGeneration += 1;
    apiGetCache.clear();
    apiInflightGets.clear();
  }
  activeAuthToken = next;
  invalidateProfileHeaderCache();
  try {
    const key = roomStorageKey("circle_active_token");
    if (next) {
      sessionStorage.setItem(key, next);
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {}
}

export function getAuthToken() {
  syncApiRoomBoundary();
  if (activeAuthToken) return activeAuthToken;
  try {
    const tabTok = sessionStorage.getItem(roomStorageKey("circle_active_token"));
    if (tabTok) {
      activeAuthToken = tabTok;
      return tabTok;
    }
    const tabSess = sessionStorage.getItem(roomStorageKey("circle_tab_session_cache"));
    if (tabSess) {
      const parsed = JSON.parse(tabSess);
      if (parsed?.token) {
        activeAuthToken = parsed.token;
        return activeAuthToken;
      }
    }
    const cached = localStorage.getItem(roomStorageKey("circle_session_cache"));
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed?.token) {
        activeAuthToken = parsed.token;
        return activeAuthToken;
      }
    }
  } catch {}
  return null;
}

export function setAuthUserId(uid) {
  syncApiRoomBoundary();
  activeTabUserId = uid || null;
  invalidateProfileHeaderCache();
  try {
    const key = roomStorageKey("circle_active_user_id");
    if (uid) {
      sessionStorage.setItem(key, uid);
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {}
}

export function getAuthUserId() {
  syncApiRoomBoundary();
  if (activeTabUserId) return activeTabUserId;
  try {
    const tabUid = sessionStorage.getItem(roomStorageKey("circle_active_user_id"));
    if (tabUid) {
      activeTabUserId = tabUid;
      return tabUid;
    }
    const tabSess = sessionStorage.getItem(roomStorageKey("circle_tab_session_cache"));
    if (tabSess) {
      const parsed = JSON.parse(tabSess);
      if (parsed?.user?.user_id) {
        activeTabUserId = parsed.user.user_id;
        return activeTabUserId;
      }
    }
    const cached = localStorage.getItem(roomStorageKey("circle_session_cache"));
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed?.user?.user_id) {
        activeTabUserId = parsed.user.user_id;
        return activeTabUserId;
      }
    }
  } catch {}
  return null;
}

export function getCachedSessionUser() {
  syncApiRoomBoundary();
  try {
    const tabSess = sessionStorage.getItem(roomStorageKey("circle_tab_session_cache"));
    const raw = tabSess || localStorage.getItem(roomStorageKey("circle_session_cache"));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.user?.user_id) return parsed.user;
    }
  } catch {}
  return null;
}

function encodeBase64Json(obj) {
  try {
    const json = JSON.stringify(obj);
    return btoa(unescape(encodeURIComponent(json)));
  } catch {
    return "";
  }
}

api.interceptors.request.use((config) => {
  const rid = syncApiRoomBoundary();
  const token = getAuthToken();
  const uid = getAuthUserId();
  config._authGen = authGeneration;
  config.headers = config.headers || {};
  config.headers["x-room-id"] = rid;
  if (token) {
    config.headers["Authorization"] = `Bearer ${token}`;
  }
  if (uid) {
    config.headers["x-user-id"] = uid;
  }

  const nowTs = Date.now();
  if (
    cachedProfileHeader.value &&
    cachedProfileHeader.uid === uid &&
    cachedProfileHeader.token === token &&
    cachedProfileHeader.roomId === rid &&
    nowTs < cachedProfileHeader.expiresAt
  ) {
    config.headers["x-user-profile"] = cachedProfileHeader.value;
  } else {
    const sessUser = getCachedSessionUser();
    if (sessUser?.user_id && sessUser?.email) {
      const vaultMatch = getKnownAccountsFromVault().find(
        (u) => u.user_id === sessUser.user_id || u.email?.toLowerCase() === sessUser.email?.toLowerCase()
      );
      const compactProfile = {
        room_id: rid,
        user_id: sessUser.user_id,
        email: sessUser.email,
        name: sessUser.name,
        role: sessUser.role || vaultMatch?.role || "employee",
        department: sessUser.department || vaultMatch?.department || "Marketing",
        job_title: sessUser.job_title || vaultMatch?.job_title || "Staff Member",
        org_unit_id: sessUser.org_unit_id || vaultMatch?.org_unit_id || null,
        status: "active",
        avatar:
          sessUser.avatar && !String(sessUser.avatar).startsWith("data:")
            ? sessUser.avatar
            : undefined,
        password_hash: vaultMatch?.password_hash || sessUser.password_hash || undefined,
        token_version: Number(sessUser.token_version || vaultMatch?.token_version || 1),
      };
      const encoded = encodeBase64Json(compactProfile);
      if (encoded && encoded.length < 4096) {
        cachedProfileHeader = { uid, token, roomId: rid, value: encoded, expiresAt: nowTs + 5000 };
        config.headers["x-user-profile"] = encoded;
      }
    }
  }

  const reqUrl = String(config.url || "");
  if (
    config.method === "post" &&
    config.data &&
    typeof config.data === "object" &&
    !(config.data instanceof FormData) &&
    (reqUrl.includes("/auth/login") ||
      reqUrl.includes("/auth/google") ||
      reqUrl.includes("/auth/forgot-password") ||
      reqUrl.includes("/auth/reset-with-recovery-key"))
  ) {
    const known = getKnownAccountsFromVault();
    if (known.length > 0 && !config.data.known_accounts) {
      config.data = { ...config.data, known_accounts: known };
    }
  }

  // Invalidate cached GETs when mutations run
  const method = String(config.method || "get").toLowerCase();
  if (method !== "get" && method !== "head" && method !== "options") {
    apiGetCache.clear();
  }

  return config;
});

async function recoverActiveSession() {
  if (recoveryInFlight) return recoveryInFlight;
  recoveryInFlight = (async () => {
    try {
      const sessUser = getCachedSessionUser();
      const token = getAuthToken();
      const known = getKnownAccountsFromVault();
      if (!sessUser?.user_id || !sessUser?.email) return false;

      await attemptAutoHydrateServer(api).catch(() => false);

      const { data } = await api.post("/auth/session-recover", {
        token,
        user: sessUser,
        known_accounts: known,
      });

      if (data?.token && data?.user?.user_id) {
        setAuthToken(data.token);
        setAuthUserId(data.user.user_id);
        upsertAccountInVault(data.account_vault_entry || data.user);
        try {
          const tabKey = roomStorageKey("circle_tab_session_cache");
          const locKey = roomStorageKey("circle_session_cache");
          const tabRaw = sessionStorage.getItem(tabKey);
          const locRaw = localStorage.getItem(locKey);
          const prev = JSON.parse(tabRaw || locRaw || "{}");
          const next = {
            ...prev,
            token: data.token,
            user: data.user,
            workspace: data.workspace || prev.workspace,
          };
          const serialized = JSON.stringify(next);
          sessionStorage.setItem(tabKey, serialized);
          localStorage.setItem(locKey, serialized);
        } catch {}
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      recoveryInFlight = null;
    }
  })();
  return recoveryInFlight;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const status = err?.response?.status;
    const originalConfig = err?.config;
    const reqUrl = String(originalConfig?.url || "");
    const isPublicOrLogin =
      reqUrl.includes("/auth/login") ||
      reqUrl.includes("/auth/register") ||
      reqUrl.includes("/auth/forgot-password") ||
      reqUrl.includes("/auth/reset-with-recovery-key") ||
      reqUrl.includes("/auth/google") ||
      reqUrl.includes("/auth/session-recover") ||
      reqUrl.includes("/workspace/persistence-status") ||
      reqUrl.includes("/workspace/auto-hydrate") ||
      reqUrl.includes("/public/");

    if (status === 401 && !isPublicOrLogin) {
      const reqAuthGen = originalConfig?._authGen;
      if (typeof reqAuthGen === "number" && reqAuthGen !== authGeneration) {
        const freshToken = getAuthToken();
        const freshUid = getAuthUserId();
        if (freshToken && freshUid && originalConfig && !originalConfig._retriedAfterAuthChange) {
          originalConfig._retriedAfterAuthChange = true;
          originalConfig._authGen = authGeneration;
          originalConfig.headers = originalConfig.headers || {};
          originalConfig.headers["Authorization"] = `Bearer ${freshToken}`;
          originalConfig.headers["x-user-id"] = freshUid;
          delete originalConfig.headers["x-user-profile"];
          return api.request(originalConfig);
        }
        return Promise.reject(err);
      }

      if (getAuthToken() || getAuthUserId()) {
        if (originalConfig && !originalConfig._retriedAfterRecover) {
          originalConfig._retriedAfterRecover = true;
          const recovered = await recoverActiveSession();
          if (typeof reqAuthGen === "number" && reqAuthGen !== authGeneration) {
            const freshToken = getAuthToken();
            const freshUid = getAuthUserId();
            if (freshToken && freshUid && !originalConfig._retriedAfterAuthChange) {
              originalConfig._retriedAfterAuthChange = true;
              originalConfig._authGen = authGeneration;
              originalConfig.headers = originalConfig.headers || {};
              originalConfig.headers["Authorization"] = `Bearer ${freshToken}`;
              originalConfig.headers["x-user-id"] = freshUid;
              delete originalConfig.headers["x-user-profile"];
              return api.request(originalConfig);
            }
            return Promise.reject(err);
          }
          if (recovered) {
            const freshToken = getAuthToken();
            const freshUid = getAuthUserId();
            originalConfig._authGen = authGeneration;
            originalConfig.headers = originalConfig.headers || {};
            if (freshToken) {
              originalConfig.headers["Authorization"] = `Bearer ${freshToken}`;
            }
            if (freshUid) {
              originalConfig.headers["x-user-id"] = freshUid;
            }
            delete originalConfig.headers["x-user-profile"];
            return api.request(originalConfig);
          }
        }

        if (typeof reqAuthGen !== "number" || reqAuthGen === authGeneration) {
          try {
            window.dispatchEvent(new CustomEvent("circle:session-expired", { detail: { authGen: reqAuthGen ?? authGeneration } }));
          } catch {}
        }
      }
    }
    return Promise.reject(err);
  }
);

const rawApiGet = api.get.bind(api);
api.get = function cachedApiGet(url, config) {
  const skipCache = Boolean(
    config?.noCache ||
    config?.responseType === "blob" ||
    config?.responseType === "arraybuffer" ||
    config?.signal ||
    !isCacheableGetUrl(url)
  );
  if (skipCache) {
    return rawApiGet(url, config);
  }
  const cacheKey = buildGetCacheKey(url, config?.params);
  const now = Date.now();
  const cached = apiGetCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return Promise.resolve(cached.response);
  }
  const inflight = apiInflightGets.get(cacheKey);
  if (inflight) {
    return inflight;
  }
  const reqPromise = rawApiGet(url, config)
    .then((res) => {
      if (res && res.status >= 200 && res.status < 300) {
        if (apiGetCache.size >= GET_CACHE_MAX_ENTRIES) {
          const oldestKey = apiGetCache.keys().next().value;
          if (oldestKey) apiGetCache.delete(oldestKey);
        }
        apiGetCache.set(cacheKey, {
          response: res,
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
        });
      }
      return res;
    })
    .finally(() => {
      apiInflightGets.delete(cacheKey);
    });
  apiInflightGets.set(cacheKey, reqPromise);
  return reqPromise;
};

export const fileUrl = (id) => (id ? appendRoomQuery(`/api/files/${id}`) : "");
export const publicLoginImageUrl = (id) => (id ? appendRoomQuery(`/api/public/login-image/${id}`) : "");
export const wsUrl = () => {
  const token = getAuthToken();
  const uid = getAuthUserId();
  const rid = getActiveRoomId();
  const base = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/ws`;
  const params = new URLSearchParams();
  if (token) params.set("token", token);
  if (uid) params.set("user_id", uid);
  if (rid) params.set("room", rid);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
};

export function errMsg(e, fallback = "Something went wrong") {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x.msg).join(", ");
  return e?.message || fallback;
}

async function compressImageForUpload(file, { maxDim = 1600, quality = 0.82 } = {}) {
  try {
    if (typeof window === "undefined" || typeof document === "undefined") return file;
    if (!(file instanceof Blob)) return file;
    const type = String(file.type || "").toLowerCase();
    if (!type.startsWith("image/") || type.includes("svg") || type.includes("gif") || file.size < 60 * 1024) {
      return file;
    }
    const bitmap = typeof createImageBitmap === "function"
      ? await createImageBitmap(file)
      : await new Promise((resolve, reject) => {
          const img = new Image();
          const objUrl = URL.createObjectURL(file);
          img.onload = () => {
            URL.revokeObjectURL(objUrl);
            resolve(img);
          };
          img.onerror = (err) => {
            URL.revokeObjectURL(objUrl);
            reject(err);
          };
          img.src = objUrl;
        });
    const srcW = bitmap.width || 0;
    const srcH = bitmap.height || 0;
    if (!srcW || !srcH) {
      if (typeof bitmap.close === "function") bitmap.close();
      return file;
    }
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      if (typeof bitmap.close === "function") bitmap.close();
      return file;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    if (typeof bitmap.close === "function") bitmap.close();
    const preferredMime = "image/webp";
    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), preferredMime, quality)
    );
    const finalBlob =
      blob && blob.type === preferredMime
        ? blob
        : await new Promise((resolve) =>
            canvas.toBlob((b) => resolve(b), type === "image/png" ? "image/png" : "image/jpeg", quality)
          );
    if (!finalBlob || finalBlob.size >= file.size * 0.95) {
      return file;
    }
    const ext = finalBlob.type === "image/webp" ? ".webp" : finalBlob.type === "image/jpeg" ? ".jpg" : ".png";
    const baseName = String(file.name || "image").replace(/\.[^.]+$/, "");
    return new File([finalBlob], `${baseName}${ext}`, {
      type: finalBlob.type,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

export async function uploadFile(file, opts = {}) {
  const prepared = opts?.skipCompress ? file : await compressImageForUpload(file, opts);
  const fd = new FormData();
  fd.append("file", prepared);
  const { data } = await api.post("/upload", fd);
  return data;
}

export async function downloadFrom(path, params, filename) {
  const res = await api.get(path, { params, responseType: "blob" });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return res;
}
