import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { hashPassword, verifyPassword } from './security.js';

const PLATFORM_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface PlatformOwnerRecord {
  email: string;
  password_hash: string;
  claimed_at: string;
  last_login_at?: string | null;
}

export interface PlatformOwnerTokenPayload {
  typ: 'platform_owner';
  scope: 'platform_owner';
  email: string;
  iat: number;
  exp: number;
}

export interface RoomTrafficCounters {
  requests_total: number;
  errors_4xx: number;
  errors_5xx: number;
  last_active_at: string | null;
  hourly_buckets: Record<string, number>; // YYYY-MM-DDTHH -> count
}

function derivePlatformKey(masterKey: Buffer, info: string): Buffer {
  return crypto.createHmac('sha256', masterKey).update(info).digest();
}

export function getEnvPlatformOwnerConfig(): { configured: boolean; email: string; password: string } {
  const email = String(process.env.PLATFORM_OWNER_EMAIL || '').toLowerCase().trim();
  const password = String(process.env.PLATFORM_OWNER_PASSWORD || '');
  return {
    configured: Boolean(password.trim().length >= 8),
    email,
    password,
  };
}

export function readClaimedPlatformOwner(baseDir: string): PlatformOwnerRecord | null {
  const filePath = path.join(baseDir, '.circle_platform_owner.json');
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (parsed && typeof parsed.email === 'string' && typeof parsed.password_hash === 'string') {
      return parsed as PlatformOwnerRecord;
    }
  } catch {}
  return null;
}

export function getPlatformOwnerStatus(baseDir: string): {
  configured_via_env: boolean;
  claimed: boolean;
  owner_email_hint: string | null;
} {
  const envCfg = getEnvPlatformOwnerConfig();
  if (envCfg.configured) {
    return {
      configured_via_env: true,
      claimed: true,
      owner_email_hint: envCfg.email || null,
    };
  }
  const claimed = readClaimedPlatformOwner(baseDir);
  return {
    configured_via_env: false,
    claimed: Boolean(claimed),
    owner_email_hint: claimed?.email || null,
  };
}

export function claimPlatformOwner(
  baseDir: string,
  emailInput: string,
  passwordInput: string
): { ok: boolean; statusCode?: number; detail?: string; owner?: PlatformOwnerRecord } {
  const envCfg = getEnvPlatformOwnerConfig();
  if (envCfg.configured) {
    return {
      ok: false,
      statusCode: 409,
      detail: 'Platform Owner sudah dikonfigurasi melalui environment server dan terkunci.',
    };
  }
  const existing = readClaimedPlatformOwner(baseDir);
  if (existing) {
    return {
      ok: false,
      statusCode: 409,
      detail: 'Akun Platform Owner tunggal sudah terdaftar dan tidak dapat diklaim ulang.',
    };
  }

  const cleanEmail = String(emailInput || '').toLowerCase().trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, statusCode: 400, detail: 'Format email Platform Owner tidak valid.' };
  }
  const pw = String(passwordInput || '');
  if (pw.length < 8 || pw.length > 128) {
    return {
      ok: false,
      statusCode: 400,
      detail: 'Password Platform Owner minimal 8 karakter (maksimal 128 karakter).',
    };
  }

  const now = new Date().toISOString();
  const record: PlatformOwnerRecord = {
    email: cleanEmail,
    password_hash: hashPassword(pw),
    claimed_at: now,
    last_login_at: now,
  };

  const filePath = path.join(baseDir, '.circle_platform_owner.json');
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return { ok: true, owner: record };
}

export function verifyPlatformOwnerLogin(
  baseDir: string,
  emailInput: string,
  passwordInput: string
): { ok: boolean; email?: string; detail?: string } {
  const cleanEmail = String(emailInput || '').toLowerCase().trim();
  const pw = String(passwordInput || '');
  if (!cleanEmail || !pw) {
    return { ok: false, detail: 'Email dan password Platform Owner wajib diisi.' };
  }

  const envCfg = getEnvPlatformOwnerConfig();
  if (envCfg.configured) {
    if (envCfg.email && cleanEmail !== envCfg.email) {
      return { ok: false, detail: 'Kredensial Platform Owner tidak cocok.' };
    }
    const a = Buffer.from(pw, 'utf-8');
    const b = Buffer.from(envCfg.password, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, detail: 'Kredensial Platform Owner tidak cocok.' };
    }
    return { ok: true, email: envCfg.email || cleanEmail };
  }

  const record = readClaimedPlatformOwner(baseDir);
  if (!record) {
    return { ok: false, detail: 'Akun Platform Owner belum diatur. Silakan selesaikan setup awal terlebih dahulu.' };
  }
  if (cleanEmail !== record.email.toLowerCase()) {
    return { ok: false, detail: 'Akses ditolak: hanya 1 akun Platform Owner terdaftar yang diizinkan.' };
  }
  const pwCheck = verifyPassword(pw, { password_hash: record.password_hash });
  if (!pwCheck.valid) {
    return { ok: false, detail: 'Email atau password Platform Owner salah.' };
  }

  record.last_login_at = new Date().toISOString();
  try {
    const filePath = path.join(baseDir, '.circle_platform_owner.json');
    fs.writeFileSync(filePath, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
  } catch {}
  return { ok: true, email: record.email };
}

