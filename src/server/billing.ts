import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';

export interface SaasPlan {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  monthly_price_idr: number;
  yearly_price_idr: number;
  max_users: number;
  storage_quota_mb: number;
  features: string[];
  badge?: string;
  highlight?: boolean;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

export type LocalPaymentProvider = 'local_sandbox' | 'midtrans' | 'xendit';

export interface PlatformPaymentGatewayConfig {
  provider: LocalPaymentProvider;
  environment: 'sandbox' | 'production';
  merchant_name: string;
  enabled_methods: string[];
  auto_settle_sandbox: boolean;
  midtrans_client_key_configured?: boolean;
  midtrans_server_key_configured?: boolean;
  xendit_key_configured?: boolean;
  updated_at: string;
}

export interface SubscriptionTransaction {
  id: string;
  order_id: string;
  room_id: string;
  room_name: string;
  plan_id: string;
  plan_slug: string;
  plan_name: string;
  billing_cycle: 'monthly' | 'yearly';
  amount_idr: number;
  payment_method: 'qris' | 'bank_transfer' | 'ewallet';
  payment_channel: string;
  provider: LocalPaymentProvider;
  status: 'pending' | 'paid' | 'failed' | 'expired';
  initiated_by_email: string;
  initiated_by_name: string;
  payment_instruction: {
    reference_code: string;
    qris_payload?: string;
    va_number?: string;
    account_name?: string;
    wallet_code?: string;
    snap_token?: string | null;
    redirect_url?: string | null;
    expires_at: string;
    instruction: string;
  };
  paid_at?: string | null;
  created_at: string;
  updated_at: string;
}

export const FREE_PLAN_MAX_USERS = 5;
export const FREE_PLAN_STORAGE_MB = 512;

export function buildDefaultSaasPlans(): SaasPlan[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'plan_free',
      slug: 'free',
      name: 'Free Starter',
      tagline: 'Gratis selamanya untuk tim kecil hingga 5 anggota.',
      monthly_price_idr: 0,
      yearly_price_idr: 0,
      max_users: 5,
      storage_quota_mb: 512,
      features: [
        'Maksimal 5 anggota tim aktif',
        'Chat, Grup Divisi, Beranda & Kanban Tugas',
        'Sinkronisasi Google Calendar & Google Drive',
        'Penyimpanan workspace 512 MB',
      ],
      badge: 'Gratis',
      highlight: false,
      is_active: true,
      sort_order: 1,
      updated_at: now,
    },
    {
      id: 'plan_growth',
      slug: 'growth',
      name: 'Growth Team',
      tagline: 'Untuk tim berkembang yang membutuhkan kuota hingga 25 anggota.',
      monthly_price_idr: 149000,
      yearly_price_idr: 1490000,
      max_users: 25,
      storage_quota_mb: 5120,
      features: [
        'Hingga 25 anggota tim aktif',
        'Penyimpanan workspace 5 GB',
        'Undangan Email & Google Workspace Sync penuh',
        'Auto Backup harian & Log Audit lengkap',
      ],
      badge: 'Populer',
      highlight: true,
      is_active: true,
      sort_order: 2,
      updated_at: now,
    },
    {
      id: 'plan_business',
      slug: 'business',
      name: 'Business Pro',
      tagline: 'Untuk perusahaan menengah hingga 100 karyawan aktif.',
      monthly_price_idr: 399000,
      yearly_price_idr: 3990000,
      max_users: 100,
      storage_quota_mb: 20480,
      features: [
        'Hingga 100 anggota tim aktif',
        'Penyimpanan workspace 20 GB',
        'Custom Domain Perusahaan (CNAME)',
        'Laporan Mingguan Email & Priority Support',
      ],
      badge: 'Terbaik',
      highlight: false,
      is_active: true,
      sort_order: 3,
      updated_at: now,
    },
    {
      id: 'plan_enterprise',
      slug: 'enterprise',
      name: 'Enterprise Scale',
      tagline: 'Skala organisasi besar dengan kuota hingga 500 anggota.',
      monthly_price_idr: 999000,
      yearly_price_idr: 9990000,
      max_users: 500,
      storage_quota_mb: 102400,
      features: [
        'Hingga 500 anggota tim aktif',
        'Penyimpanan workspace 100 GB',
        'Custom Domain & Kontrol Kebijakan Penuh',
        'Dedicated Backup & Pemulihan Instan',
      ],
      badge: 'Enterprise',
      highlight: false,
      is_active: true,
      sort_order: 4,
      updated_at: now,
    },
  ];
}

