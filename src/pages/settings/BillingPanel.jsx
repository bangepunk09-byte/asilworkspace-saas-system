import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Crown,
  Users,
  HardDrive,
  CheckCircle2,
  QrCode,
  Building2,
  Wallet,
  Receipt,
  Copy,
  Check,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useApp } from "../../context/AppContext";
import { api, errMsg } from "../../lib/api";
import { getActiveRoomId, roomStorageKey } from "../../lib/roomContext";
import { syncWorkspaceBillingToFirestore } from "../../lib/firestoreBackup";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";

const DEFAULT_PLANS_FALLBACK = [
  {
    id: "plan_free",
    slug: "free",
    name: "Free Starter",
    tagline: "Gratis selamanya untuk tim kecil hingga 5 anggota.",
    monthly_price_idr: 0,
    yearly_price_idr: 0,
    max_users: 5,
    storage_quota_mb: 512,
    features: [
      "Maksimal 5 anggota tim aktif",
      "Chat, Grup Divisi, Beranda & Kanban Tugas",
      "Sinkronisasi Google Calendar & Google Drive",
      "Penyimpanan workspace 512 MB",
    ],
    badge: "Gratis",
    highlight: false,
    is_active: true,
    sort_order: 1,
  },
  {
    id: "plan_growth",
    slug: "growth",
    name: "Growth Team",
    tagline: "Untuk tim berkembang yang membutuhkan kuota hingga 25 anggota.",
    monthly_price_idr: 149000,
    yearly_price_idr: 1490000,
    max_users: 25,
    storage_quota_mb: 5120,
    features: [
      "Hingga 25 anggota tim aktif",
      "Penyimpanan workspace 5 GB",
      "Undangan Email & Google Workspace Sync penuh",
      "Auto Backup harian & Log Audit lengkap",
    ],
    badge: "Populer",
    highlight: true,
    is_active: true,
    sort_order: 2,
  },
  {
    id: "plan_business",
    slug: "business",
    name: "Business Pro",
    tagline: "Untuk perusahaan menengah hingga 100 karyawan aktif.",
    monthly_price_idr: 399000,
    yearly_price_idr: 3990000,
    max_users: 100,
    storage_quota_mb: 20480,
    features: [
      "Hingga 100 anggota tim aktif",
      "Penyimpanan workspace 20 GB",
      "Custom Domain Perusahaan (CNAME)",
      "Laporan Mingguan Email & Priority Support",
    ],
    badge: "Terbaik",
    highlight: false,
    is_active: true,
    sort_order: 3,
  },
  {
    id: "plan_enterprise",
    slug: "enterprise",
    name: "Enterprise Scale",
    tagline: "Skala organisasi besar dengan kuota hingga 500 anggota.",
    monthly_price_idr: 999000,
    yearly_price_idr: 9990000,
    max_users: 500,
    storage_quota_mb: 102400,
    features: [
      "Hingga 500 anggota tim aktif",
      "Penyimpanan workspace 100 GB",
      "Custom Domain & Kontrol Kebijakan Penuh",
      "Dedicated Backup & Pemulihan Instan",
    ],
    badge: "Enterprise",
    highlight: false,
    is_active: true,
    sort_order: 4,
  },
];

let BILLING_CACHE_ROOM_ID = null;
let BILLING_PLANS_CACHE = null;
let BILLING_STATUS_CACHE = null;
let BILLING_PREFETCH_INFLIGHT = null;

function ensureBillingCaches(roomId = getActiveRoomId()) {
  const rid = String(roomId || getActiveRoomId());
  if (BILLING_CACHE_ROOM_ID === rid && (BILLING_PLANS_CACHE || BILLING_STATUS_CACHE)) {
    return rid;
  }
  BILLING_CACHE_ROOM_ID = rid;
  BILLING_PLANS_CACHE = null;
  BILLING_STATUS_CACHE = null;
  try {
    const pRaw = localStorage.getItem(roomStorageKey("circle_billing_plans_v1", rid));
    if (pRaw) {
      const parsed = JSON.parse(pRaw);
      if (Array.isArray(parsed) && parsed.length > 0) BILLING_PLANS_CACHE = parsed;
    }
    const sRaw = localStorage.getItem(roomStorageKey("circle_billing_status_v1", rid));
    if (sRaw) {
      const parsed = JSON.parse(sRaw);
      if (parsed && typeof parsed === "object") BILLING_STATUS_CACHE = parsed;
    }
  } catch {}
  return rid;
}