export function signPlatformToken(email: string, masterKey: Buffer): string {
  const now = Date.now();
  const payload: PlatformOwnerTokenPayload = {
    typ: 'platform_owner',
    scope: 'platform_owner',
    email: String(email || '').toLowerCase().trim(),
    iat: now,
    exp: now + PLATFORM_TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const hmacKey = derivePlatformKey(masterKey, 'circle-platform-owner-hmac-v1');
  const sig = crypto.createHmac('sha256', hmacKey).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyPlatformToken(
  token: string | undefined | null,
  masterKey: Buffer
): PlatformOwnerTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  try {
    const hmacKey = derivePlatformKey(masterKey, 'circle-platform-owner-hmac-v1');
    const expectedSig = crypto.createHmac('sha256', hmacKey).update(body).digest();
    const actualSig = Buffer.from(sig, 'base64url');
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PlatformOwnerTokenPayload;
    if (
      !decoded ||
      decoded.typ !== 'platform_owner' ||
      decoded.scope !== 'platform_owner' ||
      !decoded.email ||
      typeof decoded.exp !== 'number' ||
      Date.now() > decoded.exp
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Lightweight persisted per-room API traffic tracker (no external dependencies).
 */
export class PlatformMetricsTracker {
  private readonly filePath: string;
  private rooms: Map<string, RoomTrafficCounters> = new Map();
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, '.circle_platform_metrics.json');
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      const rawRooms = parsed?.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {};
      for (const [rid, entry] of Object.entries(rawRooms)) {
        const val = entry as any;
        this.rooms.set(rid, {
          requests_total: Number(val?.requests_total || 0),
          errors_4xx: Number(val?.errors_4xx || 0),
          errors_5xx: Number(val?.errors_5xx || 0),
          last_active_at: typeof val?.last_active_at === 'string' ? val.last_active_at : null,
          hourly_buckets: val?.hourly_buckets && typeof val.hourly_buckets === 'object' ? { ...val.hourly_buckets } : {},
        });
      }
    } catch {}
  }

  private getOrCreate(roomId: string): RoomTrafficCounters {
    let entry = this.rooms.get(roomId);
    if (!entry) {
      entry = {
        requests_total: 0,
        errors_4xx: 0,
        errors_5xx: 0,
        last_active_at: null,
        hourly_buckets: {},
      };
      this.rooms.set(roomId, entry);
    }
    return entry;
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushNow();
    }, 3000);
  }

  public flushNow() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const obj: Record<string, RoomTrafficCounters> = {};
      for (const [rid, data] of this.rooms.entries()) {
        obj[rid] = data;
      }
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ updated_at: new Date().toISOString(), rooms: obj }, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch {}
  }

  public recordRequest(roomId: string, statusCode: number) {
    const rid = String(roomId || 'default');
    const entry = this.getOrCreate(rid);
    const now = new Date();
    const hourKey = now.toISOString().slice(0, 13); // YYYY-MM-DDTHH
    entry.requests_total += 1;
    if (statusCode >= 400 && statusCode < 500) entry.errors_4xx += 1;
    if (statusCode >= 500) entry.errors_5xx += 1;
    entry.last_active_at = now.toISOString();
    entry.hourly_buckets[hourKey] = Number(entry.hourly_buckets[hourKey] || 0) + 1;

    // Prune buckets older than 48 hours to keep metrics file compact
    const cutoff = new Date(now.getTime() - 48 * 3600 * 1000).toISOString().slice(0, 13);
    for (const k of Object.keys(entry.hourly_buckets)) {
      if (k < cutoff) delete entry.hourly_buckets[k];
    }

    this.dirty = true;
    this.scheduleFlush();
  }

  public deleteRoomMetrics(roomId: string) {
    if (this.rooms.delete(roomId)) {
      this.dirty = true;
      this.scheduleFlush();
    }
  }

  public getRoomSummary(roomId: string): {
    requests_total: number;
    requests_24h: number;
    requests_1h: number;
    errors_4xx: number;
    errors_5xx: number;
    last_active_at: string | null;
  } {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return {
        requests_total: 0,
        requests_24h: 0,
        requests_1h: 0,
        errors_4xx: 0,
        errors_5xx: 0,
        last_active_at: null,
      };
    }
    const now = new Date();
    const cutoff24h = new Date(now.getTime() - 24 * 3600 * 1000).toISOString().slice(0, 13);
    const currentHour = now.toISOString().slice(0, 13);
    let req24h = 0;
    for (const [k, v] of Object.entries(entry.hourly_buckets)) {
      if (k >= cutoff24h) req24h += Number(v || 0);
    }
    return {
      requests_total: entry.requests_total,
      requests_24h: req24h,
      requests_1h: Number(entry.hourly_buckets[currentHour] || 0),
      errors_4xx: entry.errors_4xx,
      errors_5xx: entry.errors_5xx,
      last_active_at: entry.last_active_at,
    };
  }

  public get24hSeries(roomIds?: string[]): Array<{ hour: string; label: string; requests: number }> {
    const now = new Date();
    const hours: Array<{ key: string; label: string }> = [];
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 3600 * 1000);
      const key = d.toISOString().slice(0, 13);
      const wibHour = (d.getUTCHours() + 7) % 24;
      const label = `${String(wibHour).padStart(2, '0')}:00`;
      hours.push({ key, label });
    }

    const filterSet = Array.isArray(roomIds) && roomIds.length > 0 ? new Set(roomIds) : null;
    return hours.map(({ key, label }) => {
      let total = 0;
      for (const [rid, entry] of this.rooms.entries()) {
        if (filterSet && !filterSet.has(rid)) continue;
        total += Number(entry.hourly_buckets[key] || 0);
      }
      return { hour: key, label, requests: total };
    });
  }
}