export function countBillableHumanUsers(roomDb: Record<string, any> | undefined | null): number {
  const users = Array.isArray(roomDb?.users) ? roomDb!.users : [];
  return users.filter(
    (u: any) =>
      u &&
      !u.is_bot &&
      u.role !== 'assistant' &&
      u.user_id !== 'user_circle_assistant' &&
      (u.status === 'active' || !u.status)
  ).length;
}

export function checkRoomMemberQuota(
  roomDb: Record<string, any> | undefined | null,
  roomMeta: { plan?: string; max_users?: number } | undefined | null,
  additionalCount = 1
): {
  allowed: boolean;
  current_users: number;
  max_users: number;
  remaining: number;
  plan: string;
} {
  const current = countBillableHumanUsers(roomDb);
  const plan = String(roomMeta?.plan || 'free').toLowerCase();
  const rawMax = Number(roomMeta?.max_users);
  const maxUsers =
    Number.isFinite(rawMax) && rawMax >= 1 ? Math.round(rawMax) : FREE_PLAN_MAX_USERS;
  const remaining = Math.max(0, maxUsers - current);
  return {
    allowed: current + Math.max(0, additionalCount) <= maxUsers,
    current_users: current,
    max_users: maxUsers,
    remaining,
    plan,
  };
}

export class SaasBillingManager {
  private readonly plansFile: string;
  private readonly billingFile: string;
  private plans: SaasPlan[] = [];
  private gatewayConfig: PlatformPaymentGatewayConfig;
  private transactions: SubscriptionTransaction[] = [];

