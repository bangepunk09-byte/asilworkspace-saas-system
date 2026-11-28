import crypto from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import fs from 'fs';
import path from 'path';
import { hashPassword } from './security.js';
import { ensureMarketplaceData } from './marketplace.js';
import {
  isPostgresAvailable,
  loadRoomsRegistryFromPostgres,
  loadWorkspaceFromPostgres,
  saveRoomsRegistryToPostgres,
  saveUploadedFileToPostgres,
  saveWorkspaceToPostgres,
} from '../db/persistence.ts';

export interface RoomMeta {
  room_id: string;
  subdomain: string;
  custom_domain: string | null;
  brand_name: string;
  name: string;
  tagline: string;
  description: string;
  org_levels: string[];
  divisions: string[];
  logo_file_id: string | null;
  favicon_file_id: string | null;
  login_image_file_id: string | null;
  allowed_domains: string[];
  auto_join_domain: boolean;
  require_approval: boolean;
  invite_code?: string;
  invite_code_enabled?: boolean;
  created_at: string;
  created_by_email?: string;
  status?: 'active' | 'suspended';
  suspended_at?: string | null;
  suspended_reason?: string | null;
  plan?: string;
  max_users?: number;
  storage_quota_mb?: number;
  subscription_status?: 'active' | 'trial' | 'past_due';
  subscription_expires_at?: string | null;
  billing_cycle?: 'monthly' | 'yearly';
  notes?: string;
}

export interface RoomRuntime {
  roomId: string;
  meta: RoomMeta;
  db: Record<string, any>;
  dbFile: string;
  dbMirrorFile: string;
  dbTmpFile: string;
  dbMirrorTmpFile: string;
  uploadsDir: string;
  backupsDir: string;
  serverBootedFreshSeed: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null;
  isWritingDb: boolean;
  pendingWrite: boolean;
  isBootstrapping: boolean;
  saveInvokeSeq: number;
  pgHydrated: boolean;
  pgHydrateInFlight: Promise<void> | null;
  pgSaveChain: Promise<void>;
  pgSaveTimer: ReturnType<typeof setTimeout> | null;
  pgSavePendingOptions: { allowEmptyOverwrite?: boolean };
  cachedUploadsSig: string;
  cachedUploadsBase64: Record<string, string>;
}

export interface RoomRequestContext {
  room: RoomRuntime;
  currentSessionUser: any;
}

export const roomAls = new AsyncLocalStorage<RoomRequestContext>();

export const DEFAULT_ROOM_ID = 'default';
export const DEFAULT_SUBDOMAIN_ROOT = 'circlespace.app';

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

const DEFAULT_ITEM_TYPES = [
  { name: 'Feed Post', color: '#FFE4E6', text_color: '#BE123C', border_color: '#FECDD3' },
  { name: 'Reels', color: '#FFEDD5', text_color: '#C2410C', border_color: '#FED7AA' },
  { name: 'Story', color: '#FEF08A', text_color: '#854D0E', border_color: '#FDE047' },
  { name: 'Ads', color: '#DC2626', text_color: '#FFFFFF', border_color: '#B91C1C' },
  { name: 'Youtube', color: '#FEE2E2', text_color: '#991B1B', border_color: '#FCA5A5' },
  { name: 'Deck', color: '#2563EB', text_color: '#FFFFFF', border_color: '#1D4ED8' },
  { name: 'Proposal', color: '#DDD6FE', text_color: '#4C1D95', border_color: '#C4B5FD' },
  { name: 'Poster', color: '#F3E8FF', text_color: '#7E22CE', border_color: '#E9D5FF' },
  { name: 'Campaign', color: '#DCFCE7', text_color: '#15803D', border_color: '#BBF7D0' },
  { name: 'Research', color: '#BAE6FD', text_color: '#0369A1', border_color: '#7DD3FC' },
  { name: 'Documentation', color: '#F1F5F9', text_color: '#334155', border_color: '#CBD5E1' },
  { name: 'Photo Editing', color: '#CCFBF1', text_color: '#0F766E', border_color: '#99F6E4' },
  { name: 'Printing', color: '#1E293B', text_color: '#FFFFFF', border_color: '#0F172A' },
];

const DIVISION_COLORS = ['#10B981', '#F59E0B', '#06B6D4', '#14B8A6', '#6366F1', '#F97316', '#EC4899', '#8B5CF6'];

export function sanitizeSubdomain(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function normalizeCustomDomain(raw: unknown): string | null {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');
  return cleaned || null;
}

export function validateSubdomainFormat(raw: unknown): { ok: boolean; value: string; detail?: string } {
  const sub = sanitizeSubdomain(raw);
  if (!sub || sub.length < 2) {
    return { ok: false, value: sub, detail: 'Subdomain minimal 2 karakter huruf kecil, angka, atau tanda hubung (-).' };
  }
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(sub)) {
    return { ok: false, value: sub, detail: 'Subdomain hanya boleh huruf kecil, angka, dan tanda hubung di tengah.' };
  }
  if (RESERVED_SUBDOMAINS.has(sub)) {
    return { ok: false, value: sub, detail: `Subdomain "${sub}" dicadangkan oleh sistem.` };
  }
  return { ok: true, value: sub };
}

export function validateCustomDomainFormat(raw: unknown): { ok: boolean; value: string | null; detail?: string } {
  const dom = normalizeCustomDomain(raw);
  if (!dom) return { ok: true, value: null };
  if (dom.length > 120 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(dom)) {
    return { ok: false, value: dom, detail: 'Format domain khusus tidak valid (contoh: workspace.perusahaan.co.id).' };
  }
  if (
    dom === 'localhost' ||
    dom.endsWith('.local') ||
    dom.endsWith('.internal') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(dom)
  ) {
    return { ok: false, value: dom, detail: 'Gunakan nama domain publik yang valid (bukan IP atau .local).' };
  }
  return { ok: true, value: dom };
}

