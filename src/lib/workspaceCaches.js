import { hasCompletedInitialHydrate } from "./persistentMirror";
import { DEFAULT_ROOM_ID, getActiveRoomId, roomStorageKey } from "./roomContext";

// ---- Poll Cache ----
export const POLL_CACHE = {};

// ---- Chat / Conversations Cache ----
export const CHAT_CACHE = {};

const pendingStorageWrites = new Map();
const lastWrittenStorageValues = new Map();
let storageFlushTimer = null;

function flushPendingStorageWrites() {
  storageFlushTimer = null;
  if (typeof localStorage === "undefined") {
    pendingStorageWrites.clear();
    return;
  }
  pendingStorageWrites.forEach((value, key) => {
    try {
      if (value === null) {
        lastWrittenStorageValues.delete(key);
        localStorage.removeItem(key);
      } else if (lastWrittenStorageValues.get(key) !== value) {
        localStorage.setItem(key, value);
        lastWrittenStorageValues.set(key, value);
      }
    } catch {}
  });
  pendingStorageWrites.clear();
}

export function cancelScheduledStorageWrite(key) {
  if (!key) return;
  pendingStorageWrites.delete(key);
}

export function scheduleStorageWrite(key, serializedValue) {
  if (!key) return;
  if (serializedValue !== null && lastWrittenStorageValues.get(key) === serializedValue && !pendingStorageWrites.has(key)) {
    return;
  }
  pendingStorageWrites.set(key, serializedValue);
  if (!storageFlushTimer) {
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      storageFlushTimer = window.requestIdleCallback(flushPendingStorageWrites, { timeout: 250 });
    } else {
      storageFlushTimer = setTimeout(flushPendingStorageWrites, 64);
    }
  }
}

export function scheduleJsonStorageWrite(key, data) {
  if (!key) return;
  try {
    scheduleStorageWrite(key, data === null ? null : JSON.stringify(data));
  } catch {}
}

let activeCacheRoomId = null;

const DEFAULT_POSTS = [
  {
    id: "pst_init_1",
    author_id: "user_admin1",
    topic: null,
    text: "Selamat datang di workspace internal CIRCLESPACE! 🎉 Silakan gunakan Beranda ini untuk update info, obrolan santai, atau diskusi lintas divisi.",
    attachments: [],
    likes: [],
    like_count: 0,
    liked: false,
    reactions: { "👍": ["user_admin1"] },
    reply_count: 0,
    replies_preview: [],
    created_at: new Date(Date.now() - 3600000 * 24).toISOString()
  }
];

let trendingCache = [];
let postsCache = [];
let postsCacheInitializedRoom = null;
let groupsCache = [];

export function resetWorkspaceModuleCaches() {
  activeCacheRoomId = getActiveRoomId();
  pendingStorageWrites.clear();
  Object.keys(POLL_CACHE).forEach((k) => delete POLL_CACHE[k]);
  Object.keys(CHAT_CACHE).forEach((k) => delete CHAT_CACHE[k]);
  trendingCache = [];
  postsCache = [];
  postsCacheInitializedRoom = null;
  groupsCache = [];
}

function ensureCacheRoom() {
  const rid = getActiveRoomId();
  if (activeCacheRoomId !== rid) {
    resetWorkspaceModuleCaches();
  }
  return rid;
}

export function seedPollCache(poll) {
  ensureCacheRoom();
  if (poll && poll.id) {
    POLL_CACHE[poll.id] = poll;
  }
}

export function clearChatCache() {
  Object.keys(CHAT_CACHE).forEach((k) => delete CHAT_CACHE[k]);
}

export function getInitialMsgs(cid) {
  ensureCacheRoom();
  if (CHAT_CACHE[`msgs_${cid}`]) return CHAT_CACHE[`msgs_${cid}`];
  try {
    const saved = localStorage.getItem(roomStorageKey(`circle_msgs_cache_${cid}`));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        CHAT_CACHE[`msgs_${cid}`] = parsed;
        return parsed;
      }
    }
    const savedConvs = localStorage.getItem(roomStorageKey("circle_convs_cache"));
    if (savedConvs) {
      const arr = JSON.parse(savedConvs);
      const found = Array.isArray(arr) ? arr.find((x) => x && x.id === cid) : null;
      if (found && Array.isArray(found.messages)) {
        CHAT_CACHE[`msgs_${cid}`] = found.messages;
        return found.messages;
      }
    }
  } catch {}
  return [];
}