  constructor(baseDir: string) {
    this.plansFile = path.join(baseDir, '.circlespace_plans.json');
    this.billingFile = path.join(baseDir, '.circlespace_billing.json');
    this.gatewayConfig = {
      provider: process.env.MIDTRANS_SERVER_KEY
        ? 'midtrans'
        : process.env.XENDIT_SECRET_KEY
        ? 'xendit'
        : 'local_sandbox',
      environment: process.env.NODE_ENV === 'production' && (process.env.MIDTRANS_SERVER_KEY || process.env.XENDIT_SECRET_KEY)
        ? 'production'
        : 'sandbox',
      merchant_name: 'CIRCLESPACE',
      enabled_methods: ['qris', 'bank_transfer', 'ewallet'],
      auto_settle_sandbox: true,
      updated_at: new Date().toISOString(),
    };
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.plansFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.plansFile, 'utf-8'));
        if (Array.isArray(parsed?.plans) && parsed.plans.length > 0) {
          this.plans = parsed.plans;
        }
      }
    } catch {}
    if (this.plans.length === 0) {
      this.plans = buildDefaultSaasPlans();
      this.savePlansSync();
    }

    try {
      if (fs.existsSync(this.billingFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.billingFile, 'utf-8'));
        if (parsed?.gateway && typeof parsed.gateway === 'object') {
          this.gatewayConfig = { ...this.gatewayConfig, ...parsed.gateway };
        }
        if (Array.isArray(parsed?.transactions)) {
          this.transactions = parsed.transactions;
        }
      }
    } catch {}
  }

  private savePlansSync() {
    try {
      const tmp = `${this.plansFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ updated_at: new Date().toISOString(), plans: this.plans }, null, 2),
        'utf-8'
      );
      fs.renameSync(tmp, this.plansFile);
    } catch (err) {
      console.warn('Failed saving SaaS plans:', err);
    }
  }

  private saveBillingSync() {
    try {
      const tmp = `${this.billingFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            updated_at: new Date().toISOString(),
            gateway: this.gatewayConfig,
            transactions: this.transactions,
          },
          null,
          2
        ),
        'utf-8'
      );
      fs.renameSync(tmp, this.billingFile);
    } catch (err) {
      console.warn('Failed saving SaaS billing ledger:', err);
    }
  }

  public listPlans(includeInactive = false): SaasPlan[] {
    return [...this.plans]
      .filter((p) => includeInactive || p.is_active)
      .sort((a, b) => Number(a.sort_order || 99) - Number(b.sort_order || 99));
  }

  public getPlan(idOrSlug: string): SaasPlan | undefined {
    const clean = String(idOrSlug || '').toLowerCase().trim();
    return this.plans.find(
      (p) => p.id.toLowerCase() === clean || p.slug.toLowerCase() === clean
    );
  }

  public createPlan(input: Partial<SaasPlan>): { ok: boolean; plan?: SaasPlan; detail?: string } {
    const name = String(input.name || '').trim();
    const rawSlug = String(input.slug || name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!name || !rawSlug) {
      return { ok: false, detail: 'Nama paket dan slug wajib diisi.' };
    }
    if (this.plans.some((p) => p.slug.toLowerCase() === rawSlug)) {
      return { ok: false, detail: `Slug paket "${rawSlug}" sudah digunakan.` };
    }
    const maxUsers = Math.max(1, Math.min(100000, Math.round(Number(input.max_users || 5))));
    const storageMb = Math.max(50, Math.min(1048576, Math.round(Number(input.storage_quota_mb || 512))));
    const monthly = Math.max(0, Math.round(Number(input.monthly_price_idr || 0)));
    const yearly =
      input.yearly_price_idr !== undefined
        ? Math.max(0, Math.round(Number(input.yearly_price_idr)))
        : monthly * 10;

    const features = Array.isArray(input.features)
      ? input.features.map((f) => String(f).trim()).filter(Boolean)
      : [`Maksimal ${maxUsers} anggota aktif`, `Penyimpanan ${storageMb} MB`];

    const plan: SaasPlan = {
      id: `plan_${rawSlug}_${Date.now().toString(36)}`,
      slug: rawSlug,
      name,
      tagline: String(input.tagline || '').trim() || `Kuota hingga ${maxUsers} anggota tim.`,
      monthly_price_idr: monthly,
      yearly_price_idr: yearly,
      max_users: maxUsers,
      storage_quota_mb: storageMb,
      features,
      badge: input.badge ? String(input.badge).trim() : undefined,
      highlight: Boolean(input.highlight),
      is_active: input.is_active !== false,
      sort_order: Number(input.sort_order || this.plans.length + 1),
      updated_at: new Date().toISOString(),
    };
    this.plans.push(plan);
    this.savePlansSync();
    return { ok: true, plan };
  }

  public updatePlan(id: string, patch: Partial<SaasPlan>): { ok: boolean; plan?: SaasPlan; detail?: string } {
    const idx = this.plans.findIndex((p) => p.id === id || p.slug === id);
    if (idx === -1) return { ok: false, detail: 'Paket tidak ditemukan.' };
    const curr = this.plans[idx];

    const nextMaxUsers =
      patch.max_users !== undefined
        ? Math.max(1, Math.min(100000, Math.round(Number(patch.max_users))))
        : curr.max_users;
    const nextStorageMb =
      patch.storage_quota_mb !== undefined
        ? Math.max(50, Math.min(1048576, Math.round(Number(patch.storage_quota_mb))))
        : curr.storage_quota_mb;
    const nextMonthly =
      patch.monthly_price_idr !== undefined
        ? Math.max(0, Math.round(Number(patch.monthly_price_idr)))
        : curr.monthly_price_idr;
    const nextYearly =
      patch.yearly_price_idr !== undefined
        ? Math.max(0, Math.round(Number(patch.yearly_price_idr)))
        : curr.yearly_price_idr;

    const updated: SaasPlan = {
      ...curr,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : curr.name,
      tagline: typeof patch.tagline === 'string' ? patch.tagline.trim() : curr.tagline,
      monthly_price_idr: nextMonthly,
      yearly_price_idr: nextYearly,
      max_users: nextMaxUsers,
      storage_quota_mb: nextStorageMb,
      features: Array.isArray(patch.features)
        ? patch.features.map((f) => String(f).trim()).filter(Boolean)
        : curr.features,
      badge: patch.badge !== undefined ? (String(patch.badge || '').trim() || undefined) : curr.badge,
      highlight: patch.highlight !== undefined ? Boolean(patch.highlight) : curr.highlight,
      is_active: patch.is_active !== undefined ? Boolean(patch.is_active) : curr.is_active,
      sort_order: patch.sort_order !== undefined ? Number(patch.sort_order) : curr.sort_order,
      updated_at: new Date().toISOString(),
    };
    this.plans[idx] = updated;
    this.savePlansSync();
    return { ok: true, plan: updated };
  }

  public deletePlan(id: string): { ok: boolean; detail?: string } {
    const target = this.plans.find((p) => p.id === id || p.slug === id);
    if (!target) return { ok: false, detail: 'Paket tidak ditemukan.' };
    if (target.slug === 'free') {
      return { ok: false, detail: 'Paket Free dasar tidak dapat dihapus (dapat diedit kuotanya).' };
    }
    this.plans = this.plans.filter((p) => p.id !== target.id);
    this.savePlansSync();
    return { ok: true };
  }

  public getGatewayConfig(): PlatformPaymentGatewayConfig {
    return {
      ...this.gatewayConfig,
      midtrans_server_key_configured: Boolean(process.env.MIDTRANS_SERVER_KEY),
      midtrans_client_key_configured: Boolean(process.env.MIDTRANS_CLIENT_KEY),
      xendit_key_configured: Boolean(process.env.XENDIT_SECRET_KEY),
    };
  }

  public updateGatewayConfig(patch: Partial<PlatformPaymentGatewayConfig>): PlatformPaymentGatewayConfig {
    if (patch.provider && ['local_sandbox', 'midtrans', 'xendit'].includes(patch.provider)) {
      this.gatewayConfig.provider = patch.provider;
    }
    if (patch.environment && ['sandbox', 'production'].includes(patch.environment)) {
      this.gatewayConfig.environment = patch.environment;
    }
    if (typeof patch.merchant_name === 'string' && patch.merchant_name.trim()) {
      this.gatewayConfig.merchant_name = patch.merchant_name.trim().slice(0, 60);
    }
    if (Array.isArray(patch.enabled_methods)) {
      this.gatewayConfig.enabled_methods = patch.enabled_methods.map((m) => String(m));
    }
    if (patch.auto_settle_sandbox !== undefined) {
      this.gatewayConfig.auto_settle_sandbox = Boolean(patch.auto_settle_sandbox);
    }
    this.gatewayConfig.updated_at = new Date().toISOString();
    this.saveBillingSync();
    return this.getGatewayConfig();
  }

  public listTransactions(roomId?: string): SubscriptionTransaction[] {
    const list = roomId
      ? this.transactions.filter((t) => t.room_id === roomId)
      : this.transactions;
    return [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }

  public getTransactionByOrderId(orderId: string): SubscriptionTransaction | undefined {
    return this.transactions.find((t) => t.order_id === orderId || t.id === orderId);
  }

  public async createSubscriptionCheckout(params: {
    roomId: string;
    roomName: string;
    plan: SaasPlan;
    billingCycle: 'monthly' | 'yearly';
    paymentMethod: 'qris' | 'bank_transfer' | 'ewallet';
    paymentChannel: string;
    buyerEmail: string;
    buyerName: string;
  }): Promise<SubscriptionTransaction> {
    const now = new Date();
    const amountIdr =
      params.billingCycle === 'yearly' ? params.plan.yearly_price_idr : params.plan.monthly_price_idr;
    const digits = String(Date.now()).slice(-8);
    const randSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const orderId = `CS-SUB-${params.roomId.toUpperCase().slice(0, 8)}-${digits.slice(-4)}-${randSuffix}`;
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const provider = this.gatewayConfig.provider;
    let snapToken: string | null = null;
    let redirectUrl: string | null = null;

    // Live Midtrans Snap request when server key is configured and provider is midtrans
    const midtransKey = String(process.env.MIDTRANS_SERVER_KEY || '').trim();
    if (amountIdr > 0 && provider === 'midtrans' && midtransKey) {
      try {
        const endpoint =
          this.gatewayConfig.environment === 'production'
            ? 'https://app.midtrans.com/snap/v1/transactions'
            : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
        const authHeader = `Basic ${Buffer.from(`${midtransKey}:`).toString('base64')}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transaction_details: { order_id: orderId, gross_amount: amountIdr },
            customer_details: {
              first_name: params.buyerName || 'Workspace Admin',
              email: params.buyerEmail || 'admin@circlespace.app',
            },
            item_details: [
              {
                id: params.plan.id,
                price: amountIdr,
                quantity: 1,
                name: `CIRCLESPACE ${params.plan.name} (${params.billingCycle})`.slice(0, 50),
              },
            ],
          }),
        });
        if (resp.ok) {
          const data: any = await resp.json();
          snapToken = data?.token || null;
          redirectUrl = data?.redirect_url || null;
        }
      } catch (err) {
        console.warn('Midtrans live checkout fallback to local instruction:', err);
      }
    }

    // Live Xendit Invoice request when secret key is configured and provider is xendit
    const xenditKey = String(process.env.XENDIT_SECRET_KEY || '').trim();
    if (amountIdr > 0 && provider === 'xendit' && xenditKey) {
      try {
        const authHeader = `Basic ${Buffer.from(`${xenditKey}:`).toString('base64')}`;
        const resp = await fetch('https://api.xendit.co/v2/invoices', {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            external_id: orderId,
            amount: amountIdr,
            payer_email: params.buyerEmail || 'admin@circlespace.app',
            description: `Langganan CIRCLESPACE - ${params.plan.name} (${params.billingCycle})`,
            currency: 'IDR',
          }),
        });
        if (resp.ok) {
          const data: any = await resp.json();
          redirectUrl = data?.invoice_url || null;
          snapToken = data?.id || null;
        }
      } catch (err) {
        console.warn('Xendit live invoice fallback to local instruction:', err);
      }
    }

    const bankPrefixes: Record<string, string> = {
      BCA: '39010',
      Mandiri: '88708',
      BNI: '82770',
      BRI: '26215',
    };

    let paymentInstruction: SubscriptionTransaction['payment_instruction'];
    if (params.paymentMethod === 'qris') {
      paymentInstruction = {
        reference_code: `QRIS-${orderId}`,
        qris_payload: `00020101021226620014ID.CO.QRIS.WWW011893600914000${digits}520459995303360540${amountIdr}5802ID5911CIRCLESPACE6007JAKARTA62180514${orderId}`,
        snap_token: snapToken,
        redirect_url: redirectUrl,
        expires_at: expiresAt,
        instruction:
          'Pindai kode QRIS dinamis menggunakan mobile banking atau e-wallet (BCA Mobile, Livin, GoPay, OVO, DANA, ShopeePay).',
      };
    } else if (params.paymentMethod === 'bank_transfer') {
      const bank = bankPrefixes[params.paymentChannel] ? params.paymentChannel : 'BCA';
      paymentInstruction = {
        reference_code: `VA-${bank}-${digits}`,
        va_number: `${bankPrefixes[bank]}${digits}`,
        account_name: `CIRCLESPACE · ${params.roomName.toUpperCase().slice(0, 24)}`,
        snap_token: snapToken,
        redirect_url: redirectUrl,
        expires_at: expiresAt,
        instruction: `Transfer sesuai nominal ke Virtual Account ${bank}. Paket aktif otomatis setelah verifikasi pembayaran.`,
      };
    } else {
      const wallet = ['GoPay', 'OVO', 'DANA', 'ShopeePay'].includes(params.paymentChannel)
        ? params.paymentChannel
        : 'GoPay';
      paymentInstruction = {
        reference_code: `${wallet.toUpperCase()}-${digits}`,
        wallet_code: `0812-9000-${digits.slice(-4)}`,
        snap_token: snapToken,
        redirect_url: redirectUrl,
        expires_at: expiresAt,
        instruction: `Selesaikan pembayaran instan melalui aplikasi ${wallet} atau konfirmasi melalui simulasi sandbox.`,
      };
    }

    const isFreeSwitch = amountIdr <= 0;
    const tx: SubscriptionTransaction = {
      id: `subtx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      order_id: orderId,
      room_id: params.roomId,
      room_name: params.roomName,
      plan_id: params.plan.id,
      plan_slug: params.plan.slug,
      plan_name: params.plan.name,
      billing_cycle: params.billingCycle,
      amount_idr: amountIdr,
      payment_method: params.paymentMethod,
      payment_channel: params.paymentChannel || (params.paymentMethod === 'qris' ? 'QRIS' : 'BCA'),
      provider,
      status: isFreeSwitch ? 'paid' : 'pending',
      initiated_by_email: params.buyerEmail,
      initiated_by_name: params.buyerName,
      payment_instruction: paymentInstruction,
      paid_at: isFreeSwitch ? now.toISOString() : null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };

    this.transactions.unshift(tx);
    this.saveBillingSync();
    return tx;
  }

  public markTransactionPaid(orderId: string): SubscriptionTransaction | null {
    const tx = this.getTransactionByOrderId(orderId);
    if (!tx) return null;
    if (tx.status !== 'paid') {
      tx.status = 'paid';
      tx.paid_at = new Date().toISOString();
      tx.updated_at = new Date().toISOString();
      this.saveBillingSync();
    }
    return tx;
  }

  public verifyMidtransSignature(payload: {
    order_id?: string;
    status_code?: string;
    gross_amount?: string | number;
    signature_key?: string;
  }): boolean {
    const serverKey = String(process.env.MIDTRANS_SERVER_KEY || '').trim();
    if (!serverKey) return false;
    const raw = `${payload.order_id || ''}${payload.status_code || ''}${payload.gross_amount || ''}${serverKey}`;
    const expected = crypto.createHash('sha512').update(raw).digest('hex');
    const actual = String(payload.signature_key || '').toLowerCase();
    return Boolean(actual && actual.length === expected.length && crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected)));
  }
}