function saveBillingCaches(statusObj, plansList, roomId = getActiveRoomId()) {
  const rid = String(roomId || getActiveRoomId());
  BILLING_CACHE_ROOM_ID = rid;
  if (Array.isArray(plansList) && plansList.length > 0) {
    BILLING_PLANS_CACHE = plansList;
    try {
      localStorage.setItem(roomStorageKey("circle_billing_plans_v1", rid), JSON.stringify(plansList));
    } catch {}
  }
  if (statusObj && typeof statusObj === "object") {
    BILLING_STATUS_CACHE = statusObj;
    try {
      localStorage.setItem(roomStorageKey("circle_billing_status_v1", rid), JSON.stringify(statusObj));
    } catch {}
  }
}

export async function prefetchBillingData(roomId = getActiveRoomId()) {
  ensureBillingCaches(roomId);
  if (BILLING_PREFETCH_INFLIGHT) return BILLING_PREFETCH_INFLIGHT;
  BILLING_PREFETCH_INFLIGHT = (async () => {
    try {
      const res = await api.get("/billing/status");
      const statusData = res?.data || null;
      const plansList = Array.isArray(statusData?.plans) ? statusData.plans : null;
      saveBillingCaches(statusData, plansList, roomId);
      if (!plansList) {
        const pRes = await api.get("/billing/plans").catch(() => null);
        if (Array.isArray(pRes?.data?.plans)) {
          saveBillingCaches(statusData, pRes.data.plans, roomId);
        }
      }
      return { statusData, plans: BILLING_PLANS_CACHE || DEFAULT_PLANS_FALLBACK };
    } catch {
      return null;
    } finally {
      BILLING_PREFETCH_INFLIGHT = null;
    }
  })();
  return BILLING_PREFETCH_INFLIGHT;
}

function formatIdr(amount) {
  const n = Number(amount || 0);
  if (n <= 0) return "Gratis";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n);
}