export function hydrateConversationsCache(convs, userId) {
  ensureCacheRoom();
  if (!Array.isArray(convs)) return;
  try {
    if (convs.length > 0 || hasCompletedInitialHydrate()) {
      const serialized = JSON.stringify(convs);
      if (userId) {
        localStorage.setItem(roomStorageKey(`circle_convs_cache_${userId}`), serialized);
      }
      localStorage.setItem(roomStorageKey("circle_convs_cache"), serialized);
    }
  } catch {}
  convs.forEach((c) => {
    if (!c || !c.id) return;
    CHAT_CACHE[`conv_${c.id}`] = c;
    if (Array.isArray(c.messages)) {
      if (c.messages.length === 0 && !hasCompletedInitialHydrate()) {
        const existing = getInitialMsgs(c.id);
        if (existing.length > 0) return;
      }
      CHAT_CACHE[`msgs_${c.id}`] = c.messages;
      try {
        localStorage.setItem(roomStorageKey(`circle_msgs_cache_${c.id}`), JSON.stringify(c.messages));
      } catch {}
    }
  });
}

export function upsertConversationInCache(conv, userId) {
  ensureCacheRoom();
  if (!conv || !conv.id) return;
  const merged = { ...(CHAT_CACHE[`conv_${conv.id}`] || {}), ...conv };
  CHAT_CACHE[`conv_${conv.id}`] = merged;
  try {
    const key = roomStorageKey(userId ? `circle_convs_cache_${userId}` : "circle_convs_cache");
    const raw = localStorage.getItem(key) || localStorage.getItem(roomStorageKey("circle_convs_cache"));
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      const idx = list.findIndex((c) => c && c.id === conv.id);
      const next = idx !== -1
        ? list.map((c, i) => (i === idx ? { ...c, ...merged } : c))
        : [merged, ...list];
      const serialized = JSON.stringify(next);
      if (userId) localStorage.setItem(roomStorageKey(`circle_convs_cache_${userId}`), serialized);
      localStorage.setItem(roomStorageKey("circle_convs_cache"), serialized);
    }
  } catch {}
}

export function removeConversationFromCache(convId, userId) {
  ensureCacheRoom();
  if (!convId) return;
  delete CHAT_CACHE[`conv_${convId}`];
  delete CHAT_CACHE[`msgs_${convId}`];
  try {
    localStorage.removeItem(roomStorageKey(`circle_msgs_cache_${convId}`));
    const keys = [
      userId ? roomStorageKey(`circle_convs_cache_${userId}`) : null,
      roomStorageKey("circle_convs_cache"),
    ].filter(Boolean);
    keys.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const next = list.filter((c) => c && c.id !== convId);
        localStorage.setItem(key, JSON.stringify(next));
      }
    });
  } catch {}
}

export function clearConversationMessagesCache(convId, userId) {
  ensureCacheRoom();
  if (!convId) return;
  CHAT_CACHE[`msgs_${convId}`] = [];
  if (CHAT_CACHE[`conv_${convId}`]) {
    CHAT_CACHE[`conv_${convId}`] = {
      ...CHAT_CACHE[`conv_${convId}`],
      messages: [],
      last_message_preview: "",
      unread: 0,
    };
  }
  try {
    localStorage.setItem(roomStorageKey(`circle_msgs_cache_${convId}`), "[]");
    const keys = [
      userId ? roomStorageKey(`circle_convs_cache_${userId}`) : null,
      roomStorageKey("circle_convs_cache"),
    ].filter(Boolean);
    keys.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const next = list.map((c) =>
          c && c.id === convId
            ? { ...c, messages: [], last_message_preview: "", unread: 0 }
            : c
        );
        localStorage.setItem(key, JSON.stringify(next));
      }
    });
  } catch {}
}

export function appendMessageToCache(msg) {
  ensureCacheRoom();
  if (!msg || !msg.conversation_id) return;
  const cid = msg.conversation_id;
  const existing = getInitialMsgs(cid);
  const idx = existing.findIndex((m) => m.id === msg.id);
  const next = idx !== -1
    ? existing.map((m, i) => (i === idx ? msg : m))
    : [...existing, msg];
  CHAT_CACHE[`msgs_${cid}`] = next;
  try {
    localStorage.setItem(roomStorageKey(`circle_msgs_cache_${cid}`), JSON.stringify(next));
  } catch {}
}

export function updateMessageInCache(msg) {
  ensureCacheRoom();
  if (!msg || !msg.conversation_id) return;
  const cid = msg.conversation_id;
  const existing = getInitialMsgs(cid);
  const next = existing.map((m) => (m.id === msg.id ? msg : m));
  CHAT_CACHE[`msgs_${cid}`] = next;
  try {
    localStorage.setItem(roomStorageKey(`circle_msgs_cache_${cid}`), JSON.stringify(next));
  } catch {}
}

// ---- Posts / Beranda Feed Cache ----
export function getPostsCache() {
  const rid = ensureCacheRoom();
  if (postsCacheInitializedRoom !== rid) {
    postsCacheInitializedRoom = rid;
    postsCache = rid === DEFAULT_ROOM_ID ? DEFAULT_POSTS : [];
    try {
      const saved = localStorage.getItem(roomStorageKey("circle_cache_posts_feed", rid));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && (parsed.length > 0 || rid !== DEFAULT_ROOM_ID)) {
          postsCache = parsed;
        }
      }
    } catch {}
  }
  return postsCache;
}