export async function sendWorkspaceInvitationEmail(params: {
  toEmail: string;
  workspaceName: string;
  inviterName: string;
  roleLabel: string;
  department?: string;
  note?: string;
  inviteUrl: string;
  inviteCode?: string;
  gmailAccessToken?: string;
}): Promise<{ delivered: boolean; provider: string; error?: string }> {
  const safeWs = params.workspaceName || 'CIRCLESPACE';
  const subject = `[${safeWs}] Undangan Bergabung ke Workspace CIRCLESPACE`;
  const htmlBody = `
    <div style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;color:#0f172a;">
      <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:#ffe4e6;color:#e11d48;font-size:11px;font-weight:700;letter-spacing:0.6px;margin-bottom:14px;">UNDANGAN WORKSPACE CIRCLESPACE</div>
      <h2 style="margin:0 0 10px 0;font-size:21px;color:#0f172a;">Anda diundang ke ${safeWs}</h2>
      <p style="margin:0 0 16px 0;font-size:14px;color:#475569;line-height:1.6;">
        <b>${params.inviterName}</b> mengundang Anda untuk bergabung ke workspace <b>${safeWs}</b> di <b>CIRCLESPACE</b> sebagai <b>${params.roleLabel}</b>${params.department ? ` (Divisi: <b>${params.department}</b>)` : ''}.
      </p>
      ${params.note ? `<div style="margin:0 0 16px 0;padding:12px 14px;border-left:3px solid #FF5364;background:#fff1f2;border-radius:8px;font-size:13px;color:#334155;">"${params.note}"</div>` : ''}
      <div style="margin:22px 0;text-align:center;">
        <a href="${params.inviteUrl}" style="display:inline-block;padding:12px 26px;border-radius:12px;background:#FF5364;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">Terima Undangan & Masuk</a>
      </div>
      <p style="margin:0 0 8px 0;font-size:12px;color:#64748b;word-break:break-all;">
        Atau buka tautan langsung: <a href="${params.inviteUrl}" style="color:#2563eb;">${params.inviteUrl}</a>
      </p>
      ${params.inviteCode ? `<p style="margin:8px 0 0 0;font-size:12px;color:#64748b;">Kode Room Cadangan: <b>${params.inviteCode}</b></p>` : ''}
    </div>
  `;

  // 1. Send via user's Gmail API OAuth token if provided
  if (params.gmailAccessToken && params.gmailAccessToken.trim()) {
    try {
      const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf-8').toString('base64')}?=`;
      const mimeMessage = [
        `To: ${params.toEmail}`,
        `Subject: ${encodedSubject}`,
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        '',
        htmlBody,
      ].join('\r\n');
      const raw = Buffer.from(mimeMessage, 'utf-8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.gmailAccessToken.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      });
      if (resp.ok) {
        return { delivered: true, provider: 'gmail_oauth' };
      }
    } catch (err: any) {
      console.warn('Gmail invitation send warning:', err?.message);
    }
  }

  // 2. Resend API
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const fromAddr = String(process.env.SMTP_FROM || 'CIRCLESPACE <onboarding@resend.dev>').trim();
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromAddr, to: [params.toEmail], subject, html: htmlBody }),
      });
      if (resp.ok) {
        return { delivered: true, provider: 'resend' };
      }
    } catch (err: any) {
      console.warn('Resend invitation send warning:', err?.message);
    }
  }

  // 3. Nodemailer SMTP
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  if (smtpUser && smtpPass) {
    try {
      const smtpHost = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const smtpSecure = String(process.env.SMTP_SECURE || 'true').toLowerCase() !== 'false' && smtpPort === 465;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: String(process.env.SMTP_FROM || `"${safeWs}" <${smtpUser}>`),
        to: params.toEmail,
        subject,
        html: htmlBody,
      });
      return { delivered: true, provider: 'smtp' };
    } catch (err: any) {
      console.warn('SMTP invitation send warning:', err?.message);
    }
  }

  return { delivered: false, provider: 'link_only' };
}