function formatStorageMb(mb) {
  const v = Number(mb || 0);
  if (v >= 1024) {
    const gb = v / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${Math.round(v)} MB`;
}

// Deterministic 21x21 QR-style SVG matrix seeded from payload string
function QrMatrixSvg({ payload = "CIRCLESPACE-QRIS" }) {
  const cells = useMemo(() => {
    const size = 21;
    const str = String(payload || "CIRCLESPACE-QRIS");
    let seed = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      seed ^= str.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    const isFinder = (r, c, fr, fc) => {
      const dr = r - fr;
      const dc = c - fc;
      if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return null;
      if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
      if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
      return false;
    };
    const out = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const f1 = isFinder(r, c, 0, 0);
        const f2 = isFinder(r, c, 0, size - 7);
        const f3 = isFinder(r, c, size - 7, 0);
        let filled = false;
        if (f1 !== null) filled = f1;
        else if (f2 !== null) filled = f2;
        else if (f3 !== null) filled = f3;
        else if ((r === 6 || c === 6) && (r + c) % 2 === 0) filled = true;
        else {
          const idx = r * size + c;
          const h = (Math.imul(seed ^ (idx * 7919), 2654435761) >>> 0) % 100;
          filled = h < 48;
        }
        if (filled) out.push({ r, c });
      }
    }
    return out;
  }, [payload]);

  return (
    <svg
      viewBox="0 0 21 21"
      className="h-44 w-44 rounded-xl border bg-white p-2.5 shadow-xs"
      role="img"
      aria-label="Kode QRIS Pembayaran"
    >
      <rect width="21" height="21" fill="#FFFFFF" />
      {cells.map((pt) => (
        <rect key={`${pt.r}_${pt.c}`} x={pt.c} y={pt.r} width="1" height="1" fill="#111827" />
      ))}
    </svg>
  );
}

const VA_CHANNELS = ["BCA", "Mandiri", "BNI", "BRI", "Permata"];
const EWALLET_CHANNELS = ["GoPay", "OVO", "DANA", "ShopeePay"];

export default function BillingPanel() {
  const { activeRoomId, reloadWs, isAdmin, users, ws, subscribe } = useApp();
  ensureBillingCaches(activeRoomId);

  const [plans, setPlans] = useState(() => BILLING_PLANS_CACHE || DEFAULT_PLANS_FALLBACK);
  const [statusData, setStatusData] = useState(() => BILLING_STATUS_CACHE);
  const [refreshing, setRefreshing] = useState(false);
  const [billingCycle, setBillingCycle] = useState("monthly");

  // Checkout Modal State
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("qris");
  const [paymentChannel, setPaymentChannel] = useState("QRIS");
  const [activeTx, setActiveTx] = useState(null);
  const [busyCheckout, setBusyCheckout] = useState(false);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  const loadBilling = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await api.get("/billing/status");
        const nextStatus = res?.data;
        if (nextStatus) {
          setStatusData(nextStatus);
          const nextPlans = Array.isArray(nextStatus.plans) ? nextStatus.plans : null;
          if (nextPlans && nextPlans.length > 0) {
            setPlans(nextPlans);
          }
          saveBillingCaches(nextStatus, nextPlans, activeRoomId);
          if (!nextPlans) {
            const plansRes = await api.get("/billing/plans").catch(() => null);
            if (Array.isArray(plansRes?.data?.plans)) {
              setPlans(plansRes.data.plans);
              saveBillingCaches(nextStatus, plansRes.data.plans, activeRoomId);
            }
          }
        }
      } catch (err) {
        if (!silent) {
          toast.error(errMsg(err, "Gagal memuat informasi langganan & kuota."));
        }
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [activeRoomId]
  );

  useEffect(() => {
    ensureBillingCaches(activeRoomId);
    if (BILLING_PLANS_CACHE) setPlans(BILLING_PLANS_CACHE);
    if (BILLING_STATUS_CACHE) setStatusData(BILLING_STATUS_CACHE);
    // Silent SWR refresh on mount if cache already present, otherwise fetch immediately without blocking render
    void loadBilling({ silent: Boolean(BILLING_STATUS_CACHE) });
  }, [loadBilling, activeRoomId]);

  useEffect(() => {
    if (typeof subscribe !== "function") return undefined;
    return subscribe((evt) => {
      if (evt?.type === "billing:updated" || evt?.type === "workspace:updated") {
        void loadBilling({ silent: true });
      }
    });
  }, [subscribe, loadBilling]);

  const copyText = (value, labelKey) => {
    if (!value) return;
    navigator.clipboard
      ?.writeText(String(value))
      .then(() => {
        setCopiedKey(labelKey);
        toast.success("Disalin ke clipboard!");
        setTimeout(() => setCopiedKey(""), 2000);
      })
      .catch(() => toast.info(String(value)));
  };

  const openCheckoutForPlan = (plan) => {
    setSelectedPlan(plan);
    setActiveTx(null);
    setPaymentMethod("qris");
    setPaymentChannel("QRIS");
  };

  const handleMethodChange = (nextMethod) => {
    setPaymentMethod(nextMethod);
    if (nextMethod === "qris") setPaymentChannel("QRIS");
    else if (nextMethod === "bank_transfer") setPaymentChannel(VA_CHANNELS[0]);
    else if (nextMethod === "ewallet") setPaymentChannel(EWALLET_CHANNELS[0]);
  };

  const handleCreateCheckout = async () => {
    if (!selectedPlan) return;
    setBusyCheckout(true);
    try {
      const { data } = await api.post("/billing/checkout", {
        plan_id: selectedPlan.id || selectedPlan.slug,
        billing_cycle: billingCycle,
        payment_method: paymentMethod,
        payment_channel: paymentChannel,
      });
      const tx = data?.transaction;
      if (tx) {
        setActiveTx(tx);
        if (tx.status === "paid") {
          toast.success(`Paket berhasil diubah ke ${selectedPlan.name}!`);
          await Promise.all([loadBilling({ silent: true }), reloadWs?.()]);
        } else {
          toast.success("Instruksi pembayaran lokal berhasil dibuat.");
          void loadBilling({ silent: true });
        }
      }
    } catch (err) {
      toast.error(errMsg(err, "Gagal membuat transaksi pembayaran"));
    } finally {
      setBusyCheckout(false);
    }
  };

  const handleConfirmSandboxPayment = async (orderId) => {
    if (!orderId) return;
    setBusyConfirm(true);
    try {
      const { data } = await api.post(`/billing/transactions/${encodeURIComponent(orderId)}/confirm`);
      if (data?.transaction) setActiveTx(data.transaction);
      if (data?.room) {
        void syncWorkspaceBillingToFirestore(data.room);
      }
      toast.success("Pembayaran berhasil dikonfirmasi! Kuota anggota workspace langsung aktif.");
      await Promise.all([loadBilling({ silent: true }), reloadWs?.()]);
      setSelectedPlan(null);
      setActiveTx(null);
    } catch (err) {
      toast.error(errMsg(err, "Gagal mengonfirmasi pembayaran"));
    } finally {
      setBusyConfirm(false);
    }
  };

  // Instant 0ms fallback count from AppContext users & ws before first network response
  const instantHumanUsersCount = useMemo(() => {
    return (users || []).filter(
      (u) =>
        u &&
        !u.is_bot &&
        u.role !== "assistant" &&
        u.user_id !== "user_circle_assistant" &&
        (u.status === "active" || !u.status)
    ).length;
  }, [users]);

  const usersUsed = statusData ? Number(statusData.users_used || 0) : instantHumanUsersCount;
  const maxUsers = Number(statusData?.max_users || ws?.max_users || 5);
  const userPct = Math.min(100, Math.round((usersUsed / Math.max(1, maxUsers)) * 100));
  const isAtLimit = usersUsed >= maxUsers;

  const storageUsedMb = Number(statusData?.storage_used_mb || 0);
  const storageQuotaMb = Number(statusData?.storage_quota_mb || ws?.storage_quota_mb || 512);
  const storagePct = Math.min(100, Math.round((storageUsedMb / Math.max(1, storageQuotaMb)) * 100));

  const currentPlanSlug = String(
    statusData?.plan_slug || statusData?.plan?.slug || ws?.plan || "free"
  ).toLowerCase();
  const activePlanObj =
    statusData?.plan ||
    plans.find((p) => String(p.slug || "").toLowerCase() === currentPlanSlug) ||
    plans[0];
  const gateway = statusData?.gateway || {};
  const enabledMethods =
    Array.isArray(gateway.enabled_methods) && gateway.enabled_methods.length > 0
      ? gateway.enabled_methods
      : ["qris", "bank_transfer", "ewallet"];
  const transactions = Array.isArray(statusData?.transactions) ? statusData.transactions : [];

  return (
    <div className="space-y-5 animate-crossfade" data-testid="billing-panel">
      {/* 1. Ringkasan Paket & Kuota Aktif */}
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-soft-red text-brand">
              <Crown size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-ink">
                  Paket {activePlanObj?.name || "Free Starter"}
                </h3>
                <span className="rounded-lg bg-surface2 px-2 py-0.5 text-[11px] font-bold text-ink">
                  {currentPlanSlug === "free"
                    ? "Gratis (Maks. 5 Anggota)"
                    : `Aktif · ${statusData?.billing_cycle === "yearly" ? "Tahunan" : "Bulanan"}`}
                </span>
              </div>
              <p className="mt-1 text-xs text-sub">
                {activePlanObj?.tagline ||
                  "Gratis selamanya hingga 5 anggota tim. Upgrade kapan saja untuk menambah kuota."}
              </p>
              {statusData?.subscription_expires_at && currentPlanSlug !== "free" && (
                <p className="mt-1 text-[11px] text-sub tabular-nums">
                  Berlaku hingga:{" "}
                  <strong className="text-ink">
                    {new Date(statusData.subscription_expires_at).toLocaleDateString("id-ID", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </strong>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => loadBilling({ silent: false })}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border bg-surface2 px-3 text-xs font-semibold text-ink hover:border-brand cursor-pointer disabled:opacity-50"
            data-testid="billing-refresh-btn"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            <span>Segarkan</span>
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {/* Kuota Anggota */}
          <div className="rounded-2xl border bg-surface2/50 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-bold text-ink">
                <Users size={14} className="text-brand" />
                Kuota Anggota Aktif
              </span>
              <span className="font-bold tabular-nums text-ink" data-testid="billing-seat-usage">
                {usersUsed} / {maxUsers} anggota
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-surface border">
              <div
                className={`h-full transition-all duration-300 ${
                  isAtLimit ? "bg-rose-500" : userPct >= 80 ? "bg-amber-500" : "bg-emerald-500"
                }`}
                style={{ width: `${Math.max(4, userPct)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-sub tabular-nums">
              {isAtLimit
                ? "Kuota anggota penuh. Upgrade ke paket lebih tinggi untuk mengundang atau menyetujui anggota baru."
                : `Tersisa ${Math.max(0, maxUsers - usersUsed)} slot anggota yang masih dapat diundang.`}
            </p>
          </div>

          {/* Kuota Penyimpanan */}
          <div className="rounded-2xl border bg-surface2/50 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-bold text-ink">
                <HardDrive size={14} className="text-sky-600" />
                Penyimpanan Workspace
              </span>
              <span className="font-bold tabular-nums text-ink">
                {storageUsedMb.toFixed(1)} MB / {formatStorageMb(storageQuotaMb)}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-surface border">
              <div
                className="h-full bg-sky-500 transition-all duration-300"
                style={{ width: `${Math.max(4, storagePct)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-sub">
              Meliputi file lampiran, media obrolan, aset portal, dan snapshot lokal.
            </p>
          </div>
        </div>

        {isAtLimit && currentPlanSlug === "free" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-soft-yellow p-3.5 text-xs text-amber-950 dark:border-amber-900/50 dark:text-amber-100">
            <div className="flex items-center gap-2.5">
              <AlertTriangle size={16} className="shrink-0 text-amber-600" />
              <span>
                Batas <b>5 anggota gratis</b> telah tercapai. Pilih paket berbayar di bawah untuk membuka kuota hingga 25–500 anggota.
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 2. Pilihan Paket Langganan Dinamis */}
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-base font-extrabold text-ink">Pilihan Paket CIRCLESPACE</h3>
            <p className="text-xs text-sub mt-0.5">
              Pembayaran lokal cepat melalui QRIS, Virtual Account Bank (BCA/Mandiri/BNI/BRI), &amp; E-Wallet.
            </p>
          </div>

          <div className="inline-flex items-center rounded-xl border bg-surface2 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={`rounded-lg px-3 py-1.5 transition-colors cursor-pointer ${
                billingCycle === "monthly" ? "bg-surface text-ink shadow-2xs" : "text-sub hover:text-ink"
              }`}
              data-testid="cycle-monthly-btn"
            >
              Bulanan
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("yearly")}
              className={`rounded-lg px-3 py-1.5 transition-colors cursor-pointer ${
                billingCycle === "yearly" ? "bg-surface text-ink shadow-2xs" : "text-sub hover:text-ink"
              }`}
              data-testid="cycle-yearly-btn"
            >
              Tahunan (Hemat 2 Bln)
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {plans.map((plan) => {
            const isCurrent = String(plan.slug || "").toLowerCase() === currentPlanSlug;
            const price =
              billingCycle === "yearly"
                ? Number(plan.yearly_price_idr || 0)
                : Number(plan.monthly_price_idr || 0);
            const tooSmall = Number(plan.max_users || 5) < usersUsed;
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                  plan.highlight
                    ? "border-brand bg-soft-red/40 shadow-sm"
                    : "bg-surface2/30 hover:border-slate-300 dark:hover:border-slate-700"
                }`}
                data-testid={`plan-card-${plan.slug}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-base font-extrabold text-ink">{plan.name}</h4>
                      <p className="mt-0.5 text-xs text-sub">{plan.tagline}</p>
                    </div>
                    {plan.badge && (
                      <span
                        className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                          plan.highlight ? "bg-brand text-white" : "bg-surface border text-ink"
                        }`}
                      >
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-2xl font-extrabold text-ink">{formatIdr(price)}</span>
                    {price > 0 && (
                      <span className="text-xs text-sub">
                        /{billingCycle === "yearly" ? "tahun" : "bulan"}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold text-ink border-y py-2.5">
                    <span className="flex items-center gap-1 tabular-nums">
                      <Users size={13} className="text-brand" /> Maks. {plan.max_users} anggota
                    </span>
                    <span className="flex items-center gap-1 tabular-nums">
                      <HardDrive size={13} className="text-sky-600" /> {formatStorageMb(plan.storage_quota_mb)}
                    </span>
                  </div>

                  <ul className="mt-3 space-y-2">
                    {(Array.isArray(plan.features) ? plan.features : []).map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-ink">
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 pt-2">
                  <button
                    type="button"
                    disabled={!isAdmin || isCurrent || tooSmall}
                    onClick={() => openCheckoutForPlan(plan)}
                    className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-opacity cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      isCurrent
                        ? "border bg-surface text-sub"
                        : plan.highlight
                        ? "bg-brand text-white shadow-xs hover:opacity-90"
                        : "bg-ink text-surface hover:opacity-90"
                    }`}
                    data-testid={`choose-plan-${plan.slug}`}
                  >
                    {isCurrent ? (
                      <>
                        <Check size={14} /> Paket Aktif Saat Ini
                      </>
                    ) : tooSmall ? (
                      `Minimal ${usersUsed} Anggota`
                    ) : (
                      <>
                        <Sparkles size={14} /> {price === 0 ? "Gunakan Paket Gratis" : `Upgrade ke ${plan.name}`}
                        <ArrowUpRight size={14} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Riwayat Transaksi */}
      <section className="card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Receipt size={16} className="text-brand" />
            <h3 className="text-sm font-extrabold text-ink">Riwayat Transaksi &amp; Tagihan Lokal</h3>
          </div>
          <span className="text-[11px] font-semibold text-sub">
            Gateway: {gateway.provider === "midtrans" ? "Midtrans" : gateway.provider === "xendit" ? "Xendit" : "Gateway Pembayaran Lokal"} ({gateway.environment || "sandbox"})
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="rounded-2xl border border-dashed bg-surface2/40 py-8 text-center text-xs text-sub">
            Belum ada riwayat transaksi langganan untuk workspace ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b text-[11px] font-bold uppercase tracking-wider text-sub">
                  <th className="py-2 pr-3">Order ID</th>
                  <th className="py-2 px-3">Paket</th>
                  <th className="py-2 px-3">Metode</th>
                  <th className="py-2 px-3 text-right">Nominal</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {transactions.map((tx) => (
                  <tr key={tx.order_id} className="hover:bg-surface2/40">
                    <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-ink">{tx.order_id}</td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      {tx.plan_name}{" "}
                      <span className="text-sub">({tx.billing_cycle === "yearly" ? "Tahunan" : "Bulanan"})</span>
                    </td>
                    <td className="py-2.5 px-3 text-sub">{tx.payment_channel || tx.payment_method}</td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums text-ink">{formatIdr(tx.amount_idr)}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          tx.status === "paid"
                            ? "bg-soft-green text-emerald-700"
                            : tx.status === "pending"
                            ? "bg-soft-yellow text-amber-800"
                            : "bg-soft-red text-rose-700"
                        }`}
                      >
                        {tx.status === "paid" ? "Lunas" : tx.status === "pending" ? "Menunggu Bayar" : tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {tx.status === "pending" && (gateway.environment !== "production" || gateway.auto_settle_sandbox) ? (
                        <button
                          type="button"
                          onClick={() => handleConfirmSandboxPayment(tx.order_id)}
                          disabled={busyConfirm}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                        >
                          Konfirmasi Bayar
                        </button>
                      ) : (
                        <span className="text-[11px] text-sub tabular-nums">
                          {tx.paid_at ? new Date(tx.paid_at).toLocaleDateString("id-ID") : "-"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Modal Checkout Gateway Pembayaran Lokal */}
      <Dialog
        open={Boolean(selectedPlan)}
        onOpenChange={(open) => {
          if (!open && !busyCheckout && !busyConfirm) {
            setSelectedPlan(null);
            setActiveTx(null);
          }
        }}
      >
        <DialogContent className="max-w-lg rounded-3xl bg-surface p-6 shadow-xl" data-testid="billing-checkout-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <ShieldCheck size={20} className="text-brand" />
              <span>Checkout Paket {selectedPlan?.name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-sub">
              Pembayaran terverifikasi aman melalui gateway lokal Indonesia ({gateway.merchant_name || "CIRCLESPACE"}).
            </DialogDescription>
          </DialogHeader>

          {selectedPlan && !activeTx && (
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between rounded-2xl border bg-surface2/60 p-4">
                <div>
                  <p className="text-xs font-semibold text-sub">
                    Tagihan ({billingCycle === "yearly" ? "Tahunan" : "Bulanan"})
                  </p>
                  <p className="text-xl font-extrabold tabular-nums text-ink">
                    {formatIdr(billingCycle === "yearly" ? selectedPlan.yearly_price_idr : selectedPlan.monthly_price_idr)}
                  </p>
                </div>
                <div className="text-right text-xs text-sub tabular-nums">
                  <p className="font-bold text-ink">{selectedPlan.max_users} anggota</p>
                  <p>{formatStorageMb(selectedPlan.storage_quota_mb)} storage</p>
                </div>
              </div>

              {(billingCycle === "yearly" ? Number(selectedPlan.yearly_price_idr || 0) : Number(selectedPlan.monthly_price_idr || 0)) > 0 && (
                <>
                  <div>
                    <label className="mb-2 block text-xs font-bold text-ink">Pilih Metode Pembayaran Lokal</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: "qris", label: "QRIS", icon: QrCode },
                        { id: "bank_transfer", label: "Virtual Account", icon: Building2 },
                        { id: "ewallet", label: "E-Wallet", icon: Wallet },
                      ]
                        .filter((m) => enabledMethods.includes(m.id))
                        .map((m) => {
                          const Icon = m.icon;
                          const active = paymentMethod === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => handleMethodChange(m.id)}
                              className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-xs font-bold transition-colors cursor-pointer ${
                                active
                                  ? "border-brand bg-soft-red text-brand"
                                  : "bg-surface hover:bg-surface2 text-ink"
                              }`}
                              data-testid={`pay-method-${m.id}`}
                            >
                              <Icon size={18} />
                              <span>{m.label}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {paymentMethod === "bank_transfer" && (
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-ink">Pilih Bank Virtual Account</label>
                      <div className="flex flex-wrap gap-2">
                        {VA_CHANNELS.map((bank) => (
                          <button
                            key={bank}
                            type="button"
                            onClick={() => setPaymentChannel(bank)}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                              paymentChannel === bank ? "border-brand bg-soft-red text-brand" : "bg-surface2 text-sub hover:text-ink"
                            }`}
                          >
                            VA {bank}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {paymentMethod === "ewallet" && (
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-ink">Pilih Dompet Digital</label>
                      <div className="flex flex-wrap gap-2">
                        {EWALLET_CHANNELS.map((ew) => (
                          <button
                            key={ew}
                            type="button"
                            onClick={() => setPaymentChannel(ew)}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                              paymentChannel === ew ? "border-brand bg-soft-red text-brand" : "bg-surface2 text-sub hover:text-ink"
                            }`}
                          >
                            {ew}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setSelectedPlan(null)}
                  className="h-10 rounded-xl border bg-surface px-4 text-xs font-semibold text-sub hover:text-ink cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busyCheckout}
                  onClick={handleCreateCheckout}
                  className="btn-accent h-10 px-5 text-xs font-bold cursor-pointer disabled:opacity-50"
                  data-testid="billing-checkout-submit"
                >
                  {busyCheckout ? "Membuat Tagihan..." : "Lanjutkan Pembayaran"}
                </button>
              </div>
            </div>
          )}

          {activeTx && (
            <div className="space-y-4 pt-2" data-testid="billing-payment-instruction">
              <div className="rounded-2xl border bg-surface2/50 p-4 space-y-3 text-center">
                <p className="text-xs font-semibold text-sub">
                  Order <span className="font-mono font-bold text-ink">{activeTx.order_id}</span> ·{" "}
                  <strong className="tabular-nums text-ink">{formatIdr(activeTx.amount_idr)}</strong>
                </p>

                {activeTx.payment_method === "qris" && activeTx.payment_instruction?.qris_payload && (
                  <div className="flex flex-col items-center gap-2">
                    <QrMatrixSvg payload={activeTx.payment_instruction.qris_payload} />
                    <button
                      type="button"
                      onClick={() => copyText(activeTx.payment_instruction.qris_payload, "qris")}
                      className="inline-flex items-center gap-1 rounded-lg border bg-surface px-3 py-1 text-[11px] font-semibold text-ink cursor-pointer"
                    >
                      {copiedKey === "qris" ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      Salin Kode QRIS
                    </button>
                  </div>
                )}

                {activeTx.payment_method === "bank_transfer" && activeTx.payment_instruction?.va_number && (
                  <div className="rounded-xl border bg-surface p-3.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-sub">Nomor Virtual Account {activeTx.payment_channel}</p>
                    <p className="font-mono text-lg font-extrabold tracking-wider text-ink tabular-nums">
                      {activeTx.payment_instruction.va_number}
                    </p>
                    <button
                      type="button"
                      onClick={() => copyText(activeTx.payment_instruction.va_number, "va")}
                      className="inline-flex items-center gap-1 rounded-lg border bg-surface2 px-3 py-1 text-[11px] font-semibold text-ink cursor-pointer"
                    >
                      {copiedKey === "va" ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      Salin Nomor VA
                    </button>
                  </div>
                )}

                {activeTx.payment_method === "ewallet" && activeTx.payment_instruction?.wallet_code && (
                  <div className="rounded-xl border bg-surface p-3.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-sub">Kode Pembayaran {activeTx.payment_channel}</p>
                    <p className="font-mono text-base font-extrabold text-ink">
                      {activeTx.payment_instruction.wallet_code}
                    </p>
                    <button
                      type="button"
                      onClick={() => copyText(activeTx.payment_instruction.wallet_code, "wallet")}
                      className="inline-flex items-center gap-1 rounded-lg border bg-surface2 px-3 py-1 text-[11px] font-semibold text-ink cursor-pointer"
                    >
                      {copiedKey === "wallet" ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      Salin Kode E-Wallet
                    </button>
                  </div>
                )}

                <p className="text-xs text-sub leading-relaxed">
                  {activeTx.payment_instruction?.instruction}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTx(null);
                    setSelectedPlan(null);
                  }}
                  className="h-10 rounded-xl border bg-surface px-4 text-xs font-semibold text-sub hover:text-ink cursor-pointer"
                >
                  Tutup
                </button>
                {activeTx.status !== "paid" && (gateway.environment !== "production" || gateway.auto_settle_sandbox) && (
                  <button
                    type="button"
                    disabled={busyConfirm}
                    onClick={() => handleConfirmSandboxPayment(activeTx.order_id)}
                    className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                    data-testid="billing-confirm-sandbox-btn"
                  >
                    {busyConfirm ? "Mengaktifkan..." : "Konfirmasi Pembayaran Sekarang (Sandbox)"}
                  </button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