function makeRoomSlugFromDivision(divName: string): string {
  return String(divName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'general';
}

export function generateRoomInviteCode(prefixSeed?: string): string {
  const rawPrefix = String(prefixSeed || 'CRCL')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  const prefix = rawPrefix.length >= 2 ? rawPrefix : 'CRCL';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

export function createCleanRoomDb(
  meta: RoomMeta,
  adminInput: { name: string; email: string; password?: string; auth_provider?: 'google' | 'password'; firebase_uid?: string; picture?: string }
): Record<string, any> {
  const divisions = Array.isArray(meta.divisions) && meta.divisions.length > 0
    ? meta.divisions
    : ['Management', 'Marketing', 'Sales', 'IT', 'Finance', 'Legal', 'HRGA'];
  const orgLevels = Array.isArray(meta.org_levels) && meta.org_levels.length > 0
    ? meta.org_levels
    : ['Executive', 'Division', 'Department', 'Team'];

  const adminUserId = `user_admin_${meta.room_id}`;
  const cleanEmail = String(adminInput.email || '').toLowerCase().trim();
  const cleanName = String(adminInput.name || cleanEmail.split('@')[0] || 'Workspace Admin').trim();
  const avatarUrl = adminInput.picture || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanName)}`;
  const now = new Date().toISOString();
  const hasPassword = Boolean(adminInput.password && String(adminInput.password).trim().length >= 6);

  const adminUser: Record<string, any> = {
    user_id: adminUserId,
    email: cleanEmail,
    ...(hasPassword
      ? { password_hash: hashPassword(String(adminInput.password)), password_updated_at: now }
      : {}),
    auth_provider: adminInput.auth_provider || (hasPassword ? 'password' : 'google'),
    ...(adminInput.firebase_uid ? { firebase_uid: adminInput.firebase_uid } : {}),
    token_version: 1,
    name: cleanName,
    role: 'super_admin',
    job_title: 'Workspace Administrator',
    department: divisions[0] || 'Management',
    org_unit_id: `unit_${makeRoomSlugFromDivision(divisions[0] || 'Management')}`,
    online: true,
    is_demo: false,
    status: 'active',
    onboarded: true,
    needs_onboarding: false,
    avatar: avatarUrl,
    picture: avatarUrl,
    created_at: now,
  };

  const botUser = {
    user_id: 'user_circle_assistant',
    email: `circle-bot@${meta.subdomain}.local`,
    name: 'Circle',
    role: 'assistant',
    job_title: 'Workspace AI Assistant',
    department: 'System',
    online: true,
    is_demo: false,
    is_bot: true,
    status: 'active',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=CircleWorkspace&backgroundColor=FF5364',
    picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=CircleWorkspace&backgroundColor=FF5364',
  };

  const rootDiv = divisions[0] || 'Management';
  const rootUnitId = `unit_${makeRoomSlugFromDivision(rootDiv)}`;
  const orgUnits = divisions.map((divName, idx) => {
    const slug = makeRoomSlugFromDivision(divName);
    const unitId = `unit_${slug}`;
    return {
      id: unitId,
      name: divName,
      division: divName,
      description: idx === 0 ? 'Board of Directors & Executive Leadership' : `Divisi ${divName} — ${meta.name}`,
      level: idx === 0 ? (orgLevels[0] || 'Executive') : (orgLevels[1] || 'Division'),
      color: idx === 0 ? '#FF5364' : DIVISION_COLORS[(idx - 1) % DIVISION_COLORS.length],
      head_id: idx === 0 ? adminUserId : null,
      parent_id: idx === 0 ? null : rootUnitId,
      order: idx,
    };
  });

  const nonRootDivs = divisions.filter((d) => d.toLowerCase() !== rootDiv.toLowerCase());
  const boardDivs = nonRootDivs.length > 0 ? nonRootDivs : divisions;
  const boards = boardDivs.map((divName, idx) => ({
    id: `brd_div_${makeRoomSlugFromDivision(divName)}`,
    name: divName,
    department: divName,
    color: DIVISION_COLORS[idx % DIVISION_COLORS.length],
    invited_member_ids: [],
    member_ids: [],
  }));

  const groups = boardDivs.map((divName) => ({
    id: `group_official_${makeRoomSlugFromDivision(divName)}`,
    name: divName,
    description: `Official channel for ${divName} department discussions`,
    group_type: 'department',
    is_verified: true,
    created_at: now,
    member_ids: [adminUserId],
    members: [adminUserId],
    member_count: 1,
    type: 'group',
  }));

  const brandTag = (meta.brand_name || meta.name || 'WORKSPACE').trim().slice(0, 18).toUpperCase();
  const labels = [
    { id: 'lbl_brand', name: brandTag, color: '#2F7DE1', description: `Brand ${meta.name}` },
    { id: 'lbl_internal', name: 'INTERNAL', color: '#1E293B', description: 'Internal Workspace' },
  ];

  const roomDb: Record<string, any> = {
    room_id: meta.room_id,
    files: {},
    meetings: [],
    workspace: {
      id: `ws_${meta.room_id}`,
      room_id: meta.room_id,
      subdomain: meta.subdomain,
      custom_domain: meta.custom_domain || null,
      brand_name: meta.brand_name || meta.name,
      name: meta.name,
      tagline: meta.tagline || 'Enterprise Collaboration & Management',
      description: meta.description || '',
      org_levels: orgLevels,
      logo_file_id: meta.logo_file_id || 'default_workspace_logo',
      favicon_file_id: meta.favicon_file_id || null,
      login_image_file_id: meta.login_image_file_id || 'default_login_bg',
      theme: { primary: '#2F7DE1', mode: 'light' },
      task_statuses: ['todo', 'in_progress', 'in_review', 'done'],
      task_fields: [],
      divisions,
      item_types: [...DEFAULT_ITEM_TYPES],
      item_types_version: 2,
      allowed_domains: Array.isArray(meta.allowed_domains) ? meta.allowed_domains : [],
      auto_join_domain: meta.auto_join_domain !== false,
      require_approval: meta.require_approval !== false,
      custom_copywriting: {},
    },
    users: [adminUser, botUser],
    labels,
    notifications: [],
    tasks: [],
    projects: [],
    boards,
    conversations: groups.map((g) => ({ ...g })),
    groups,
    messages: [],
    posts: [
      {
        id: `pst_welcome_${meta.room_id}`,
        author_id: adminUserId,
        topic: null,
        text: `Selamat datang di workspace ${meta.name}! Gunakan Beranda ini untuk berbagi pengumuman dan kolaborasi lintas tim.`,
        attachments: [],
        likes: [adminUserId],
        like_count: 1,
        liked: true,
        reactions: { '🎉': [adminUserId] },
        reply_count: 0,
        replies_preview: [],
        created_at: now,
      },
    ],
    org_units: orgUnits,
    activity: [],
    reminders: [],
    polls: [],
    task_automations: [],
    audit_logs: [],
    invitations: [],
    drive_shortcuts: [],
    prefs: {},
    access_requests: [],
    password_reset_secrets: {},
    deleted_user_ids: [],
    deleted_user_emails: [],
    marketplace_listings: [],
    marketplace_orders: [],
    marketplace_reviews: [],
    marketplace_vouchers: [],
    marketplace_carts: {},
    marketplace_wishlists: {},
    circle_notes: [],
    prod_clean_v2: true,
    revision: 1,
    last_mutated_at: now,
    session_user_id: adminUserId,
  };

  ensureMarketplaceData(roomDb);
  return roomDb;
}

export class RoomManager {
  public readonly baseDir: string;
  public readonly roomsRootDir: string;
  public readonly stagingDir: string;
  private readonly registryFile: string;
  private registry: Map<string, RoomMeta> = new Map();
  private runtimes: Map<string, RoomRuntime> = new Map();

  constructor(baseDir: string) {
    this.baseDir = baseDir;
    this.roomsRootDir = path.join(baseDir, '.circle_rooms');
    this.stagingDir = path.join(baseDir, '.circle_room_staging');
    this.registryFile = path.join(baseDir, '.circle_rooms_registry.json');
    if (!fs.existsSync(this.roomsRootDir)) fs.mkdirSync(this.roomsRootDir, { recursive: true });
    if (!fs.existsSync(this.stagingDir)) fs.mkdirSync(this.stagingDir, { recursive: true });
    this.loadRegistrySync();
  }

  private getDefaultMeta(): RoomMeta {
    return {
      room_id: DEFAULT_ROOM_ID,
      subdomain: 'asliri',
      custom_domain: null,
      brand_name: 'CIRCLESPACE',
      name: 'CIRCLESPACE',
      tagline: 'Enterprise Collaboration & Management',
      description: 'Enterprise collaboration portal on CIRCLESPACE.',
      org_levels: ['Executive', 'Division', 'Department', 'Team'],
      divisions: ['Management', 'Marketing', 'Sales', 'IT', 'Finance', 'Legal', 'HRGA'],
      logo_file_id: 'default_workspace_logo',
      favicon_file_id: null,
      login_image_file_id: 'default_login_bg',
      allowed_domains: ['asliri.id'],
      auto_join_domain: true,
      require_approval: true,
      invite_code: 'ASLI-CIRCLE',
      invite_code_enabled: true,
      created_at: '2026-01-01T00:00:00.000Z',
      status: 'active',
      plan: 'free',
      max_users: 5,
      storage_quota_mb: 512,
      subscription_status: 'active',
    };
  }

  private loadRegistrySync() {
    this.registry.set(DEFAULT_ROOM_ID, this.getDefaultMeta());
    try {
      if (fs.existsSync(this.registryFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.registryFile, 'utf-8'));
        const list = Array.isArray(parsed?.rooms) ? parsed.rooms : (Array.isArray(parsed) ? parsed : []);
        for (const item of list) {
          if (item && item.room_id) {
            const normalized = { ...item };
            if (normalized.room_id === DEFAULT_ROOM_ID) {
              if (normalized.brand_name === 'CIRCLE Workspace') normalized.brand_name = 'CIRCLESPACE';
              if (normalized.name === 'CIRCLE Workspace') normalized.name = 'CIRCLESPACE';
            }
            if (!normalized.plan) normalized.plan = 'free';
            if (!normalized.max_users) normalized.max_users = 5;
            if (!normalized.storage_quota_mb) normalized.storage_quota_mb = 512;
            this.registry.set(String(item.room_id), normalized);
          }
        }
      }
    } catch (err) {
      console.warn('Warning reading rooms registry:', err);
    }
  }

  public async syncRegistryFromPostgres() {
    if (!isPostgresAvailable()) return;
    try {
      const pgRooms = await loadRoomsRegistryFromPostgres();
      if (Array.isArray(pgRooms) && pgRooms.length > 0) {
        let changed = false;
        for (const item of pgRooms) {
          if (item && item.room_id && !this.registry.has(String(item.room_id))) {
            this.registry.set(String(item.room_id), item);
            changed = true;
          }
        }
        if (changed) this.saveRegistrySync(false);
      } else if (this.registry.size > 1) {
        await saveRoomsRegistryToPostgres(Array.from(this.registry.values()));
      }
    } catch {}
  }

  private saveRegistrySync(syncPg = true) {
    const roomsList = Array.from(this.registry.values());
    try {
      const tmp = `${this.registryFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ rooms: roomsList }, null, 2), 'utf-8');
      fs.renameSync(tmp, this.registryFile);
    } catch (err) {
      console.warn('Warning saving rooms registry:', err);
    }
    if (syncPg && isPostgresAvailable()) {
      void saveRoomsRegistryToPostgres(roomsList);
    }
  }

  public listPublicRooms(): Array<Partial<RoomMeta>> {
    return Array.from(this.registry.values()).map((r) => ({
      room_id: r.room_id,
      subdomain: r.subdomain,
      custom_domain: r.custom_domain || null,
      brand_name: r.brand_name || r.name,
      name: r.name,
      tagline: r.tagline || '',
      logo_file_id: r.logo_file_id || 'default_workspace_logo',
      favicon_file_id: r.favicon_file_id || null,
      allowed_domains: Array.isArray(r.allowed_domains) ? r.allowed_domains : [],
      created_at: r.created_at,
      status: r.status || 'active',
    }));
  }

  public getMeta(roomId: string): RoomMeta | undefined {
    return this.registry.get(roomId);
  }

  public findBySlugOrSubdomain(candidate: unknown): RoomMeta | undefined {
    const clean = String(candidate || '').toLowerCase().trim();
    if (!clean) return undefined;
    const direct = this.registry.get(clean);
    if (direct) return direct;
    for (const meta of this.registry.values()) {
      if (meta.subdomain.toLowerCase() === clean) return meta;
    }
    return undefined;
  }

  public findByHost(rawHost: string | undefined): RoomMeta | undefined {
    if (!rawHost) return undefined;
    const host = String(rawHost).split(',')[0].trim().split(':')[0].toLowerCase();
    if (!host) return undefined;

    // 1. Exact custom domain match
    for (const meta of this.registry.values()) {
      if (meta.custom_domain && meta.custom_domain.toLowerCase() === host) {
        return meta;
      }
    }

    // 2. Subdomain match (ignore standard single-host preview / IP / localhost)
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === 'localhost') return undefined;
    const labels = host.split('.');
    if (labels.length >= 2) {
      const sub = labels[0];
      const isLocalSub = labels.length === 2 && labels[1] === 'localhost';
      const isStandardSub = labels.length >= 3 && !host.endsWith('.run.app');
      if (
        (isLocalSub || isStandardSub) &&
        sub &&
        !RESERVED_SUBDOMAINS.has(sub) &&
        !sub.startsWith('ais-dev-') &&
        !sub.startsWith('ais-pre-')
      ) {
        for (const meta of this.registry.values()) {
          if (meta.subdomain.toLowerCase() === sub) return meta;
        }
      }
    }
    return undefined;
  }

  public resolveRoomFromRequest(req: any): RoomRuntime {
    const queryRoom = typeof req?.query?.room === 'string' ? req.query.room : '';
    const headerRoom = typeof req?.headers?.['x-room-id'] === 'string' ? req.headers['x-room-id'] : '';
    const hostHeader = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '');

    // Priority: explicit query param > explicit x-room-id header > custom_domain/subdomain host > cookie > default
    let meta: RoomMeta | undefined;
    if (queryRoom) meta = this.findBySlugOrSubdomain(queryRoom);
    if (!meta && headerRoom) meta = this.findBySlugOrSubdomain(headerRoom);
    if (!meta) meta = this.findByHost(hostHeader);

    if (!meta && req?.headers?.cookie) {
      const pairs = String(req.headers.cookie).split(';');
      for (const p of pairs) {
        const idx = p.indexOf('=');
        if (idx > 0 && p.slice(0, idx).trim() === 'circle_room') {
          const val = decodeURIComponent(p.slice(idx + 1).trim());
          meta = this.findBySlugOrSubdomain(val);
          break;
        }
      }
    }

    const roomId = meta?.room_id || DEFAULT_ROOM_ID;
    return this.getOrCreateRuntime(roomId);
  }

  public resolveRoomFromWsRequest(request: any): RoomRuntime {
    try {
      const reqUrl = new URL(request?.url || '', `http://${request?.headers?.host || 'localhost'}`);
      const qRoom = reqUrl.searchParams.get('room');
      if (qRoom) {
        const meta = this.findBySlugOrSubdomain(qRoom);
        if (meta) return this.getOrCreateRuntime(meta.room_id);
      }
      const hostMeta = this.findByHost(String(request?.headers?.['x-forwarded-host'] || request?.headers?.host || ''));
      if (hostMeta) return this.getOrCreateRuntime(hostMeta.room_id);
    } catch {}
    return this.getOrCreateRuntime(DEFAULT_ROOM_ID);
  }

  public getOrCreateRuntime(roomId: string, seedDb?: Record<string, any>): RoomRuntime {
    const existing = this.runtimes.get(roomId);
    if (existing) return existing;

    const meta = this.registry.get(roomId) || this.getDefaultMeta();
    const isDefault = roomId === DEFAULT_ROOM_ID;

    const roomDir = isDefault ? this.baseDir : path.join(this.roomsRootDir, roomId);
    const uploadsDir = isDefault
      ? path.join(this.baseDir, 'public', 'uploads')
      : path.join(this.baseDir, 'public', 'uploads', 'rooms', roomId);
    const backupsDir = isDefault ? path.join(this.baseDir, 'backups') : path.join(roomDir, 'backups');

    if (!fs.existsSync(roomDir)) fs.mkdirSync(roomDir, { recursive: true });
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

    const dbFile = isDefault ? path.join(this.baseDir, '.circle_workspace_db.json') : path.join(roomDir, 'workspace_db.json');
    const dbMirrorFile = isDefault
      ? path.join(this.baseDir, '.circle_workspace_db.mirror.json')
      : path.join(roomDir, 'workspace_db.mirror.json');
    const dbTmpFile = `${dbFile}.tmp`;
    const dbMirrorTmpFile = `${dbMirrorFile}.tmp`;

    const runtime: RoomRuntime = {
      roomId,
      meta,
      db: seedDb || this.buildDefaultSeedDbObject(meta),
      dbFile,
      dbMirrorFile,
      dbTmpFile,
      dbMirrorTmpFile,
      uploadsDir,
      backupsDir,
      serverBootedFreshSeed: false,
      saveTimer: null,
      isWritingDb: false,
      pendingWrite: false,
      isBootstrapping: !seedDb,
      saveInvokeSeq: 0,
      pgHydrated: Boolean(seedDb),
      pgHydrateInFlight: null,
      pgSaveChain: Promise.resolve(),
      pgSaveTimer: null,
      pgSavePendingOptions: {},
      cachedUploadsSig: '',
      cachedUploadsBase64: {},
    };

    if (!isDefault && !seedDb) {
      this.loadRoomDbFromDisk(runtime);
      runtime.isBootstrapping = false;
    }

    this.runtimes.set(roomId, runtime);
    return runtime;
  }

  private buildDefaultSeedDbObject(meta: RoomMeta): Record<string, any> {
    if (meta.room_id === DEFAULT_ROOM_ID) {
      return {
        files: {},
        meetings: [],
        workspace: {
          id: 'ws_main',
          room_id: DEFAULT_ROOM_ID,
          subdomain: meta.subdomain,
          custom_domain: meta.custom_domain || null,
          brand_name: 'CIRCLESPACE',
          name: 'CIRCLESPACE',
          tagline: 'Enterprise Collaboration & Management',
          logo_file_id: 'default_workspace_logo',
          login_image_file_id: 'default_login_bg',
          theme: { primary: '#2F7DE1', mode: 'light' },
          task_statuses: ['todo', 'in_progress', 'in_review', 'done'],
          task_fields: [],
          divisions: ['Engineering', 'Product', 'Operations', 'Design'],
          item_types: [],
          allowed_domains: ['asliri.id'],
          auto_join_domain: true,
          require_approval: true,
        },
        users: [
          {
            user_id: 'user_admin1',
            email: 'admin@asliri.local',
            password_hash: hashPassword('AdminAsliRi2026!'),
            password_updated_at: new Date().toISOString(),
            token_version: 1,
            name: 'Admin ASLI RI',
            role: 'super_admin',
            job_title: 'Workspace Administrator',
            department: 'Engineering',
            online: true,
            is_demo: false,
            status: 'active',
            avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
            picture: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
          },
        ],
        labels: [
          { id: 'lbl_asliri', name: 'ASLI RI', color: '#EF4444', description: 'IP / Brand ASLI RI' },
          { id: 'lbl_tixfly', name: 'TIXFLY', color: '#8B5CF6', description: 'IP / Brand TIXFLY' },
          { id: 'lbl_bankabdi', name: 'BANK ABDI', color: '#0EA5E9', description: 'IP / Brand BANK ABDI' },
          { id: 'lbl_tommy', name: 'TOMMY FONDY', color: '#F97316', description: 'IP / Brand TOMMY FONDY' },
          { id: 'lbl_trinity', name: 'TRINITY', color: '#EC4899', description: 'IP / Brand TRINITY' },
          { id: 'lbl_beezy', name: 'BEEZY', color: '#EAB308', description: 'IP / Brand BEEZY' },
          { id: 'lbl_internal', name: 'INTERNAL', color: '#1E293B', description: 'IP / Brand INTERNAL' },
        ],
        notifications: [],
        tasks: [],
        projects: [],
        boards: [
          { id: 'brd_div_marketing', name: 'Marketing', department: 'Marketing', color: '#10B981' },
          { id: 'brd_div_sales', name: 'Sales', department: 'Sales', color: '#F59E0B' },
          { id: 'brd_div_it', name: 'IT', department: 'IT', color: '#06B6D4' },
          { id: 'brd_div_finance', name: 'Finance', department: 'Finance', color: '#14B8A6' },
          { id: 'brd_div_legal', name: 'Legal', department: 'Legal', color: '#6366F1' },
          { id: 'brd_div_hrga', name: 'HRGA', department: 'HRGA', color: '#F97316' },
        ],
        conversations: [],
        groups: [],
        messages: [],
        posts: [],
        org_units: [],
        activity: [],
        reminders: [],
        polls: [],
        task_automations: [],
        audit_logs: [],
        invitations: [],
        drive_shortcuts: [],
        prefs: {},
        marketplace_listings: [],
        marketplace_orders: [],
        marketplace_reviews: [],
        marketplace_vouchers: [],
        marketplace_carts: {},
        marketplace_wishlists: {},
        circle_notes: [],
        deleted_user_ids: [],
        deleted_user_emails: [],
      };
    }

    return createCleanRoomDb(meta, {
      name: `${meta.name} Admin`,
      email: meta.created_by_email || `admin@${meta.subdomain}.local`,
      password: `RoomAdmin#${meta.subdomain}2026`,
    });
  }

  private loadRoomDbFromDisk(runtime: RoomRuntime) {
    for (const filePath of [runtime.dbFile, runtime.dbMirrorFile]) {
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          const raw = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
          if (raw && typeof raw === 'object') {
            Object.keys(raw).forEach((k) => {
              if (raw[k] !== undefined) runtime.db[k] = raw[k];
            });
            return;
          }
        }
      } catch {}
    }
  }

  public async hydrateAllCustomRoomsFromPostgres() {
    if (!isPostgresAvailable()) return;
    for (const [roomId] of this.registry.entries()) {
      if (roomId === DEFAULT_ROOM_ID) continue;
      const rt = this.getOrCreateRuntime(roomId);
      if (rt.pgHydrated) continue;
      try {
        const loaded = await loadWorkspaceFromPostgres(rt.uploadsDir, roomId);
        if (loaded && loaded.hasPersistedData && loaded.stateData) {
          Object.keys(loaded.stateData).forEach((k) => {
            if (loaded.stateData[k] !== undefined) rt.db[k] = loaded.stateData[k];
          });
          rt.pgHydrated = true;
        }
      } catch {}
    }
  }

  public isSubdomainAvailable(subdomain: string, excludeRoomId?: string): boolean {
    const clean = sanitizeSubdomain(subdomain);
    if (!clean) return false;
    for (const meta of this.registry.values()) {
      if (excludeRoomId && meta.room_id === excludeRoomId) continue;
      if (meta.subdomain.toLowerCase() === clean) return false;
    }
    return true;
  }

  public isCustomDomainAvailable(customDomain: string | null, excludeRoomId?: string): boolean {
    const clean = normalizeCustomDomain(customDomain);
    if (!clean) return true;
    for (const meta of this.registry.values()) {
      if (excludeRoomId && meta.room_id === excludeRoomId) continue;
      if (meta.custom_domain && meta.custom_domain.toLowerCase() === clean) return false;
    }
    return true;
  }

  public updateRoomMetaFromWorkspace(roomId: string, ws: Record<string, any>): { ok: boolean; detail?: string } {
    const meta = this.registry.get(roomId);
    if (!meta) return { ok: false, detail: 'Room tidak ditemukan.' };

    if (ws.subdomain !== undefined) {
      const check = validateSubdomainFormat(ws.subdomain);
      if (!check.ok) return { ok: false, detail: check.detail };
      if (!this.isSubdomainAvailable(check.value, roomId)) {
        return { ok: false, detail: `Subdomain "${check.value}" sudah digunakan oleh workspace lain.` };
      }
      meta.subdomain = check.value;
    }

    if (ws.custom_domain !== undefined) {
      const check = validateCustomDomainFormat(ws.custom_domain);
      if (!check.ok) return { ok: false, detail: check.detail };
      if (!this.isCustomDomainAvailable(check.value, roomId)) {
        return { ok: false, detail: `Domain khusus "${check.value}" sudah digunakan oleh workspace lain.` };
      }
      meta.custom_domain = check.value;
    }

    if (typeof ws.brand_name === 'string' && ws.brand_name.trim()) meta.brand_name = ws.brand_name.trim();
    if (typeof ws.name === 'string' && ws.name.trim()) meta.name = ws.name.trim();
    if (typeof ws.tagline === 'string') meta.tagline = ws.tagline;
    if (typeof ws.description === 'string') meta.description = ws.description;
    if (Array.isArray(ws.org_levels)) meta.org_levels = ws.org_levels;
    if (Array.isArray(ws.divisions)) meta.divisions = ws.divisions;
    if (ws.logo_file_id !== undefined) meta.logo_file_id = ws.logo_file_id || null;
    if (ws.favicon_file_id !== undefined) meta.favicon_file_id = ws.favicon_file_id || null;
    if (ws.login_image_file_id !== undefined) meta.login_image_file_id = ws.login_image_file_id || null;
    if (Array.isArray(ws.allowed_domains)) meta.allowed_domains = ws.allowed_domains;
    if (ws.auto_join_domain !== undefined) meta.auto_join_domain = Boolean(ws.auto_join_domain);
    if (ws.require_approval !== undefined) meta.require_approval = Boolean(ws.require_approval);

    this.saveRegistrySync(true);
    return { ok: true };
  }

  public saveStagingAsset(file: { originalname: string; mimetype: string; buffer: Buffer; size: number }) {
    const assetId = `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'].includes(rawExt) ? rawExt : '.png';
    const filename = `${assetId}${safeExt}`;
    const filePath = path.join(this.stagingDir, filename);
    const metaPath = path.join(this.stagingDir, `${assetId}.json`);
    fs.writeFileSync(filePath, file.buffer);
    fs.writeFileSync(
      metaPath,
      JSON.stringify({
        id: assetId,
        name: file.originalname || filename,
        filename,
        mimetype: file.mimetype || 'image/png',
        size: file.size || file.buffer.length,
      }),
      'utf-8'
    );
    return { id: assetId, name: file.originalname || filename, mimetype: file.mimetype, preview_url: `/api/public/rooms/staging/${assetId}` };
  }

  public getStagingAsset(assetId: string): { path: string; mimetype: string } | null {
    const cleanId = String(assetId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return null;
    const metaPath = path.join(this.stagingDir, `${cleanId}.json`);
    if (!fs.existsSync(metaPath)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
      const filePath = path.join(this.stagingDir, path.basename(meta.filename));
      if (!fs.existsSync(filePath)) return null;
      return { path: filePath, mimetype: meta.mimetype || 'image/png' };
    } catch {
      return null;
    }
  }

  private promoteStagedAssetToRoom(assetId: string | null | undefined, runtime: RoomRuntime): string | null {
    if (!assetId) return null;
    if (assetId === 'default_workspace_logo' || assetId === 'default_login_bg') return assetId;
    const cleanId = String(assetId).replace(/[^a-zA-Z0-9_-]/g, '');
    const metaPath = path.join(this.stagingDir, `${cleanId}.json`);
    if (!fs.existsSync(metaPath)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
      const srcPath = path.join(this.stagingDir, path.basename(meta.filename));
      if (!fs.existsSync(srcPath)) return null;
      const newFileId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const ext = path.extname(meta.filename) || '.png';
      const newFilename = `${newFileId}${ext}`;
      const destPath = path.join(runtime.uploadsDir, newFilename);
      const buf = fs.readFileSync(srcPath);
      fs.writeFileSync(destPath, buf);
      runtime.db.files[newFileId] = {
        id: newFileId,
        name: meta.name,
        filename: newFilename,
        mimetype: meta.mimetype || 'image/png',
        size: buf.length,
      };
      if (isPostgresAvailable()) {
        void saveUploadedFileToPostgres(
          {
            id: newFileId,
            filename: newFilename,
            originalName: meta.name,
            mimetype: meta.mimetype || 'image/png',
            sizeBytes: buf.length,
            buffer: buf,
          },
          runtime.roomId
        );
      }
      try {
        fs.unlinkSync(srcPath);
        fs.unlinkSync(metaPath);
      } catch {}
      return newFileId;
    } catch {
      return null;
    }
  }

  public ensureInviteCode(roomId: string): { invite_code: string; enabled: boolean } {
    const meta = this.registry.get(roomId) || this.getDefaultMeta();
    const rt = this.runtimes.get(roomId);
    let code = String(rt?.db?.room_invite_code || meta.invite_code || '').trim().toUpperCase();
    let changed = false;
    if (!code) {
      code = roomId === DEFAULT_ROOM_ID ? 'ASLI-CIRCLE' : generateRoomInviteCode(meta.subdomain || roomId);
      changed = true;
    }
    const enabled = rt?.db?.room_invite_code_enabled !== undefined
      ? Boolean(rt.db.room_invite_code_enabled)
      : (meta.invite_code_enabled !== false);
    if (meta.invite_code !== code || meta.invite_code_enabled !== enabled) {
      meta.invite_code = code;
      meta.invite_code_enabled = enabled;
      changed = true;
    }
    if (rt && rt.db) {
      if (rt.db.room_invite_code !== code) rt.db.room_invite_code = code;
      if (rt.db.room_invite_code_enabled !== enabled) rt.db.room_invite_code_enabled = enabled;
    }
    if (changed) this.saveRegistrySync(true);
    return { invite_code: code, enabled };
  }

  public regenerateInviteCode(roomId: string): { invite_code: string; enabled: boolean } | null {
    const meta = this.registry.get(roomId);
    if (!meta) return null;
    const rt = this.getOrCreateRuntime(roomId);
    let nextCode = generateRoomInviteCode(meta.subdomain || roomId);
    const existingCodes = new Set(
      Array.from(this.registry.values()).map((m) => String(m.invite_code || '').toUpperCase())
    );
    let guard = 0;
    while (existingCodes.has(nextCode) && guard < 10) {
      nextCode = generateRoomInviteCode(meta.subdomain || roomId);
      guard += 1;
    }
    meta.invite_code = nextCode;
    if (meta.invite_code_enabled === undefined) meta.invite_code_enabled = true;
    rt.db.room_invite_code = nextCode;
    if (rt.db.room_invite_code_enabled === undefined) rt.db.room_invite_code_enabled = meta.invite_code_enabled;
    this.saveRegistrySync(true);
    return { invite_code: nextCode, enabled: meta.invite_code_enabled !== false };
  }

  public setInviteCodeEnabled(roomId: string, enabled: boolean): { invite_code: string; enabled: boolean } | null {
    const meta = this.registry.get(roomId);
    if (!meta) return null;
    const rt = this.getOrCreateRuntime(roomId);
    const current = this.ensureInviteCode(roomId);
    meta.invite_code = current.invite_code;
    meta.invite_code_enabled = Boolean(enabled);
    rt.db.room_invite_code = current.invite_code;
    rt.db.room_invite_code_enabled = Boolean(enabled);
    this.saveRegistrySync(true);
    return { invite_code: current.invite_code, enabled: Boolean(enabled) };
  }

  public findRoomByInviteCode(rawCode: unknown): RoomMeta | undefined {
    const clean = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!clean || clean.length < 4) return undefined;
    for (const meta of this.registry.values()) {
      const { invite_code } = this.ensureInviteCode(meta.room_id);
      if (invite_code.toUpperCase() === clean) {
        return meta;
      }
    }
    return undefined;
  }

  public async createRoom(input: {
    subdomain: string;
    custom_domain?: string | null;
    brand_name: string;
    name: string;
    tagline?: string;
    description?: string;
    org_levels?: string[] | string;
    divisions?: string[] | string;
    logo_file_id?: string | null;
    favicon_file_id?: string | null;
    login_image_file_id?: string | null;
    allowed_domains?: string[] | string;
    auto_join_domain?: boolean;
    require_approval?: boolean;
    admin_name: string;
    admin_email: string;
    admin_password?: string;
    auth_provider?: 'google' | 'password';
    firebase_uid?: string;
    admin_picture?: string;
  }): Promise<{ ok: boolean; runtime?: RoomRuntime; detail?: string }> {
    const subCheck = validateSubdomainFormat(input.subdomain);
    if (!subCheck.ok) return { ok: false, detail: subCheck.detail };
    if (!this.isSubdomainAvailable(subCheck.value)) {
      return { ok: false, detail: `Subdomain "${subCheck.value}" sudah dipakai oleh workspace lain.` };
    }

    const domCheck = validateCustomDomainFormat(input.custom_domain);
    if (!domCheck.ok) return { ok: false, detail: domCheck.detail };
    if (!this.isCustomDomainAvailable(domCheck.value)) {
      return { ok: false, detail: `Domain khusus "${domCheck.value}" sudah terdaftar di workspace lain.` };
    }

    const cleanName = String(input.name || input.brand_name || '').trim();
    const cleanBrand = String(input.brand_name || input.name || '').trim();
    if (!cleanName) return { ok: false, detail: 'Nama Workspace wajib diisi.' };

    const cleanAdminEmail = String(input.admin_email || '').toLowerCase().trim();
    if (!cleanAdminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAdminEmail)) {
      return { ok: false, detail: 'Email Super Admin Room tidak valid.' };
    }
    const authProvider = input.auth_provider || (input.admin_password ? 'password' : 'google');
    if (authProvider !== 'google' && (!input.admin_password || String(input.admin_password).length < 6)) {
      return { ok: false, detail: 'Password Super Admin Room minimal 6 karakter.' };
    }

    const parseCsv = (val: string[] | string | undefined, fallback: string[]) => {
      if (Array.isArray(val)) {
        const cleaned = val.map((x) => String(x || '').trim()).filter(Boolean);
        return cleaned.length > 0 ? cleaned : fallback;
      }
      if (typeof val === 'string') {
        const cleaned = val.split(',').map((x) => x.trim()).filter(Boolean);
        return cleaned.length > 0 ? cleaned : fallback;
      }
      return fallback;
    };

    const roomId = subCheck.value;
    const allowedDomainsRaw = parseCsv(input.allowed_domains, []);
    const allowedDomains = allowedDomainsRaw.map((d) => d.toLowerCase().replace(/^@/, '')).filter(Boolean);
    const inviteCode = generateRoomInviteCode(subCheck.value);

    const meta: RoomMeta = {
      room_id: roomId,
      subdomain: subCheck.value,
      custom_domain: domCheck.value,
      brand_name: cleanBrand,
      name: cleanName,
      tagline: String(input.tagline || 'Enterprise Collaboration & Management').trim(),
      description: String(input.description || '').trim(),
      org_levels: parseCsv(input.org_levels, ['Executive', 'Division', 'Department', 'Team']),
      divisions: parseCsv(input.divisions, ['Management', 'Marketing', 'Sales', 'IT', 'Finance', 'Legal', 'HRGA']),
      logo_file_id: 'default_workspace_logo',
      favicon_file_id: null,
      login_image_file_id: 'default_login_bg',
      allowed_domains: allowedDomains,
      auto_join_domain: input.auto_join_domain !== false,
      require_approval: input.require_approval !== false,
      invite_code: inviteCode,
      invite_code_enabled: true,
      created_at: new Date().toISOString(),
      created_by_email: cleanAdminEmail,
      status: 'active',
      plan: 'free',
      max_users: 5,
      storage_quota_mb: 512,
      subscription_status: 'active',
    };

    const seedDb = createCleanRoomDb(meta, {
      name: input.admin_name || cleanAdminEmail.split('@')[0],
      email: cleanAdminEmail,
      password: input.admin_password,
      auth_provider: authProvider,
      firebase_uid: input.firebase_uid,
      picture: input.admin_picture,
    });
    seedDb.room_invite_code = inviteCode;
    seedDb.room_invite_code_enabled = true;

    this.registry.set(roomId, meta);
    const runtime = this.getOrCreateRuntime(roomId, seedDb);

    // Promote staged logo, favicon, and login background into this room's isolated upload directory
    const promotedLogo = this.promoteStagedAssetToRoom(input.logo_file_id, runtime);
    if (promotedLogo) {
      meta.logo_file_id = promotedLogo;
      runtime.db.workspace.logo_file_id = promotedLogo;
    }
    const promotedFavicon = this.promoteStagedAssetToRoom(input.favicon_file_id, runtime);
    if (promotedFavicon) {
      meta.favicon_file_id = promotedFavicon;
      runtime.db.workspace.favicon_file_id = promotedFavicon;
    }
    const promotedLoginImg = this.promoteStagedAssetToRoom(input.login_image_file_id, runtime);
    if (promotedLoginImg) {
      meta.login_image_file_id = promotedLoginImg;
      runtime.db.workspace.login_image_file_id = promotedLoginImg;
    }

    // Persist immediately to room disk & Postgres
    const payload = JSON.stringify(runtime.db);
    fs.writeFileSync(runtime.dbFile, payload, 'utf-8');
    fs.writeFileSync(runtime.dbMirrorFile, payload, 'utf-8');
    this.saveRegistrySync(true);
    if (isPostgresAvailable()) {
      await saveWorkspaceToPostgres(runtime.db, { allowEmptyOverwrite: true }, roomId);
    }

    return { ok: true, runtime };
  }

  public getAllRuntimes(): RoomRuntime[] {
    for (const roomId of this.registry.keys()) {
      if (!this.runtimes.has(roomId)) {
        this.getOrCreateRuntime(roomId);
      }
    }
    return Array.from(this.runtimes.values());
  }

  public updateRoomLifecycle(
    roomId: string,
    patch: {
      status?: 'active' | 'suspended';
      suspended_reason?: string | null;
      plan?: string;
      max_users?: number;
      storage_quota_mb?: number;
      subscription_status?: 'active' | 'trial' | 'past_due';
      subscription_expires_at?: string | null;
      billing_cycle?: 'monthly' | 'yearly';
      notes?: string;
      subdomain?: string;
      custom_domain?: string | null;
      brand_name?: string;
      name?: string;
    }
  ): { ok: boolean; meta?: RoomMeta; detail?: string } {
    const meta = this.registry.get(roomId);
    if (!meta) return { ok: false, detail: 'Room tidak ditemukan.' };

    if (patch.subdomain !== undefined || patch.custom_domain !== undefined || patch.brand_name !== undefined || patch.name !== undefined) {
      const wsRes = this.updateRoomMetaFromWorkspace(roomId, {
        ...(patch.subdomain !== undefined ? { subdomain: patch.subdomain } : {}),
        ...(patch.custom_domain !== undefined ? { custom_domain: patch.custom_domain } : {}),
        ...(patch.brand_name !== undefined ? { brand_name: patch.brand_name } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
      });
      if (!wsRes.ok) return { ok: false, detail: wsRes.detail };
    }

    if (patch.status === 'suspended' || patch.status === 'active') {
      if (roomId === DEFAULT_ROOM_ID && patch.status === 'suspended') {
        return { ok: false, detail: 'Room utama (default) tidak dapat disuspend demi ketersediaan sistem.' };
      }
      meta.status = patch.status;
      if (patch.status === 'suspended') {
        meta.suspended_at = new Date().toISOString();
        meta.suspended_reason = String(patch.suspended_reason || 'Ditangguhkan oleh Platform Owner.').trim();
      } else {
        meta.suspended_at = null;
        meta.suspended_reason = null;
      }
    }

    if (typeof patch.plan === 'string' && patch.plan.trim()) {
      meta.plan = patch.plan.trim().toLowerCase();
    }
    if (patch.max_users !== undefined) {
      const n = Number(patch.max_users);
      if (Number.isFinite(n) && n >= 1 && n <= 100000) {
        meta.max_users = Math.round(n);
      }
    }
    if (patch.storage_quota_mb !== undefined) {
      const n = Number(patch.storage_quota_mb);
      if (Number.isFinite(n) && n >= 50 && n <= 1048576) {
        meta.storage_quota_mb = Math.round(n);
      }
    }
    if (patch.subscription_status && ['active', 'trial', 'past_due'].includes(patch.subscription_status)) {
      meta.subscription_status = patch.subscription_status;
    }
    if (patch.subscription_expires_at !== undefined) {
      meta.subscription_expires_at = patch.subscription_expires_at;
    }
    if (patch.billing_cycle && ['monthly', 'yearly'].includes(patch.billing_cycle)) {
      meta.billing_cycle = patch.billing_cycle;
    }
    if (typeof patch.notes === 'string') {
      meta.notes = patch.notes.slice(0, 1000);
    }

    const rt = this.runtimes.get(roomId);
    if (rt && rt.db?.workspace) {
      rt.db.workspace.subdomain = meta.subdomain;
      rt.db.workspace.custom_domain = meta.custom_domain || null;
      rt.db.workspace.brand_name = meta.brand_name;
      rt.db.workspace.name = meta.name;
    }

    this.saveRegistrySync(true);
    return { ok: true, meta };
  }

  public getDirectoryStatsSync(dirPath: string): { bytes: number; files: number } {
    let bytes = 0;
    let files = 0;
    const walk = (target: string) => {
      try {
        if (!fs.existsSync(target)) return;
        const entries = fs.readdirSync(target, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.')) continue;
          const full = path.join(target, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.isFile()) {
            try {
              bytes += fs.statSync(full).size;
              files += 1;
            } catch {}
          }
        }
      } catch {}
    };
    walk(dirPath);
    return { bytes, files };
  }

  private storageUsageCache = new Map<
    string,
    {
      ts: number;
      value: {
        db_bytes: number;
        uploads_bytes: number;
        uploads_files_count: number;
        backups_bytes: number;
        backups_files_count: number;
        total_bytes: number;
      };
    }
  >();

  public getRoomStorageUsage(room: RoomRuntime): {
    db_bytes: number;
    uploads_bytes: number;
    uploads_files_count: number;
    backups_bytes: number;
    backups_files_count: number;
    total_bytes: number;
  } {
    const cached = this.storageUsageCache.get(room.roomId);
    if (cached && Date.now() - cached.ts < 15000) {
      return cached.value;
    }
    let dbBytes = 0;
    try {
      if (fs.existsSync(room.dbFile)) {
        dbBytes = fs.statSync(room.dbFile).size;
      } else {
        dbBytes = Buffer.byteLength(JSON.stringify(room.db || {}), 'utf-8');
      }
    } catch {}
    const up = this.getDirectoryStatsSync(room.uploadsDir);
    const bk = this.getDirectoryStatsSync(room.backupsDir);
    const value = {
      db_bytes: dbBytes,
      uploads_bytes: up.bytes,
      uploads_files_count: up.files,
      backups_bytes: bk.bytes,
      backups_files_count: bk.files,
      total_bytes: dbBytes + up.bytes + bk.bytes,
    };
    this.storageUsageCache.set(room.roomId, { ts: Date.now(), value });
    return value;
  }

  public deleteRoom(roomId: string): { ok: boolean; detail?: string } {
    if (!roomId || roomId === DEFAULT_ROOM_ID) {
      return { ok: false, detail: 'Room utama (default) tidak dapat dihapus.' };
    }
    if (!this.registry.has(roomId)) {
      return { ok: false, detail: 'Room tidak ditemukan.' };
    }

    const rt = this.runtimes.get(roomId);
    if (rt) {
      if (rt.saveTimer) clearTimeout(rt.saveTimer);
      if (rt.pgSaveTimer) clearTimeout(rt.pgSaveTimer);
      this.runtimes.delete(roomId);
    }
    this.registry.delete(roomId);
    this.saveRegistrySync(true);

    // Safely delete only confined room directories
    const cleanRoomId = path.basename(String(roomId));
    if (cleanRoomId && cleanRoomId === roomId && !cleanRoomId.includes('..')) {
      const roomDir = path.resolve(this.roomsRootDir, cleanRoomId);
      const roomUploadsDir = path.resolve(this.baseDir, 'public', 'uploads', 'rooms', cleanRoomId);
      try {
        if (roomDir.startsWith(path.resolve(this.roomsRootDir) + path.sep) && fs.existsSync(roomDir)) {
          fs.rmSync(roomDir, { recursive: true, force: true });
        }
      } catch {}
      try {
        const uploadsRoot = path.resolve(this.baseDir, 'public', 'uploads', 'rooms');
        if (roomUploadsDir.startsWith(uploadsRoot + path.sep) && fs.existsSync(roomUploadsDir)) {
          fs.rmSync(roomUploadsDir, { recursive: true, force: true });
        }
      } catch {}
    }

    return { ok: true };
  }
}