export function setPostsCache(next) {
  const rid = ensureCacheRoom();
  postsCacheInitializedRoom = rid;
  if (Array.isArray(next)) postsCache = next;
  return postsCache;
}

export function getTrendingCache() {
  ensureCacheRoom();
  return trendingCache;
}

export function setTrendingCache(next) {
  ensureCacheRoom();
  if (Array.isArray(next)) trendingCache = next;
  return trendingCache;
}

export function hydratePostsCache(posts, trending) {
  const rid = ensureCacheRoom();
  postsCacheInitializedRoom = rid;
  if (Array.isArray(posts)) {
    postsCache = posts;
    posts.forEach((p) => {
      if (p?.poll) seedPollCache(p.poll);
    });
    try {
      localStorage.setItem(roomStorageKey("circle_cache_posts_feed", rid), JSON.stringify(posts));
    } catch {}
  }
  if (Array.isArray(trending)) {
    trendingCache = trending;
    try {
      localStorage.setItem(roomStorageKey("circle_cache_trending", rid), JSON.stringify(trending));
    } catch {}
  }
}

// ---- Groups Cache ----
function getGroupsCacheKey(userId) {
  return roomStorageKey(userId ? `circle_groups_cache_${userId}` : "circle_groups_cache");
}

export function getGroupsCache() {
  ensureCacheRoom();
  return groupsCache;
}

export function setGroupsCache(next) {
  ensureCacheRoom();
  if (Array.isArray(next)) groupsCache = next;
  return groupsCache;
}

export function readGroupsCacheForUser(userId) {
  ensureCacheRoom();
  try {
    const saved = localStorage.getItem(getGroupsCacheKey(userId));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter((g) => {
          if (!g || !g.id) return false;
          const mems = Array.isArray(g.member_ids) ? g.member_ids : [];
          const isMem = userId ? mems.includes(userId) : Boolean(g.is_member);
          return isMem || Boolean(g.has_invitation);
        });
      }
    }
  } catch {}
  return [];
}

export function hydrateGroupsCache(arr, userId) {
  ensureCacheRoom();
  if (!Array.isArray(arr)) return;
  const filtered = arr.filter((g) => g && g.id && (g.is_member || g.has_invitation));
  groupsCache = filtered;
  try {
    localStorage.setItem(getGroupsCacheKey(userId), JSON.stringify(filtered));
  } catch {}
}

export function upsertGroupInCache(group, userId) {
  ensureCacheRoom();
  if (!group || !group.id) return groupsCache;
  const mems = Array.isArray(group.member_ids) ? group.member_ids : null;
  const isMember = mems && userId ? mems.includes(userId) : Boolean(group.is_member);
  const hasInvite = Boolean(group.has_invitation);
  let next;
  if (!isMember && !hasInvite) {
    next = groupsCache.filter((g) => g.id !== group.id);
  } else {
    const idx = groupsCache.findIndex((g) => g.id === group.id);
    next = idx !== -1
      ? groupsCache.map((g, i) => (i === idx ? { ...g, ...group, is_member: isMember } : g))
      : [{ ...group, is_member: isMember }, ...groupsCache];
  }
  groupsCache = next;
  try {
    localStorage.setItem(getGroupsCacheKey(userId), JSON.stringify(next));
  } catch {}
  return next;
}

export function removeGroupFromCache(groupId, userId) {
  ensureCacheRoom();
  if (!groupId) return groupsCache;
  const next = groupsCache.filter((g) => g && g.id !== groupId);
  groupsCache = next;
  try {
    const keys = [getGroupsCacheKey(userId), roomStorageKey("circle_groups_cache")];
    keys.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        localStorage.setItem(key, JSON.stringify(parsed.filter((g) => g && g.id !== groupId)));
      }
    });
  } catch {}
  return next;
}

let lastConvsHydratedAt = 0;
export function getLastConvsHydratedAt(userId) {
  return lastConvsHydratedAt;
}

export function getCachedConversationList(userId) {
  ensureCacheRoom();
  try {
    const raw = localStorage.getItem(roomStorageKey(userId ? `circle_convs_cache_${userId}` : "circle_convs_cache"));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveConversationListCache(convs, userId) {
  ensureCacheRoom();
  lastConvsHydratedAt = Date.now();
  if (!Array.isArray(convs)) return;
  try {
    const serialized = JSON.stringify(convs);
    if (userId) {
      localStorage.setItem(roomStorageKey(`circle_convs_cache_${userId}`), serialized);
    }
    localStorage.setItem(roomStorageKey("circle_convs_cache"), serialized);
  } catch {}
}

