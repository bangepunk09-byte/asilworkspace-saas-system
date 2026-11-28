import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Archive,
  ArrowLeft,
  Check,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FolderArchive,
  Globe,
  HardDrive,
  Layers,
  Lock,
  LogOut,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { syncSaasPlansToFirestore } from "../lib/firestoreBackup";

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = b;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function formatIdr(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return "Gratis";
  return `Rp ${n.toLocaleString("id-ID")}`;
}

function formatRelativeTime(iso) {
  if (!iso) return "Belum ada";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "Belum ada";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Baru saja";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} menit lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} hari lalu`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function formatRoomHostLabel(room) {
  if (room?.custom_domain) return room.custom_domain;
  const slug = room?.subdomain || room?.room_id || "default";
  if (typeof window !== "undefined") {
    return slug === "default" ? window.location.host : `${window.location.host}/w/${slug}`;
  }
  return slug === "default" ? "/" : `/w/${slug}`;
}

async function platformRequest(path, options = {}, token = "") {
  const headers = {
    ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`/api/platform${path}`, {
    ...options,
    headers,
  });
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json().catch(() => ({})) : await res.text();
  if (!res.ok) {
    const msg = (data && typeof data === "object" && (data.detail || data.message)) || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function TrafficChart24h({ series }) {
  const items = Array.isArray(series) && series.length > 0 ? series : [];
  const maxVal = Math.max(1, ...items.map((x) => Number(x.requests || 0)));
  const total24h = items.reduce((acc, x) => acc + Number(x.requests || 0), 0);
  const peak = items.reduce((best, x) => (Number(x.requests || 0) > Number(best?.requests || -1) ? x : best), null);
  const [hoverIdx, setHoverIdx] = useState(null);

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--c-border)]">
        <div>
          <h2 className="text-sm font-bold text-ink">Trafik Permintaan API 24 Jam Terakhir (WIB)</h2>
          <p className="text-xs text-sub mt-0.5">
            Agregasi permintaan API per jam di seluruh workspace CIRCLESPACE
          </p>
        </div>
        <div className="flex items-center gap-5 text-xs tabular-nums">
          <div>
            <span className="text-sub">Total 24j: </span>
            <span className="font-bold text-ink">{total24h.toLocaleString("id-ID")}</span>
          </div>
          {peak && (
            <div>
              <span className="text-sub">Puncak: </span>
              <span className="font-bold text-ink">
                {peak.label} ({Number(peak.requests || 0).toLocaleString("id-ID")})
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="flex h-36 items-end gap-1.5" role="img" aria-label="Grafik trafik API 24 jam">
          {items.map((pt, idx) => {
            const val = Number(pt.requests || 0);
            const pct = Math.max(4, Math.round((val / maxVal) * 100));
            const isHovered = hoverIdx === idx;
            return (
              <div
                key={pt.hour}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="group relative flex flex-1 flex-col items-center justify-end h-full"
              >
                {isHovered && (
                  <div className="pointer-events-none absolute -top-7 z-10 whitespace-nowrap rounded-lg bg-[var(--c-text)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--c-surface)] shadow-sm">
                    {pt.label} · {val} req
                  </div>
                )}
                <div
                  className={`w-full rounded-t transition-colors ${
                    val === 0
                      ? "bg-surface2"
                      : isHovered
                        ? "bg-brand"
                        : "bg-ink/80 dark:bg-ink/70"
                  }`}
                  style={{ height: `${val === 0 ? 4 : pct}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-sub">
          <span>{items[0]?.label || "00:00"}</span>
          <span>{items[Math.floor(items.length / 2)]?.label || "12:00"}</span>
          <span>{items[items.length - 1]?.label || "23:00"} WIB</span>
        </div>
      </div>
    </div>
  );
}

const SAAS_RECOMMENDATIONS = [
  {
    id: "quota",
    priority: "Aktif",
    title: "Enforce Kuota 5 Anggota Gratis & Paket Dinamis",
    desc: "Setiap workspace gratis otomatis dibatasi maksimal 5 anggota aktif. Tambahan anggota di atas batas ditolak otomatis (HTTP 402) dengan ajakan upgrade paket.",
    status: "Aktif di Backend & Undangan",
  },
  {
    id: "billing",
    priority: "Aktif",
    title: "Payment Gateway Lokal (QRIS, Virtual Account, E-Wallet)",
    desc: "Checkout paket langganan mendukung QRIS dinamis, VA BCA/Mandiri/BNI/BRI, GoPay/OVO/DANA, serta integrasi webhook Midtrans Snap & Xendit Invoice.",
    status: "Webhook & Sandbox Siap",
  },
  {
    id: "dns",
    priority: "Tinggi",
    title: "Verifikasi DNS CNAME & Auto-SSL Custom Domain",
    desc: "Tambahkan pengecekan DNS TXT/CNAME otomatis atau wildcard DNS Cloudflare (*.domain.com) saat domain utama sudah dibeli untuk memvalidasi portal klien.",
    status: "Path /w/slug + CNAME Siap",
  },
  {
    id: "offsite",
    priority: "Tinggi",
    title: "Replikasi Backup Cloud Firestore & Ekspor JSON",
    desc: "Snapshot JSON tersimpan terisolasi per workspace serta tersinkron ke Cloud Firestore agar pemulihan cepat lintas perangkat berjalan aman.",
    status: "Snapshot Lokal & Cloud Aktif",
  },
  {
    id: "security",
    priority: "Tinggi",
    title: "Alert Anomali Keamanan & Pemantauan Error 5xx",
    desc: "Pantau percobaan login gagal berulang, token invalid, serta trafik 4xx/5xx per room agar owner proaktif menjaga stabilitas.",
    status: "Metrik 4xx/5xx Real-Time",
  },
  {
    id: "retention",
    priority: "Menengah",
    title: "Soft-Delete Grace Period & Export Final Sebelum Hapus Room",
    desc: "Suspend workspace terlebih dahulu dan unduh JSON backup final sebelum penghapusan permanen data klien.",
    status: "Download Backup + Suspend Aktif",
  },
];

const PAYMENT_METHOD_LABELS = [
  { id: "qris", label: "QRIS Dinamis", desc: "Semua e-wallet & mobile banking QRIS" },
  { id: "bank_transfer", label: "Transfer Virtual Account", desc: "BCA, Mandiri, BNI, BRI" },
  { id: "ewallet", label: "E-Wallet Instan", desc: "GoPay, OVO, DANA, ShopeePay" },
];

const EMPTY_PLAN_DRAFT = {
  id: "",
  name: "",
  slug: "",
  tagline: "",
  monthly_price_idr: 149000,
  yearly_price_idr: 1490000,
  max_users: 25,
  storage_quota_mb: 5120,
  featuresText: "",
  badge: "",
  highlight: false,
  is_active: true,
  sort_order: 5,
};

export default function PlatformAdmin() {
  // Token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [platformToken, setPlatformToken] = useState("");
  const [ownerInfo, setOwnerInfo] = useState(null);
  const [authStatus, setAuthStatus] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(true);

  const [authForm, setAuthForm] = useState({ email: "", password: "", confirmPassword: "" });
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState("overview"); // overview | plans | payments | traffic | backups | recommendations
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // SaaS Plans & Local Payment Gateway state
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [planDraft, setPlanDraft] = useState(EMPTY_PLAN_DRAFT);
  const [savingPlan, setSavingPlan] = useState(false);

  const [gatewayConfig, setGatewayConfig] = useState({
    provider: "local_sandbox",
    environment: "sandbox",
    merchant_name: "CIRCLESPACE",
    enabled_methods: ["qris", "bank_transfer", "ewallet"],
    auto_settle_sandbox: true,
    midtrans_client_key_configured: false,
    midtrans_server_key_configured: false,
    xendit_key_configured: false,
  });
  const [savingGateway, setSavingGateway] = useState(false);
  const [transactions, setTransactions] = useState([]);
  const [totalPaidIdr, setTotalPaidIdr] = useState(0);
  const [loadingPayments, setLoadingPayments] = useState(false);

  // Backup & Restore state
  const [selectedBackupRoomId, setSelectedBackupRoomId] = useState("default");
  const [roomBackups, setRoomBackups] = useState([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [runningBackupId, setRunningBackupId] = useState("");
  const [runningBatchBackup, setRunningBatchBackup] = useState(false);
  const [restoringRoom, setRestoringRoom] = useState(false);
  const restoreInputRef = useRef(null);

  // Room Inspector modal
  const [inspectRoomId, setInspectRoomId] = useState("");
  const [inspectData, setInspectData] = useState(null);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [savingRoomConfig, setSavingRoomConfig] = useState(false);
  const [roomConfigDraft, setRoomConfigDraft] = useState({
    plan: "free",
    max_users: 5,
    storage_quota_mb: 512,
    subdomain: "",
    custom_domain: "",
    notes: "",
  });

  // Delete confirmation modal
  const [deleteTargetRoom, setDeleteTargetRoom] = useState(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingRoom, setDeletingRoom] = useState(false);

  useEffect(() => {
    document.title = "CIRCLESPACE Control Plane";
  }, []);

  const loadAuthStatus = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const data = await platformRequest("/auth/status");
      setAuthStatus(data);
      if (data?.owner_email_hint) {
        setAuthForm((prev) => (prev.email ? prev : { ...prev, email: data.owner_email_hint }));
      }
    } catch (err) {
      toast.error(err.message || "Gagal memeriksa status Platform Owner");
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!platformToken) return;
      if (!silent) setLoadingOverview(true);
      try {
        const data = await platformRequest("/overview", { method: "GET" }, platformToken);
        setOverview(data);
      } catch (err) {
        if (err.status === 401) {
          setPlatformToken("");
          setOwnerInfo(null);
          toast.error("Sesi Platform Owner berakhir. Silakan login kembali.");
        } else if (!silent) {
          toast.error(err.message || "Gagal memuat telemetri platform");
        }
      } finally {
        if (!silent) setLoadingOverview(false);
      }
    },
    [platformToken]
  );

  const loadPlans = useCallback(
    async (silent = false) => {
      if (!platformToken) return;
      if (!silent) setLoadingPlans(true);
      try {
        const data = await platformRequest("/plans", { method: "GET" }, platformToken);
        if (Array.isArray(data?.plans)) setPlans(data.plans);
        if (data?.gateway) setGatewayConfig((prev) => ({ ...prev, ...data.gateway }));
      } catch (err) {
        if (!silent) toast.error(err.message || "Gagal memuat daftar paket SaaS");
      } finally {
        if (!silent) setLoadingPlans(false);
      }
    },
    [platformToken]
  );

  const loadPaymentsData = useCallback(
    async (silent = false) => {
      if (!platformToken) return;
      if (!silent) setLoadingPayments(true);
      try {
        const [gwRes, txRes] = await Promise.all([
          platformRequest("/payment-gateway", { method: "GET" }, platformToken),
          platformRequest("/transactions", { method: "GET" }, platformToken),
        ]);
        if (gwRes?.gateway) setGatewayConfig((prev) => ({ ...prev, ...gwRes.gateway }));
        if (Array.isArray(txRes?.transactions)) {
          setTransactions(txRes.transactions);
          setTotalPaidIdr(Number(txRes.total_paid_idr || 0));
        } else if (Array.isArray(gwRes?.transactions)) {
          setTransactions(gwRes.transactions);
        }
      } catch (err) {
        if (!silent) toast.error(err.message || "Gagal memuat data payment gateway");
      } finally {
        if (!silent) setLoadingPayments(false);
      }
    },
    [platformToken]
  );

  useEffect(() => {
    if (!platformToken) return undefined;
    loadOverview(false);
    loadPlans(true);
    loadPaymentsData(true);
    const interval = setInterval(() => loadOverview(true), 15000);
    return () => clearInterval(interval);
  }, [platformToken, loadOverview, loadPlans, loadPaymentsData]);

  const loadRoomBackups = useCallback(
    async (rid) => {
      if (!platformToken || !rid) return;
      setLoadingBackups(true);
      try {
        const data = await platformRequest(`/rooms/${encodeURIComponent(rid)}/backups`, { method: "GET" }, platformToken);
        setRoomBackups(Array.isArray(data?.backups) ? data.backups : []);
      } catch (err) {
        toast.error(err.message || "Gagal memuat daftar snapshot room");
      } finally {
        setLoadingBackups(false);
      }
    },
    [platformToken]
  );

  useEffect(() => {
    if (platformToken && tab === "backups" && selectedBackupRoomId) {
      loadRoomBackups(selectedBackupRoomId);
    }
    if (platformToken && tab === "plans") {
      loadPlans(true);
    }
    if (platformToken && tab === "payments") {
      loadPaymentsData(true);
    }
  }, [platformToken, tab, selectedBackupRoomId, loadRoomBackups, loadPlans, loadPaymentsData]);

  const handleClaimSubmit = async (e) => {
    e.preventDefault();
    if (!authForm.email.trim() || authForm.password.length < 8) {
      return toast.error("Email valid dan password minimal 8 karakter wajib diisi.");
    }
    if (authForm.password !== authForm.confirmPassword) {
      return toast.error("Konfirmasi password tidak cocok.");
    }
    setAuthBusy(true);
    try {
      const data = await platformRequest("/auth/claim", {
        method: "POST",
        body: JSON.stringify({ email: authForm.email.trim(), password: authForm.password }),
      });
      setPlatformToken(data.token);
      setOwnerInfo(data.owner);
      setAuthStatus({ configured_via_env: false, claimed: true, owner_email_hint: data.owner?.email });
      setAuthForm((prev) => ({ ...prev, password: "", confirmPassword: "" }));
      toast.success("Platform Owner berhasil didaftarkan & terkunci untuk 1 akun ini.");
    } catch (err) {
      toast.error(err.message || "Gagal mendaftarkan Platform Owner");
      loadAuthStatus();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (!authForm.email.trim() || !authForm.password) {
      return toast.error("Email dan password wajib diisi.");
    }
    setAuthBusy(true);
    try {
      const data = await platformRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: authForm.email.trim(), password: authForm.password }),
      });
      setPlatformToken(data.token);
      setOwnerInfo(data.owner);
      setAuthForm((prev) => ({ ...prev, password: "" }));
      toast.success("Berhasil masuk ke CIRCLESPACE Control Plane.");
    } catch (err) {
      toast.error(err.message || "Gagal masuk ke CIRCLESPACE Control Plane");
    } finally {
      setAuthBusy(false);
    }
  };

  const openCreatePlanModal = () => {
    setPlanDraft({
      ...EMPTY_PLAN_DRAFT,
      sort_order: plans.length + 1,
    });
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (p) => {
    setPlanDraft({
      id: p.id,
      name: p.name || "",
      slug: p.slug || "",
      tagline: p.tagline || "",
      monthly_price_idr: Number(p.monthly_price_idr || 0),
      yearly_price_idr: Number(p.yearly_price_idr || 0),
      max_users: Number(p.max_users || 5),
      storage_quota_mb: Number(p.storage_quota_mb || 512),
      featuresText: Array.isArray(p.features) ? p.features.join("\n") : "",
      badge: p.badge || "",
      highlight: Boolean(p.highlight),
      is_active: p.is_active !== false,
      sort_order: Number(p.sort_order || 1),
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    if (!planDraft.name.trim()) return toast.error("Nama paket wajib diisi.");
    const features = planDraft.featuresText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const body = {
      name: planDraft.name.trim(),
      slug: planDraft.slug.trim() || undefined,
      tagline: planDraft.tagline.trim(),
      monthly_price_idr: Math.max(0, Number(planDraft.monthly_price_idr || 0)),
      yearly_price_idr: Math.max(0, Number(planDraft.yearly_price_idr || 0)),
      max_users: Math.max(1, Number(planDraft.max_users || 5)),
      storage_quota_mb: Math.max(50, Number(planDraft.storage_quota_mb || 512)),
      features,
      badge: planDraft.badge.trim() || undefined,
      highlight: Boolean(planDraft.highlight),
      is_active: Boolean(planDraft.is_active),
      sort_order: Number(planDraft.sort_order || 1),
    };
    setSavingPlan(true);
    try {
      const data = planDraft.id
        ? await platformRequest(`/plans/${encodeURIComponent(planDraft.id)}`, { method: "PATCH", body: JSON.stringify(body) }, platformToken)
        : await platformRequest("/plans", { method: "POST", body: JSON.stringify(body) }, platformToken);
      if (Array.isArray(data?.plans)) {
        setPlans(data.plans);
        void syncSaasPlansToFirestore(data.plans);
      }
      toast.success(planDraft.id ? `Paket "${body.name}" diperbarui & disinkronkan ke room terkait.` : `Paket baru "${body.name}" berhasil dibuat.`);
      setPlanModalOpen(false);
      loadOverview(true);
    } catch (err) {
      toast.error(err.message || "Gagal menyimpan paket SaaS");
    } finally {
      setSavingPlan(false);
    }
  };

  const handleTogglePlanActive = async (plan) => {
    try {
      const data = await platformRequest(
        `/plans/${encodeURIComponent(plan.id)}`,
        { method: "PATCH", body: JSON.stringify({ is_active: !plan.is_active }) },
        platformToken
      );
      if (Array.isArray(data?.plans)) {
        setPlans(data.plans);
        void syncSaasPlansToFirestore(data.plans);
      }
      toast.success(`Paket "${plan.name}" ${!plan.is_active ? "diaktifkan" : "dinonaktifkan"}.`);
    } catch (err) {
      toast.error(err.message || "Gagal mengubah status paket");
    }
  };

  const handleDeletePlan = async (plan) => {
    if (plan.slug === "free") {
      return toast.error("Paket Free dasar tidak dapat dihapus (dapat diedit kuotanya).");
    }
    try {
      const data = await platformRequest(`/plans/${encodeURIComponent(plan.id)}`, { method: "DELETE" }, platformToken);
      if (Array.isArray(data?.plans)) {
        setPlans(data.plans);
        void syncSaasPlansToFirestore(data.plans);
      }
      toast.success(`Paket "${plan.name}" dihapus.`);
    } catch (err) {
      toast.error(err.message || "Gagal menghapus paket");
    }
  };

  const handleSaveGateway = async (e) => {
    e.preventDefault();
    setSavingGateway(true);
    try {
      const data = await platformRequest(
        "/payment-gateway",
        {
          method: "PATCH",
          body: JSON.stringify({
            provider: gatewayConfig.provider,
            environment: gatewayConfig.environment,
            merchant_name: gatewayConfig.merchant_name,
            enabled_methods: gatewayConfig.enabled_methods,
            auto_settle_sandbox: gatewayConfig.auto_settle_sandbox,
          }),
        },
        platformToken
      );
      if (data?.gateway) setGatewayConfig((prev) => ({ ...prev, ...data.gateway }));
      toast.success("Konfigurasi Payment Gateway lokal berhasil disimpan.");
    } catch (err) {
      toast.error(err.message || "Gagal menyimpan konfigurasi Payment Gateway");
    } finally {
      setSavingGateway(false);
    }
  };

  const toggleGatewayMethod = (methodId) => {
    setGatewayConfig((prev) => {
      const exists = prev.enabled_methods.includes(methodId);
      const next = exists
        ? prev.enabled_methods.filter((m) => m !== methodId)
        : [...prev.enabled_methods, methodId];
      return { ...prev, enabled_methods: next.length > 0 ? next : [methodId] };
    });
  };

  const handleTriggerRoomBackup = async (roomId) => {
    setRunningBackupId(roomId);
    try {
      await platformRequest(`/rooms/${encodeURIComponent(roomId)}/backup`, { method: "POST" }, platformToken);
      toast.success(`Snapshot backup room "${roomId}" berhasil dibuat.`);
      await loadOverview(true);
      if (tab === "backups" && selectedBackupRoomId === roomId) {
        loadRoomBackups(roomId);
      }
      if (inspectRoomId === roomId) {
        openRoomInspector(roomId);
      }
    } catch (err) {
      toast.error(err.message || "Gagal membuat backup room");
    } finally {
      setRunningBackupId("");
    }
  };

  const handleRunAllBackups = async () => {
    setRunningBatchBackup(true);
    try {
      const data = await platformRequest("/backups/run-all", { method: "POST" }, platformToken);
      const okCount = (data?.results || []).filter((r) => r.ok).length;
      toast.success(`Backup batch selesai: ${okCount} room tersimpan.`);
      await loadOverview(true);
      if (tab === "backups" && selectedBackupRoomId) {
        loadRoomBackups(selectedBackupRoomId);
      }
    } catch (err) {
      toast.error(err.message || "Gagal menjalankan backup seluruh room");
    } finally {
      setRunningBatchBackup(false);
    }
  };

  const handleDownloadBackup = async (roomId, snapshotId = "") => {
    try {
      const qs = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : "";
      const res = await fetch(`/api/platform/rooms/${encodeURIComponent(roomId)}/backup/download${qs}`, {
        headers: { Authorization: `Bearer ${platformToken}` },
      });
      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        throw new Error(errObj.detail || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = snapshotId ? `circlespace-${roomId}-${snapshotId}.json` : `circlespace-${roomId}-backup.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Backup JSON room "${roomId}" berhasil diunduh.`);
    } catch (err) {
      toast.error(err.message || "Gagal mengunduh backup room");
    }
  };

  const handleRestoreFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedBackupRoomId) return;
    setRestoringRoom(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await platformRequest(
        `/rooms/${encodeURIComponent(selectedBackupRoomId)}/restore`,
        {
          method: "POST",
          body: JSON.stringify(parsed),
        },
        platformToken
      );
      toast.success(`Data room "${selectedBackupRoomId}" berhasil dipulihkan dari file backup.`);
      loadOverview(true);
      loadRoomBackups(selectedBackupRoomId);
    } catch (err) {
      toast.error(err.message || "Gagal memulihkan backup room (pastikan file JSON valid)");
    } finally {
      setRestoringRoom(false);
    }
  };

  const handleToggleRoomStatus = async (room) => {
    if (room.room_id === "default") {
      return toast.error("Room utama (default) tidak dapat disuspend.");
    }
    const nextStatus = room.status === "suspended" ? "active" : "suspended";
    try {
      await platformRequest(
        `/rooms/${encodeURIComponent(room.room_id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: nextStatus,
            suspended_reason: nextStatus === "suspended" ? "Ditangguhkan melalui CIRCLESPACE Control Plane." : null,
          }),
        },
        platformToken
      );
      toast.success(
        nextStatus === "suspended"
          ? `Room "${room.brand_name}" berhasil ditangguhkan.`
          : `Room "${room.brand_name}" kembali aktif.`
      );
      loadOverview(true);
    } catch (err) {
      toast.error(err.message || "Gagal mengubah status room");
    }
  };

  const openRoomInspector = async (roomId) => {
    setInspectRoomId(roomId);
    setLoadingInspect(true);
    try {
      const data = await platformRequest(`/rooms/${encodeURIComponent(roomId)}/details`, { method: "GET" }, platformToken);
      setInspectData(data);
      setRoomConfigDraft({
        plan: data?.room?.plan || "free",
        max_users: data?.room?.max_users || 5,
        storage_quota_mb: data?.room?.storage_quota_mb || 512,
        subdomain: data?.room?.subdomain || "",
        custom_domain: data?.room?.custom_domain || "",
        notes: data?.room?.notes || "",
      });
    } catch (err) {
      toast.error(err.message || "Gagal memuat detail room");
      setInspectRoomId("");
    } finally {
      setLoadingInspect(false);
    }
  };

  const handleRoomPlanSelectChange = (slug) => {
    const matched = plans.find((p) => p.slug === slug);
    if (matched) {
      setRoomConfigDraft((p) => ({
        ...p,
        plan: matched.slug,
        max_users: matched.max_users,
        storage_quota_mb: matched.storage_quota_mb,
      }));
    } else {
      setRoomConfigDraft((p) => ({ ...p, plan: slug }));
    }
  };

  const handleSaveRoomConfig = async (e) => {
    e.preventDefault();
    if (!inspectRoomId) return;
    setSavingRoomConfig(true);
    try {
      await platformRequest(
        `/rooms/${encodeURIComponent(inspectRoomId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            plan: roomConfigDraft.plan,
            max_users: Number(roomConfigDraft.max_users),
            storage_quota_mb: Number(roomConfigDraft.storage_quota_mb),
            subdomain: roomConfigDraft.subdomain,
            custom_domain: roomConfigDraft.custom_domain || null,
            notes: roomConfigDraft.notes,
          }),
        },
        platformToken
      );
      toast.success("Konfigurasi & kuota room berhasil diperbarui.");
      await loadOverview(true);
      await openRoomInspector(inspectRoomId);
    } catch (err) {
      toast.error(err.message || "Gagal memperbarui konfigurasi room");
    } finally {
      setSavingRoomConfig(false);
    }
  };

  const handleDeleteRoomConfirm = async (e) => {
    e.preventDefault();
    if (!deleteTargetRoom) return;
    if (deleteConfirmText.trim() !== deleteTargetRoom.room_id) {
      return toast.error(`Ketik "${deleteTargetRoom.room_id}" persis untuk mengonfirmasi penghapusan.`);
    }
    setDeletingRoom(true);
    try {
      await platformRequest(`/rooms/${encodeURIComponent(deleteTargetRoom.room_id)}`, { method: "DELETE" }, platformToken);
      toast.success(`Room "${deleteTargetRoom.brand_name}" beserta datanya telah dihapus.`);
      setDeleteTargetRoom(null);
      setDeleteConfirmText("");
      if (selectedBackupRoomId === deleteTargetRoom.room_id) {
        setSelectedBackupRoomId("default");
      }
      loadOverview(true);
    } catch (err) {
      toast.error(err.message || "Gagal menghapus room");
    } finally {
      setDeletingRoom(false);
    }
  };

  const filteredRooms = useMemo(() => {
    const list = Array.isArray(overview?.rooms) ? overview.rooms : [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return `${r.brand_name} ${r.name} ${r.room_id} ${r.subdomain} ${r.custom_domain || ""} ${r.created_by_email || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [overview?.rooms, searchQuery, statusFilter]);

  const planSelectOptions = useMemo(() => {
    const known = new Set(plans.map((p) => p.slug));
    const list = [...plans];
    if (roomConfigDraft.plan && !known.has(roomConfigDraft.plan)) {
      list.unshift({ slug: roomConfigDraft.plan, name: roomConfigDraft.plan, max_users: roomConfigDraft.max_users });
    }
    return list;
  }, [plans, roomConfigDraft.plan, roomConfigDraft.max_users]);

  // ============================================================================
  // GATE: SINGLE-OWNER AUTHENTICATION OR FIRST-RUN CLAIM
  // ============================================================================
  if (!platformToken) {
    const isClaimMode = !checkingStatus && authStatus && !authStatus.claimed && !authStatus.configured_via_env;
    return (
      <div className="min-h-dvh bg-[var(--c-bg)] text-ink flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md card p-7">
          <div className="flex items-center justify-between gap-3 pb-5 border-b border-[var(--c-border)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-soft-red text-brand">
                <Server size={18} />
              </div>
              <div>
                <h1 className="text-base font-extrabold tracking-tight text-ink">CIRCLESPACE Control Plane</h1>
                <p className="text-[11px] text-sub">Konsol Pemilik Platform</p>
              </div>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center gap-1 text-xs font-semibold text-sub hover:text-ink whitespace-nowrap"
            >
              <ArrowLeft size={13} />
              Login
            </Link>
          </div>

          {checkingStatus ? (
            <div className="py-10 text-center text-xs text-sub">Memeriksa konfigurasi autentikasi owner...</div>
          ) : isClaimMode ? (
            <form onSubmit={handleClaimSubmit} className="mt-5 space-y-4" data-testid="platform-claim-form">
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>Setup Awal 1 Akun Owner:</strong> Belum ada akun Platform Owner terdaftar. Kredensial yang Anda daftarkan sekarang akan mengunci panel ini secara permanen hanya untuk 1 orang.
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-sub">Email Platform Owner *</label>
                <input
                  type="email"
                  required
                  value={authForm.email}
                  onChange={(e) => setAuthForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="owner@perusahaananda.com"
                  className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3.5 text-xs text-ink outline-none focus:border-brand"
                  data-testid="platform-claim-email"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-sub">Password Owner (Min. 8 karakter) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authForm.password}
                  onChange={(e) => setAuthForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Minimal 8 karakter kuat"
                  className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3.5 text-xs text-ink outline-none focus:border-brand"
                  data-testid="platform-claim-password"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-sub">Konfirmasi Password *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authForm.confirmPassword}
                  onChange={(e) => setAuthForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                  placeholder="Ulangi password owner"
                  className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3.5 text-xs text-ink outline-none focus:border-brand"
                  data-testid="platform-claim-confirm"
                />
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="btn-accent h-10 w-full text-xs font-bold disabled:opacity-50 cursor-pointer"
                data-testid="platform-claim-submit"
              >
                {authBusy ? "Mengunci Kredensial..." : "Aktifkan & Masuk sebagai Platform Owner"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4" data-testid="platform-login-form">
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--c-border)] bg-surface2 p-3 text-xs text-sub">
                <Lock size={15} className="shrink-0 mt-0.5 text-brand" />
                <span>
                  Hanya <strong>1 akun Platform Owner</strong> yang dapat membuka kontrol lintas seluruh room, paket harga, payment gateway, dan backup.
                </span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-sub">Email Platform Owner *</label>
                <input
                  type="email"
                  required
                  value={authForm.email}
                  onChange={(e) => setAuthForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder={authStatus?.owner_email_hint || "owner@perusahaananda.com"}
                  className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3.5 text-xs text-ink outline-none focus:border-brand"
                  data-testid="platform-login-email"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-sub">Password *</label>
                <input
                  type="password"
                  required
                  value={authForm.password}
                  onChange={(e) => setAuthForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder="Masukkan password Platform Owner"
                  className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3.5 text-xs text-ink outline-none focus:border-brand"
                  data-testid="platform-login-password"
                />
              </div>

              <button
                type="submit"
                disabled={authBusy}
                className="btn-accent h-10 w-full text-xs font-bold disabled:opacity-50 cursor-pointer"
                data-testid="platform-login-submit"
              >
                {authBusy ? "Memverifikasi..." : "Masuk ke Control Plane"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const totals = overview?.totals || {};
  const rooms = overview?.rooms || [];
  const navItems = [
    { id: "overview", label: "Overview & Rooms", icon: Layers },
    { id: "plans", label: "Paket & Harga SaaS", icon: Package },
    { id: "payments", label: "Payment Gateway & Transaksi", icon: CreditCard },
    { id: "traffic", label: "Trafik & Telemetri", icon: Activity },
    { id: "backups", label: "Backup & Recovery", icon: FolderArchive },
    { id: "recommendations", label: "Tata Kelola SaaS", icon: ShieldCheck },
  ];
  const currentTitle = navItems.find((n) => n.id === tab)?.label || "Overview";
  const webhookBase = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="min-h-dvh bg-[var(--c-bg)] text-ink flex flex-col lg:flex-row">
      {/* Sidebar — Unified with CIRCLESPACE Workspace Shell */}
      <aside className="w-full lg:w-[256px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--c-border)] bg-sidebar flex flex-col justify-between p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-3 pb-4 border-b border-[var(--c-border)]">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-soft-red text-brand">
              <Server size={18} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-ink">CIRCLESPACE</p>
              <p className="truncate text-[11px] font-medium text-sub">Control Plane · Owner</p>
            </div>
          </div>

          <nav className="mt-4 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? "bg-brand text-white shadow-xs"
                      : "text-sub hover:bg-surface2 hover:text-ink"
                  }`}
                  data-testid={`platform-nav-${item.id}`}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--c-border)] space-y-2.5 hidden lg:block">
          <div className="text-xs">
            <p className="text-[11px] font-semibold text-sub">Akun Platform Owner</p>
            <p className="mt-0.5 truncate text-xs font-bold text-ink">
              {ownerInfo?.email || authStatus?.owner_email_hint || "owner"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="flex-1 inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-[var(--c-border)] bg-surface text-[11px] font-semibold text-sub hover:text-ink hover:bg-surface2 whitespace-nowrap"
            >
              <ExternalLink size={12} />
              Login Page
            </Link>
            <button
              type="button"
              onClick={() => {
                setPlatformToken("");
                setOwnerInfo(null);
              }}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-[var(--c-border)] px-2.5 text-[11px] font-semibold text-rose-600 hover:bg-soft-red cursor-pointer whitespace-nowrap"
              data-testid="platform-logout-btn"
            >
              <LogOut size={12} />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, max 2 actions on right */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--c-border)] bg-surface/95 backdrop-blur px-5 sm:px-7 py-3.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-sub">CIRCLESPACE Control Plane</span>
            <span className="text-sub/50">/</span>
            <span className="font-bold text-ink">{currentTitle}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                loadOverview(false);
                loadPlans(true);
                loadPaymentsData(true);
              }}
              disabled={loadingOverview}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface2 whitespace-nowrap shrink-0 cursor-pointer"
              data-testid="platform-refresh-btn"
            >
              <RefreshCw size={13} className={loadingOverview ? "animate-spin" : ""} />
              Refresh Data
            </button>
            <button
              type="button"
              onClick={handleRunAllBackups}
              disabled={runningBatchBackup}
              className="btn-accent inline-flex h-9 items-center gap-1.5 px-4 text-xs font-bold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              data-testid="platform-backup-all-btn"
            >
              <Archive size={13} />
              {runningBatchBackup ? "Membackup..." : "Backup Semua Room"}
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7 max-w-[1440px] w-full mx-auto space-y-6">
          {/* 4-Card Dashboard-Style KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-sub">Total Workspace Rooms</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-soft-red text-brand">
                  <Layers size={15} />
                </span>
              </div>
              <p className="mt-3 text-2xl font-extrabold tabular-nums text-ink" data-testid="kpi-total-rooms">
                {Number(totals.rooms || 0)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-sub">
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{Number(totals.active_rooms || 0)} aktif</span>
                {" · "}
                <span className={Number(totals.suspended_rooms || 0) > 0 ? "text-rose-600 font-semibold" : ""}>
                  {Number(totals.suspended_rooms || 0)} suspended
                </span>
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-sub">Pengguna Lintas Room</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-soft-blue text-sky-600 dark:text-sky-400">
                  <Users size={15} />
                </span>
              </div>
              <p className="mt-3 text-2xl font-extrabold tabular-nums text-ink" data-testid="kpi-total-users">
                {Number(totals.users || 0).toLocaleString("id-ID")}
              </p>
              <p className="mt-1 text-xs tabular-nums text-sub">
                {Number(totals.online_users || 0)} online · {Number(totals.pending_users || 0)} menunggu approval
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-sub">Pendapatan Langganan</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-soft-green text-emerald-600 dark:text-emerald-400">
                  <Wallet size={15} />
                </span>
              </div>
              <p className="mt-3 text-2xl font-extrabold tabular-nums text-ink" data-testid="kpi-revenue-idr">
                Rp {Number(totalPaidIdr || 0).toLocaleString("id-ID")}
              </p>
              <p className="mt-1 text-xs tabular-nums text-sub">
                {transactions.filter((t) => t.status === "paid").length} transaksi lunas · {transactions.length} total
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-sub">Trafik &amp; Penyimpanan</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-soft-yellow text-amber-600 dark:text-amber-400">
                  <HardDrive size={15} />
                </span>
              </div>
              <p className="mt-3 text-2xl font-extrabold tabular-nums text-ink" data-testid="kpi-storage">
                {formatBytes(totals.storage_bytes || 0)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-sub">
                {Number(totals.requests_24h || 0).toLocaleString("id-ID")} req 24j · {Number(totals.backups_count || 0)} snapshot
              </p>
            </div>
          </section>

          {/* TAB 1: OVERVIEW & ROOMS MANAGEMENT */}
          {tab === "overview" && (
            <>
              <TrafficChart24h series={overview?.traffic_24h} />

              <section className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-[var(--c-border)]">
                  <div>
                    <h2 className="text-sm font-bold text-ink">Manajemen Seluruh Workspace Klien</h2>
                    <p className="text-xs text-sub mt-0.5">
                      Isolasi database, portal URL, kuota anggota, paket langganan, backup, dan status aktif per perusahaan
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sub" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari workspace, slug, atau domain..."
                        className="h-9 w-60 rounded-full border border-[var(--c-border)] bg-surface2 pl-9 pr-3.5 text-xs text-ink outline-none focus:border-brand"
                        data-testid="platform-room-search"
                      />
                    </div>
                    <div className="inline-flex rounded-full border border-[var(--c-border)] p-1 bg-surface2">
                      {[
                        ["all", "Semua"],
                        ["active", "Aktif"],
                        ["suspended", "Suspended"],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStatusFilter(key)}
                          className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                            statusFilter === key
                              ? "bg-surface text-ink shadow-2xs"
                              : "text-sub hover:text-ink"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {loadingOverview && !overview ? (
                  <div className="p-8 text-center text-xs text-sub">Memuat data seluruh workspace...</div>
                ) : filteredRooms.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-sm font-bold text-ink">Tidak ada workspace yang cocok dengan filter</p>
                    <p className="mt-1 text-xs text-sub">Ubah kata kunci pencarian atau reset filter status.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--c-border)] bg-surface2/60 text-[11px] font-bold text-sub">
                          <th className="py-3 px-5">Workspace &amp; Portal URL</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3">Paket</th>
                          <th className="py-3 px-3 text-right">Kuota Anggota</th>
                          <th className="py-3 px-3 text-right">Trafik 24j / WS</th>
                          <th className="py-3 px-3 text-right">Storage</th>
                          <th className="py-3 px-3">Backup Terakhir</th>
                          <th className="py-3 px-5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--c-border)] text-xs">
                        {filteredRooms.map((r) => {
                          const isSuspended = r.status === "suspended";
                          const hostLabel = formatRoomHostLabel(r);
                          return (
                            <tr
                              key={r.room_id}
                              className="hover:bg-surface2/50 transition-colors"
                              data-testid={`platform-room-row-${r.room_id}`}
                            >
                              <td className="py-3 px-5">
                                <div className="font-bold text-ink">
                                  {r.brand_name}
                                  {r.room_id === "default" && (
                                    <span className="ml-1.5 text-[11px] font-semibold text-sub">· utama</span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-sub">
                                  <Globe size={11} className="shrink-0" />
                                  <span className="truncate max-w-[260px]">{hostLabel}</span>
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    isSuspended ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"
                                  }`}
                                >
                                  {isSuspended ? "Suspended" : "Aktif"}
                                </span>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap capitalize font-semibold text-ink">
                                {r.plan || "free"}
                              </td>
                              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-ink">{r.user_count}</span>
                                <span className="text-sub">/{r.max_users}</span>
                                <div className="text-[11px] text-sub">{r.online_user_count} online</div>
                              </td>
                              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-ink">{r.requests_24h.toLocaleString("id-ID")} req</span>
                                <div className="text-[11px] text-sub">{r.ws_connections} WS live</div>
                              </td>
                              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-ink">{formatBytes(r.total_bytes)}</span>
                                <div className="text-[11px] text-sub">DB {formatBytes(r.db_bytes)}</div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                                <div className="font-semibold text-ink">
                                  {r.backups_count} snapshot
                                </div>
                                <div className="text-[11px] text-sub">{formatRelativeTime(r.last_backup_at)}</div>
                              </td>
                              <td className="py-3 px-5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openRoomInspector(r.room_id)}
                                    className="rounded-lg border border-[var(--c-border)] bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-surface2 cursor-pointer"
                                    data-testid={`inspect-room-${r.room_id}`}
                                  >
                                    Kelola
                                  </button>
                                  <button
                                    type="button"
                                    title="Buat Snapshot Backup"
                                    onClick={() => handleTriggerRoomBackup(r.room_id)}
                                    disabled={runningBackupId === r.room_id}
                                    className="rounded-lg border border-[var(--c-border)] bg-surface p-1.5 text-sub hover:text-ink hover:bg-surface2 disabled:opacity-50 cursor-pointer"
                                    data-testid={`backup-room-${r.room_id}`}
                                  >
                                    <Database size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Download Live Backup JSON"
                                    onClick={() => handleDownloadBackup(r.room_id)}
                                    className="rounded-lg border border-[var(--c-border)] bg-surface p-1.5 text-sub hover:text-ink hover:bg-surface2 cursor-pointer"
                                    data-testid={`download-room-${r.room_id}`}
                                  >
                                    <Download size={13} />
                                  </button>
                                  {r.room_id !== "default" && (
                                    <>
                                      <button
                                        type="button"
                                        title={isSuspended ? "Aktifkan Room" : "Suspend Room"}
                                        onClick={() => handleToggleRoomStatus(r)}
                                        className={`rounded-lg border border-[var(--c-border)] bg-surface p-1.5 cursor-pointer ${
                                          isSuspended
                                            ? "text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                            : "text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                                        }`}
                                        data-testid={`toggle-status-${r.room_id}`}
                                      >
                                        {isSuspended ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                                      </button>
                                      <button
                                        type="button"
                                        title="Hapus Room Permanen"
                                        onClick={() => {
                                          setDeleteTargetRoom(r);
                                          setDeleteConfirmText("");
                                        }}
                                        className="rounded-lg border border-[var(--c-border)] bg-surface p-1.5 text-rose-600 hover:bg-soft-red cursor-pointer"
                                        data-testid={`delete-room-${r.room_id}`}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {/* TAB 2: SAAS PLANS & DYNAMIC PRICING */}
          {tab === "plans" && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-[var(--c-border)]">
                <div>
                  <h2 className="text-sm font-bold text-ink">Manajemen Paket Langganan &amp; Kuota Dinamis</h2>
                  <p className="text-xs text-sub mt-0.5">
                    Atur harga bulanan/tahunan, batas anggota aktif, dan kapasitas storage. Perubahan otomatis menyinkronkan room dengan paket terkait dan halaman Billing user.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreatePlanModal}
                  className="btn-accent inline-flex h-9 items-center gap-1.5 px-4 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  data-testid="create-plan-btn"
                >
                  <Plus size={14} />
                  Tambah Paket Baru
                </button>
              </div>

              {loadingPlans && plans.length === 0 ? (
                <div className="p-8 text-center text-xs text-sub">Memuat daftar paket SaaS...</div>
              ) : plans.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-bold text-ink">Belum ada paket SaaS terdaftar</p>
                  <button
                    type="button"
                    onClick={openCreatePlanModal}
                    className="btn-accent mt-3 inline-flex h-9 items-center gap-1.5 px-4 text-xs font-bold cursor-pointer"
                  >
                    <Plus size={14} /> Buat Paket Pertama
                  </button>
                </div>
              ) : (
                <div className="p-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {plans.map((p) => (
                    <div
                      key={p.id}
                      className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                        p.highlight
                          ? "border-brand bg-soft-red/20 dark:bg-surface2/50"
                          : "border-[var(--c-border)] bg-surface"
                      } ${!p.is_active ? "opacity-60" : ""}`}
                      data-testid={`platform-plan-card-${p.slug}`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-extrabold text-ink">{p.name}</h3>
                            <p className="font-mono text-[11px] text-sub mt-0.5">slug: {p.slug}</p>
                          </div>
                          {p.badge && (
                            <span className="text-[11px] font-bold text-brand whitespace-nowrap">{p.badge}</span>
                          )}
                        </div>

                        <p className="mt-2 text-xs text-sub leading-relaxed">{p.tagline}</p>

                        <div className="mt-4 pt-3 border-t border-[var(--c-border)] space-y-1 tabular-nums">
                          <div className="text-lg font-extrabold text-ink">
                            {formatIdr(p.monthly_price_idr)}
                            {Number(p.monthly_price_idr || 0) > 0 && (
                              <span className="text-xs font-medium text-sub"> / bulan</span>
                            )}
                          </div>
                          {Number(p.yearly_price_idr || 0) > 0 && (
                            <div className="text-[11px] text-sub">
                              Tahunan: {formatIdr(p.yearly_price_idr)} / tahun
                            </div>
                          )}
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
                          <div className="rounded-xl bg-surface2 px-3 py-2">
                            <span className="block text-[10px] font-semibold text-sub">Kuota Anggota</span>
                            <span className="font-extrabold text-ink">{Number(p.max_users).toLocaleString("id-ID")} user</span>
                          </div>
                          <div className="rounded-xl bg-surface2 px-3 py-2">
                            <span className="block text-[10px] font-semibold text-sub">Storage</span>
                            <span className="font-extrabold text-ink">{Number(p.storage_quota_mb).toLocaleString("id-ID")} MB</span>
                          </div>
                        </div>

                        <ul className="mt-3.5 space-y-1.5 text-xs text-sub">
                          {(p.features || []).slice(0, 5).map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <Check size={13} className="shrink-0 mt-0.5 text-emerald-600" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-5 pt-3 border-t border-[var(--c-border)] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleTogglePlanActive(p)}
                          className={`text-xs font-semibold cursor-pointer ${
                            p.is_active ? "text-emerald-600" : "text-sub"
                          }`}
                        >
                          {p.is_active ? "Aktif" : "Nonaktif"}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditPlanModal(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--c-border)] bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-surface2 cursor-pointer"
                            data-testid={`edit-plan-${p.slug}`}
                          >
                            <Edit3 size={12} />
                            Edit
                          </button>
                          {p.slug !== "free" && (
                            <button
                              type="button"
                              onClick={() => handleDeletePlan(p)}
                              className="inline-flex items-center justify-center rounded-lg border border-[var(--c-border)] bg-surface p-1.5 text-rose-600 hover:bg-soft-red cursor-pointer"
                              title="Hapus Paket"
                              data-testid={`delete-plan-${p.slug}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: LOCAL PAYMENT GATEWAY & TRANSACTIONS */}
          {tab === "payments" && (
            <div className="space-y-6">
              <div className="grid gap-5 lg:grid-cols-5">
                {/* Gateway Settings Form */}
                <section className="card p-5 sm:p-6 lg:col-span-3">
                  <div className="pb-4 border-b border-[var(--c-border)]">
                    <h2 className="text-sm font-bold text-ink">Konfigurasi Payment Gateway Lokal Indonesia</h2>
                    <p className="text-xs text-sub mt-0.5">
                      Pilih provider gateway lokal (Local Sandbox, Midtrans Snap, atau Xendit Invoice) beserta metode pembayaran yang tampil saat user upgrade paket.
                    </p>
                  </div>

                  <form onSubmit={handleSaveGateway} className="mt-4 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-sub">Provider Gateway</label>
                        <select
                          value={gatewayConfig.provider}
                          onChange={(e) => setGatewayConfig((p) => ({ ...p, provider: e.target.value }))}
                          className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs font-semibold text-ink"
                          data-testid="gateway-provider-select"
                        >
                          <option value="local_sandbox">Local Gateway Sandbox (QRIS/VA/E-Wallet)</option>
                          <option value="midtrans">Midtrans Snap (Indonesia)</option>
                          <option value="xendit">Xendit Invoice (Indonesia)</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-sub">Environment</label>
                        <select
                          value={gatewayConfig.environment}
                          onChange={(e) => setGatewayConfig((p) => ({ ...p, environment: e.target.value }))}
                          className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs font-semibold text-ink"
                        >
                          <option value="sandbox">Sandbox (Uji Coba)</option>
                          <option value="production">Production (Live)</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-sub">Nama Merchant Checkout</label>
                        <input
                          type="text"
                          value={gatewayConfig.merchant_name}
                          onChange={(e) => setGatewayConfig((p) => ({ ...p, merchant_name: e.target.value }))}
                          className="h-10 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs font-semibold text-ink"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-2 block text-xs font-semibold text-sub">Metode Pembayaran Lokal yang Diaktifkan</label>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        {PAYMENT_METHOD_LABELS.map((m) => {
                          const enabled = gatewayConfig.enabled_methods.includes(m.id);
                          return (
                            <label
                              key={m.id}
                              className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                                enabled ? "border-brand bg-soft-red/20" : "border-[var(--c-border)] bg-surface"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => toggleGatewayMethod(m.id)}
                                className="mt-0.5 h-4 w-4 accent-[#FF5364]"
                              />
                              <div className="min-w-0">
                                <span className="block text-xs font-bold text-ink">{m.label}</span>
                                <span className="block text-[11px] text-sub mt-0.5">{m.desc}</span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--c-border)] bg-surface2/50 p-3.5 cursor-pointer">
                      <div>
                        <span className="block text-xs font-bold text-ink">Izinkan Simulasi Pembayaran Sandbox</span>
                        <span className="block text-[11px] text-sub">
                          User dapat menguji konfirmasi transaksi langsung saat environment sandbox atau key Midtrans/Xendit belum diisi.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(gatewayConfig.auto_settle_sandbox)}
                        onChange={(e) => setGatewayConfig((p) => ({ ...p, auto_settle_sandbox: e.target.checked }))}
                        className="h-4 w-4 accent-[#FF5364]"
                      />
                    </label>

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={savingGateway}
                        className="btn-accent inline-flex h-9 items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-50 cursor-pointer"
                        data-testid="save-gateway-btn"
                      >
                        {savingGateway ? "Menyimpan..." : "Simpan Pengaturan Gateway"}
                      </button>
                    </div>
                  </form>
                </section>

                {/* Webhook & Env Key Status */}
                <section className="card p-5 sm:p-6 lg:col-span-2 flex flex-col justify-between space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-ink">Endpoint Webhook &amp; Kredensial Server</h3>
                    <p className="text-xs text-sub mt-0.5">
                      Daftarkan URL webhook di dashboard Midtrans atau Xendit agar status langganan workspace otomatis aktif setelah pembayaran lunas.
                    </p>

                    <div className="mt-4 space-y-3 text-xs">
                      <div className="rounded-xl border border-[var(--c-border)] bg-surface2/60 p-3">
                        <span className="block text-[11px] font-bold text-ink">Webhook Midtrans Snap</span>
                        <code className="mt-1 block break-all font-mono text-[11px] text-sub">
                          {webhookBase}/api/billing/webhook/midtrans
                        </code>
                        <p className="mt-1.5 text-[11px] font-semibold">
                          Server Key:{" "}
                          <span className={gatewayConfig.midtrans_server_key_configured ? "text-emerald-600" : "text-amber-600"}>
                            {gatewayConfig.midtrans_server_key_configured ? "Terpasang di Env Server" : "Mode Sandbox Lokal"}
                          </span>
                        </p>
                      </div>

                      <div className="rounded-xl border border-[var(--c-border)] bg-surface2/60 p-3">
                        <span className="block text-[11px] font-bold text-ink">Webhook Xendit Invoice</span>
                        <code className="mt-1 block break-all font-mono text-[11px] text-sub">
                          {webhookBase}/api/billing/webhook/xendit
                        </code>
                        <p className="mt-1.5 text-[11px] font-semibold">
                          Secret Key:{" "}
                          <span className={gatewayConfig.xendit_key_configured ? "text-emerald-600" : "text-amber-600"}>
                            {gatewayConfig.xendit_key_configured ? "Terpasang di Env Server" : "Mode Sandbox Lokal"}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              {/* Transaction Ledger */}
              <section className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-[var(--c-border)]">
                  <div>
                    <h2 className="text-sm font-bold text-ink">Riwayat Transaksi Langganan Lintas Workspace</h2>
                    <p className="text-xs text-sub mt-0.5">
                      Daftar seluruh order upgrade kuota &amp; pembayaran QRIS / Virtual Account / E-Wallet
                    </p>
                  </div>
                  <div className="text-xs font-bold tabular-nums text-ink">
                    Total Lunas: Rp {Number(totalPaidIdr || 0).toLocaleString("id-ID")}
                  </div>
                </div>

                {loadingPayments && transactions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-sub">Memuat riwayat transaksi...</div>
                ) : transactions.length === 0 ? (
                  <div className="p-10 text-center">
                    <Receipt size={26} className="mx-auto text-sub opacity-60 mb-2" />
                    <p className="text-sm font-bold text-ink">Belum ada transaksi langganan</p>
                    <p className="mt-1 text-xs text-sub">Transaksi checkout dari admin workspace akan muncul di tabel ini secara real-time.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--c-border)] bg-surface2/60 text-[11px] font-bold text-sub">
                          <th className="py-3 px-5">Order ID</th>
                          <th className="py-3 px-3">Workspace</th>
                          <th className="py-3 px-3">Paket &amp; Siklus</th>
                          <th className="py-3 px-3">Metode Lokal</th>
                          <th className="py-3 px-3 text-right">Nominal</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-5 text-right">Waktu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--c-border)] text-xs">
                        {transactions.map((tx) => (
                          <tr key={tx.id} className="hover:bg-surface2/40">
                            <td className="py-3 px-5 font-mono text-[11px] font-semibold text-ink">{tx.order_id}</td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-ink">{tx.room_name}</div>
                              <div className="text-[11px] text-sub">{tx.initiated_by_email}</div>
                            </td>
                            <td className="py-3 px-3 capitalize text-ink">
                              <span className="font-semibold">{tx.plan_name}</span>
                              <span className="text-sub"> · {tx.billing_cycle === "yearly" ? "Tahunan" : "Bulanan"}</span>
                            </td>
                            <td className="py-3 px-3 uppercase font-semibold text-sub">
                              {tx.payment_channel || tx.payment_method}
                            </td>
                            <td className="py-3 px-3 text-right font-bold tabular-nums text-ink">
                              {formatIdr(tx.amount_idr)}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap font-bold">
                              <span className={tx.status === "paid" ? "text-emerald-600" : tx.status === "pending" ? "text-amber-600" : "text-rose-600"}>
                                {tx.status === "paid" ? "Lunas" : tx.status === "pending" ? "Menunggu" : tx.status}
                              </span>
                            </td>
                            <td className="py-3 px-5 text-right tabular-nums text-sub">
                              {formatRelativeTime(tx.paid_at || tx.created_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: TRAFFIC & TELEMETRY */}
          {tab === "traffic" && (
            <div className="space-y-6">
              <TrafficChart24h series={overview?.traffic_24h} />
              <section className="card overflow-hidden">
                <div className="p-5 border-b border-[var(--c-border)]">
                  <h2 className="text-sm font-bold text-ink">Distribusi Trafik &amp; Kesehatan API per Room</h2>
                  <p className="text-xs text-sub mt-0.5">
                    Pantau beban request per room, koneksi WebSocket real-time, serta status respons 4xx dan 5xx
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--c-border)] bg-surface2/60 text-[11px] font-bold text-sub">
                        <th className="py-3 px-5">Workspace</th>
                        <th className="py-3 px-3 text-right">1 Jam Terakhir</th>
                        <th className="py-3 px-3 text-right">24 Jam</th>
                        <th className="py-3 px-3 text-right">Total Kumulatif</th>
                        <th className="py-3 px-3 text-right">Live WS</th>
                        <th className="py-3 px-3 text-right">Error 4xx</th>
                        <th className="py-3 px-3 text-right">Error 5xx</th>
                        <th className="py-3 px-5 text-right">Aktivitas Terakhir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--c-border)] text-xs tabular-nums">
                      {rooms.map((r) => (
                        <tr key={r.room_id} className="hover:bg-surface2/50">
                          <td className="py-3 px-5">
                            <span className="font-bold text-ink">{r.brand_name}</span>
                            <span className="ml-2 font-mono text-[11px] text-sub">{r.subdomain}</span>
                          </td>
                          <td className="py-3 px-3 text-right">{r.requests_1h.toLocaleString("id-ID")}</td>
                          <td className="py-3 px-3 text-right font-bold text-ink">{r.requests_24h.toLocaleString("id-ID")}</td>
                          <td className="py-3 px-3 text-right">{r.requests_total.toLocaleString("id-ID")}</td>
                          <td className="py-3 px-3 text-right">
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <Wifi size={12} /> {r.ws_connections}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right text-amber-600 font-semibold">{r.errors_4xx}</td>
                          <td className="py-3 px-3 text-right text-rose-600 font-semibold">{r.errors_5xx}</td>
                          <td className="py-3 px-5 text-right text-sub">
                            {formatRelativeTime(r.last_active_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: BACKUP & DISASTER RECOVERY */}
          {tab === "backups" && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-[var(--c-border)]">
                <div>
                  <h2 className="text-sm font-bold text-ink">Pusat Backup &amp; Pemulihan Data Lintas Room</h2>
                  <p className="text-xs text-sub mt-0.5">
                    Pilih room untuk membuat snapshot baru, mengunduh arsip JSON terisolasi, atau memulihkan data dari file backup
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedBackupRoomId}
                    onChange={(e) => setSelectedBackupRoomId(e.target.value)}
                    className="h-9 rounded-full border border-[var(--c-border)] bg-surface2 px-3.5 text-xs font-semibold text-ink"
                    data-testid="backup-room-selector"
                  >
                    {rooms.map((r) => (
                      <option key={r.room_id} value={r.room_id}>
                        {r.brand_name} ({r.room_id})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleTriggerRoomBackup(selectedBackupRoomId)}
                    disabled={runningBackupId === selectedBackupRoomId}
                    className="btn-accent inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-bold cursor-pointer"
                    data-testid="backup-selected-run-btn"
                  >
                    <Database size={13} />
                    {runningBackupId === selectedBackupRoomId ? "Menyimpan..." : "Buat Snapshot"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadBackup(selectedBackupRoomId)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface2 cursor-pointer"
                    data-testid="backup-selected-download-btn"
                  >
                    <Download size={13} />
                    Export Live JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    disabled={restoringRoom}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-amber-300 dark:border-amber-800 px-3.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                    data-testid="backup-restore-btn"
                  >
                    <Upload size={13} />
                    {restoringRoom ? "Memulihkan..." : "Restore JSON"}
                  </button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={handleRestoreFileChange}
                  />
                </div>
              </div>

              {loadingBackups ? (
                <div className="p-8 text-center text-xs text-sub">Memuat riwayat snapshot room...</div>
              ) : roomBackups.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-bold text-ink">Belum ada snapshot tersimpan untuk room ini</p>
                  <p className="mt-1 text-xs text-sub">Klik "Buat Snapshot" di atas untuk menyimpan salinan aman database room saat ini.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--c-border)] bg-surface2/60 text-[11px] font-bold text-sub">
                        <th className="py-3 px-5">Snapshot</th>
                        <th className="py-3 px-3">Pemicu</th>
                        <th className="py-3 px-3 text-right">Ukuran</th>
                        <th className="py-3 px-3">Ringkasan Data</th>
                        <th className="py-3 px-3">Waktu Dibuat</th>
                        <th className="py-3 px-5 text-right">Unduh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--c-border)] text-xs">
                      {roomBackups.map((snap) => (
                        <tr key={snap.id} className="hover:bg-surface2/50">
                          <td className="py-3 px-5 font-semibold text-ink">
                            {snap.label || snap.fileName || snap.id}
                            <div className="font-mono text-[10px] text-sub">{snap.relativePath || snap.id}</div>
                          </td>
                          <td className="py-3 px-3 capitalize text-sub">{snap.triggerType || "manual"}</td>
                          <td className="py-3 px-3 text-right tabular-nums text-ink font-semibold">{formatBytes(snap.sizeBytes || 0)}</td>
                          <td className="py-3 px-3 text-xs tabular-nums text-sub">
                            {snap.summary
                              ? `${snap.summary.users || 0} user · ${snap.summary.tasks || 0} task · ${snap.summary.messages || 0} msg`
                              : "-"}
                          </td>
                          <td className="py-3 px-3 text-xs tabular-nums text-sub">
                            {snap.createdAtIso ? new Date(snap.createdAtIso).toLocaleString("id-ID") : "-"}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDownloadBackup(selectedBackupRoomId, snap.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--c-border)] bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-surface2 cursor-pointer"
                            >
                              <Download size={12} />
                              JSON
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 6: GOVERNANCE & SAAS RECOMMENDATIONS */}
          {tab === "recommendations" && (
            <section className="card p-5 sm:p-6 space-y-4">
              <div className="border-b border-[var(--c-border)] pb-4">
                <h2 className="text-sm font-bold text-ink">Arsitektur &amp; Tata Kelola SaaS Multi-Room CIRCLESPACE</h2>
                <p className="text-xs text-sub mt-0.5">
                  Ringkasan kapabilitas monetisasi, batas kuota gratis 5 anggota, integrasi domain, serta keamanan platform saat menjual CIRCLESPACE sebagai layanan SaaS.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {SAAS_RECOMMENDATIONS.map((rec) => (
                  <div key={rec.id} className="border border-[var(--c-border)] bg-surface2/30 rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-sub">Prioritas: {rec.priority}</span>
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 size={12} />
                        {rec.status}
                      </span>
                    </div>
                    <h3 className="text-xs font-bold text-ink">{rec.title}</h3>
                    <p className="text-xs text-sub leading-relaxed">{rec.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Create / Edit SaaS Plan Modal */}
      <Dialog open={planModalOpen} onOpenChange={setPlanModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl bg-surface p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold text-ink">
              <Sparkles size={17} className="text-brand" />
              {planDraft.id ? `Edit Paket: ${planDraft.name}` : "Buat Paket Langganan SaaS Baru"}
            </DialogTitle>
            <DialogDescription className="text-xs text-sub">
              Atur kuota anggota, penyimpanan, dan harga paket secara dinamis.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSavePlan} className="space-y-3.5 pt-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Nama Paket *</label>
                <input
                  type="text"
                  required
                  value={planDraft.name}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Mis. Scale Up Team"
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs text-ink"
                  data-testid="plan-modal-name"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Slug Unik</label>
                <input
                  type="text"
                  disabled={Boolean(planDraft.id)}
                  value={planDraft.slug}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, slug: e.target.value }))}
                  placeholder="otomatis-dari-nama"
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 font-mono text-xs text-ink disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sub">Deskripsi Singkat (Tagline)</label>
              <input
                type="text"
                value={planDraft.tagline}
                onChange={(e) => setPlanDraft((p) => ({ ...p, tagline: e.target.value }))}
                placeholder="Cocok untuk tim operasional menengah"
                className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs text-ink"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Harga Bulanan (IDR)</label>
                <input
                  type="number"
                  min={0}
                  value={planDraft.monthly_price_idr}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, monthly_price_idr: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs tabular-nums text-ink"
                  data-testid="plan-modal-monthly"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Harga Tahunan (IDR)</label>
                <input
                  type="number"
                  min={0}
                  value={planDraft.yearly_price_idr}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, yearly_price_idr: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs tabular-nums text-ink"
                  data-testid="plan-modal-yearly"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Kuota Anggota *</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  required
                  value={planDraft.max_users}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, max_users: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs tabular-nums text-ink"
                  data-testid="plan-modal-max-users"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Storage (MB) *</label>
                <input
                  type="number"
                  min={50}
                  max={1048576}
                  required
                  value={planDraft.storage_quota_mb}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, storage_quota_mb: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs tabular-nums text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-sub">Label Highlight</label>
                <input
                  type="text"
                  value={planDraft.badge}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, badge: e.target.value }))}
                  placeholder="Mis. Populer"
                  className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 text-xs text-ink"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sub">Daftar Fitur (1 baris = 1 poin)</label>
              <textarea
                rows={4}
                value={planDraft.featuresText}
                onChange={(e) => setPlanDraft((p) => ({ ...p, featuresText: e.target.value }))}
                placeholder={"Hingga 25 anggota aktif\nPenyimpanan 5 GB\nSinkronisasi Google Drive & Calendar penuh"}
                className="w-full rounded-xl border border-[var(--c-border)] bg-surface2 p-3 text-xs text-ink"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={planDraft.highlight}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, highlight: e.target.checked }))}
                  className="h-4 w-4 accent-[#FF5364]"
                />
                Sorot sebagai Rekomendasi Utama
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={planDraft.is_active}
                  onChange={(e) => setPlanDraft((p) => ({ ...p, is_active: e.target.checked }))}
                  className="h-4 w-4 accent-[#FF5364]"
                />
                Tampilkan ke User (Aktif)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="h-9 rounded-full border border-[var(--c-border)] px-4 text-xs font-semibold text-ink hover:bg-surface2 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="btn-accent h-9 px-5 text-xs font-bold disabled:opacity-50 cursor-pointer"
                data-testid="plan-modal-submit"
              >
                {savingPlan ? "Menyimpan..." : "Simpan Paket"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Room Inspector Modal */}
      <Dialog open={Boolean(inspectRoomId)} onOpenChange={(open) => !open && setInspectRoomId("")}>
        <DialogContent className="max-w-2xl rounded-2xl bg-surface p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-ink">
              Detail &amp; Kuota Room: {inspectData?.room?.brand_name || inspectRoomId}
            </DialogTitle>
            <DialogDescription className="text-xs text-sub">
              Atur paket langganan, batas pengguna, domain khusus, dan pantau daftar akun serta backup di room ini.
            </DialogDescription>
          </DialogHeader>

          {loadingInspect ? (
            <div className="py-10 text-center text-xs text-sub">Memuat detail room...</div>
          ) : inspectData ? (
            <div className="space-y-5 pt-2">
              <form onSubmit={handleSaveRoomConfig} className="grid gap-3 sm:grid-cols-2 border border-[var(--c-border)] rounded-2xl p-4">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-sub">Paket SaaS</label>
                  <select
                    value={roomConfigDraft.plan}
                    onChange={(e) => handleRoomPlanSelectChange(e.target.value)}
                    className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 text-xs font-semibold text-ink"
                  >
                    {planSelectOptions.map((opt) => (
                      <option key={opt.slug} value={opt.slug}>
                        {opt.name} ({opt.max_users} user)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-sub">Maks. Pengguna</label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={roomConfigDraft.max_users}
                      onChange={(e) => setRoomConfigDraft((p) => ({ ...p, max_users: e.target.value }))}
                      className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 text-xs tabular-nums text-ink"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-sub">Kuota Storage (MB)</label>
                    <input
                      type="number"
                      min={50}
                      max={1048576}
                      value={roomConfigDraft.storage_quota_mb}
                      onChange={(e) => setRoomConfigDraft((p) => ({ ...p, storage_quota_mb: e.target.value }))}
                      className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 text-xs tabular-nums text-ink"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-sub">URL Slug Workspace (/w/slug)</label>
                  <input
                    type="text"
                    value={roomConfigDraft.subdomain}
                    onChange={(e) => setRoomConfigDraft((p) => ({ ...p, subdomain: e.target.value }))}
                    className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 font-mono text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-sub">Domain Khusus (Custom Domain CNAME)</label>
                  <input
                    type="text"
                    value={roomConfigDraft.custom_domain}
                    onChange={(e) => setRoomConfigDraft((p) => ({ ...p, custom_domain: e.target.value }))}
                    placeholder="portal.klien.co.id"
                    className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 font-mono text-xs text-ink"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-sub">Catatan Internal Owner</label>
                  <input
                    type="text"
                    value={roomConfigDraft.notes}
                    onChange={(e) => setRoomConfigDraft((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Mis. Kontrak tahunan hingga Des 2026 / PIC klien"
                    className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-2.5 text-xs text-ink"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-between pt-1">
                  <span className="text-[11px] tabular-nums text-sub">
                    Storage: DB {formatBytes(inspectData.storage?.db_bytes)} · Upload {formatBytes(inspectData.storage?.uploads_bytes)} ({inspectData.storage?.uploads_files_count || 0} file)
                  </span>
                  <button
                    type="submit"
                    disabled={savingRoomConfig}
                    className="btn-accent h-8 px-4 text-xs font-bold cursor-pointer"
                  >
                    {savingRoomConfig ? "Menyimpan..." : "Simpan Pengaturan"}
                  </button>
                </div>
              </form>

              <div>
                <h3 className="text-xs font-bold text-ink mb-2">
                  Pengguna Terdaftar ({inspectData.users?.length || 0})
                </h3>
                <div className="max-h-48 overflow-y-auto border border-[var(--c-border)] rounded-xl divide-y divide-[var(--c-border)] text-xs">
                  {(inspectData.users || []).map((u) => (
                    <div key={u.user_id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{u.name}</p>
                        <p className="text-[11px] text-sub truncate">{u.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] font-bold uppercase text-ink">{u.role}</p>
                        <p className="text-[10px] text-sub">Login: {formatRelativeTime(u.last_login_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Delete Room Confirmation Dialog */}
      <Dialog open={Boolean(deleteTargetRoom)} onOpenChange={(open) => !open && setDeleteTargetRoom(null)}>
        <DialogContent className="max-w-md rounded-2xl bg-surface p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold text-rose-600">
              <ShieldAlert size={18} />
              Hapus Room Permanen
            </DialogTitle>
            <DialogDescription className="text-xs text-sub">
              Database, pesan, tugas, file unggahan, dan backup milik room <strong>{deleteTargetRoom?.brand_name}</strong> akan dihapus permanen. Unduh backup JSON terlebih dahulu bila diperlukan.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDeleteRoomConfirm} className="space-y-4 pt-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-sub">
                Ketik <code className="font-mono font-bold text-rose-600">{deleteTargetRoom?.room_id}</code> untuk konfirmasi:
              </label>
              <input
                type="text"
                required
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTargetRoom?.room_id || ""}
                className="h-9 w-full rounded-xl border border-[var(--c-border)] bg-surface2 px-3 font-mono text-xs text-ink outline-none focus:border-rose-500"
                data-testid="confirm-delete-room-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetRoom(null)}
                className="h-9 rounded-full border border-[var(--c-border)] px-4 text-xs font-semibold text-ink cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={deletingRoom || deleteConfirmText.trim() !== deleteTargetRoom?.room_id}
                className="h-9 rounded-full bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                data-testid="confirm-delete-room-submit"
              >
                {deletingRoom ? "Menghapus..." : "Hapus Permanen"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
