import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ShieldCheck,
  Sparkles,
  MessageCircle,
  CheckSquare,
  Users,
  Mail,
  Building2,
  CheckCircle2,
  ArrowRight,
  ShieldAlert,
  Check,
  Upload,
  KeyRound,
  Globe,
  Plus,
  Link2,
  AlertCircle,
  Layers,
  Image as ImageIcon,
  LogOut,
  Ticket,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { api, errMsg, publicLoginImageUrl, setAuthToken, setAuthUserId } from "../lib/api";
import {
  DEFAULT_ROOM_ID,
  DEFAULT_SUBDOMAIN_ROOT,
  appendRoomQuery,
  cacheRoomHostMapping,
  getRoomDisplayHost,
  getRoomPortalUrl,
  normalizeCustomDomainClient,
  sanitizeRoomSubdomain,
} from "../lib/roomContext";
import { Avatar } from "../components/common";
import { googleBasicSignIn, setManualGoogleAuth } from "../lib/auth";
import { getTranslation } from "../lib/i18n";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../components/ui/dialog";
import { Switch } from "../components/ui/switch";
import { attemptAutoHydrateServer, syncWorkspaceMirror, upsertAccountInVault } from "../lib/persistentMirror";

const STATUS_MSG = {
  pending: "Akun Anda sedang dalam proses peninjauan & approval oleh Super Admin. Anda akan bisa masuk setelah akun disetujui.",
  inactive: "Akun Anda telah dinonaktifkan. Silakan hubungi Workspace Administrator.",
  not_allowed: "Akun ini tidak memiliki izin untuk bergabung dengan workspace.",
  error: "Proses masuk gagal. Silakan coba beberapa saat lagi.",
};

const DEFAULT_LOGIN_IMG = "/assets/aistudio/SIGN_DEPAN_2_86dd649d.jpg";
const DEFAULT_WORKSPACE_LOGO = "/assets/aistudio/657343220_18309991366279811_6828424809008890253_n_c00cf220.png";

const INITIAL_ROOM_FORM = {
  brand_name: "CIRCLESPACE",
  name: "",
  tagline: "Enterprise Collaboration & Management",
  description: "",
  org_levels: "Executive, Division, Department, Team",
  divisions: "Management, Marketing, Sales, IT, Finance, Legal, HRGA",
  logo_file_id: null,
  favicon_file_id: null,
  login_image_file_id: null,
  subdomain: "",
  custom_domain: "",
  allowed_domains: "",
  auto_join_domain: true,
  require_approval: true,
  admin_name: "",
  admin_email: "",
};

const resolvePublicLogoSrc = (fileId, roomId) => {
  if (!fileId || fileId === "default_workspace_logo") return DEFAULT_WORKSPACE_LOGO;
  return appendRoomQuery(`/api/public/logo/${fileId}`, roomId);
};

function formatLastSignIn(iso) {
  if (!iso) return "Belum ada riwayat masuk";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "Belum ada riwayat masuk";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Terakhir masuk baru saja";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Terakhir masuk ${mins} menit lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Terakhir masuk ${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Terakhir masuk ${days} hari lalu`;
  const months = Math.max(1, Math.floor(days / 30));
  return `Terakhir masuk ${months} bulan lalu`;
}

function GoogleIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function Floating({ image, t }) {
  const src = image && image !== "default_login_bg" ? publicLoginImageUrl(image) : DEFAULT_LOGIN_IMG;
  const heroCards = [
    [MessageCircle, t("auth_hero_card_1", "Pesan & Panggilan")],
    [CheckSquare, t("auth_hero_card_2", "Tugas & Proyek")],
    [Users, t("auth_hero_card_3", "Tim & Organisasi")],
  ];
  return (
    <div className="relative hidden lg:flex lg:h-full flex-1 overflow-hidden rounded-[32px] bg-[#20283B] p-10 text-white shrink-0" data-testid="login-hero">
      <img src={src} alt="Login background" onError={(e) => { e.currentTarget.src = DEFAULT_LOGIN_IMG; }} className="absolute inset-0 h-full w-full object-cover" data-testid="login-hero-image" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#20283B]/90 via-[#20283B]/30 to-transparent" />
      <div className="relative z-10 flex w-full flex-col justify-between">
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white/20 px-4 py-1.5 text-sm font-medium backdrop-blur" data-testid="login-hero-badge">
          <Sparkles size={14} />
          {t("auth_hero_badge", "Satu Workspace. Satu Lingkaran Kolaborasi.")}
        </span>
        <div>
          <h2 className="max-w-md text-5xl font-extrabold leading-[1.05] tracking-tight" data-testid="login-hero-title">
            {t("auth_hero_title", "Satukan Tim, Percepat Eksekusi.")}
          </h2>
          <p className="mt-4 max-w-md text-white/85" data-testid="login-hero-subtitle">
            {t("auth_hero_subtitle", "Satu ruang kerja terpadu untuk komunikasi tim, manajemen tugas, dan kontrol operasional perusahaan.")}
          </p>
          <div className="mt-10 grid max-w-lg grid-cols-3 gap-3">
            {heroCards.map(([I, label], i) => (
              <div key={i} className="animate-float rounded-3xl bg-white/90 p-4 text-[#20283B] shadow-xl" style={{ animationDelay: `${i * 0.8}s` }}>
                <I size={20} className="text-[#FF5364]" /><p className="mt-6 text-sm font-semibold">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const { session, setSession, ws, activeRoomId, switchRoom } = useApp();
  const [params] = useSearchParams();
  const [brand, setBrand] = useState({});
  const [resolvedRoomMeta, setResolvedRoomMeta] = useState(null);

  // Create Room Dialog state
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [roomForm, setRoomForm] = useState(INITIAL_ROOM_FORM);
  const [subdomainTouched, setSubdomainTouched] = useState(false);
  const [roomDomainCheck, setRoomDomainCheck] = useState(null);
  const [checkingRoomDomain, setCheckingRoomDomain] = useState(false);
  const [uploadingRoomAsset, setUploadingRoomAsset] = useState("");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [subdomainRoot, setSubdomainRoot] = useState(DEFAULT_SUBDOMAIN_ROOT);
  const status = params.get("status");
  const inviteTokenParam = params.get("invite") || "";
  const [verifiedInvite, setVerifiedInvite] = useState(null);

  const effectiveCopy = {
    ...(ws?.custom_copywriting || {}),
    ...(brand?.custom_copywriting || {}),
  };
  const t = (key, fallback) => getTranslation(key, effectiveCopy, fallback);

  // Google-only authentication state: 'google' | 'workspaces'
  const hasExplicitRoomParam = Boolean(params.get("room"));
  const [loginStep, setLoginStep] = useState("google");
  const [busyGoogle, setBusyGoogle] = useState(false);
  const [launchingRoomId, setLaunchingRoomId] = useState("");
  const [googleProfile, setGoogleProfile] = useState(null); // { email, name, picture, idToken }
  const [discoveredWorkspaces, setDiscoveredWorkspaces] = useState([]);
  const [loginAlert, setLoginAlert] = useState(null);

  // Join by Room Invite Code state
  const [inviteCode, setInviteCode] = useState("");
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [showExtraCodeBox, setShowExtraCodeBox] = useState(false);

  // Request Access confirmation state (if requesting access to a specific room)
  const [requestingAccess, setRequestingAccess] = useState(false);
  const [successDialog, setSuccessDialog] = useState(false);
  const [registeredData, setRegisteredData] = useState(null);

  // Google email fallback modal state (for iframe / blocked popup / Error 403)
  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [googleFallbackReason, setGoogleFallbackReason] = useState("");
  const [googleFallbackForm, setGoogleFallbackForm] = useState({ email: "", name: "" });

  useEffect(() => {
    if (!inviteTokenParam) {
      setVerifiedInvite(null);
      return;
    }
    api
      .get("/public/invitations/verify", { params: { token: inviteTokenParam } })
      .then((r) => {
        if (r.data?.valid) {
          setVerifiedInvite(r.data);
        }
      })
      .catch((err) => {
        setVerifiedInvite(null);
        const msg = err?.response?.data?.detail;
        if (msg) setLoginAlert(msg);
      });
  }, [inviteTokenParam]);

  useEffect(() => {
    let active = true;
    const applyBrandData = (data) => {
      if (!active || !data) return;
      setBrand(data);
      cacheRoomHostMapping(data);
    };

    api.get("/public/rooms/resolve").then((r) => {
      if (!active) return;
      if (r.data?.subdomain_root) setSubdomainRoot(r.data.subdomain_root);
      if (r.data?.room) {
        setResolvedRoomMeta(r.data.room);
        cacheRoomHostMapping(r.data.room);
      }
      if (r.data?.branding) {
        applyBrandData(r.data.branding);
      }
    }).catch(() => {});

    api.get("/public/branding").then((r) => applyBrandData(r.data)).catch(() => {});
    attemptAutoHydrateServer(api).then((restored) => {
      if (restored && active) {
        api.get("/public/branding").then((r) => applyBrandData(r.data)).catch(() => {});
      }
    }).catch(() => false);
    return () => { active = false; };
  }, [activeRoomId]);

  useEffect(() => {
    const roomTitle = brand?.name || brand?.brand_name || resolvedRoomMeta?.name || resolvedRoomMeta?.brand_name || "CIRCLESPACE";
    document.title = `${roomTitle} — Masuk`;
    const favId = brand?.favicon_file_id || brand?.logo_file_id;
    const favHref = favId && favId !== "default_workspace_logo" ? appendRoomQuery(`/api/public/logo/${favId}`, activeRoomId) : DEFAULT_WORKSPACE_LOGO;
    let iconLink = document.querySelector("link[rel='icon']");
    if (!iconLink) {
      iconLink = document.createElement("link");
      iconLink.rel = "icon";
      document.head.appendChild(iconLink);
    }
    iconLink.href = favHref;
  }, [brand?.brand_name, brand?.name, brand?.favicon_file_id, brand?.logo_file_id, resolvedRoomMeta?.brand_name, resolvedRoomMeta?.name, activeRoomId]);

  useEffect(() => {
    if (!createRoomOpen) return undefined;
    const cleanSub = sanitizeRoomSubdomain(roomForm.subdomain);
    const cleanDom = normalizeCustomDomainClient(roomForm.custom_domain);
    if (!cleanSub && !cleanDom) {
      setRoomDomainCheck(null);
      setCheckingRoomDomain(false);
      return undefined;
    }
    setCheckingRoomDomain(true);
    const timer = setTimeout(() => {
      api
        .get("/public/rooms/check-subdomain", {
          params: {
            subdomain: cleanSub || undefined,
            custom_domain: cleanDom || undefined,
          },
        })
        .then((r) => {
          const d = r.data || {};
          const available = d.subdomain_available !== false && d.custom_domain_available !== false;
          const detail = [d.subdomain_detail, d.custom_domain_detail].filter(Boolean).join(" • ");
          setRoomDomainCheck({ ...d, available, detail });
        })
        .catch(() => {})
        .finally(() => setCheckingRoomDomain(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [createRoomOpen, roomForm.subdomain, roomForm.custom_domain]);

  if (session?.user?.user_id) return <Navigate to="/" replace />;

  const signIntoSpecificRoom = async (roomMeta, profile, mode = "login") => {
    const targetRoomId = roomMeta?.room_id || activeRoomId || DEFAULT_ROOM_ID;
    if (roomMeta?.room_id) {
      cacheRoomHostMapping(roomMeta);
      switchRoom(roomMeta.room_id, roomMeta);
    }
    const { data } = await api.post(
      "/auth/google",
      {
        email: profile.email,
        name: profile.name,
        picture: profile.picture || undefined,
        mode,
        idToken: profile.idToken || undefined,
        invite_token: inviteTokenParam || undefined,
      },
      {
        headers: { "X-Room-Id": targetRoomId },
      }
    );
    if (data?.account_vault_entry || data?.user) {
      upsertAccountInVault(data.account_vault_entry || data.user);
    }
    if (data?.status === "registered_pending") {
      setRegisteredData({
        name: data.user?.name || profile.name,
        email: data.user?.email || profile.email,
        department: data.user?.department || "Marketing",
        avatar: data.user?.avatar || profile.picture,
      });
      setSuccessDialog(true);
      toast.success(data.detail || "Permintaan akses akun Google berhasil diajukan!");
      return;
    }
    if (data?.user) {
      if (data?.token) setAuthToken(data.token);
      if (data?.user?.user_id) setAuthUserId(data.user.user_id);
      setManualGoogleAuth(data.user);
      setSession({
        ...data,
        room: roomMeta || data.room,
      });
      syncWorkspaceMirror(api, true).catch(() => {});
      toast.success(
        data.user.needs_onboarding
          ? "Berhasil masuk! Silakan lengkapi profil & pilih divisi Anda."
          : "Berhasil masuk menggunakan Google!"
      );
    }
  };

  const proceedAfterGoogleAuth = async (profile) => {
    const cleanEmail = String(profile?.email || "").toLowerCase().trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return toast.error("Masukkan alamat email Google yang valid.");
    }
    const normalizedProfile = {
      email: cleanEmail,
      name: String(profile?.name || cleanEmail.split("@")[0]).trim(),
      picture: profile?.picture || "",
      idToken: profile?.idToken || null,
    };

    setBusyGoogle(true);
    setLoginAlert(null);
    try {
      const { data } = await api.post("/public/auth/discover-workspaces", { email: cleanEmail });
      const list = Array.isArray(data?.workspaces) ? data.workspaces : [];
      setGoogleProfile(normalizedProfile);
      setDiscoveredWorkspaces(list);
      setGoogleModalOpen(false);

      // If user opened a dedicated room link (?room=...) or valid invite link, sign straight in
      if (hasExplicitRoomParam || (verifiedInvite && verifiedInvite.room_id)) {
        const targetId = verifiedInvite?.room_id || activeRoomId;
        const directMatch = list.find((w) => w.room_id === targetId);
        if (directMatch && directMatch.status !== "suspended" && (directMatch.user_status === "active" || verifiedInvite)) {
          await signIntoSpecificRoom(directMatch, normalizedProfile, "login");
          return;
        }
        if (verifiedInvite && verifiedInvite.room_id) {
          await signIntoSpecificRoom({ room_id: verifiedInvite.room_id, name: verifiedInvite.workspace_name }, normalizedProfile, "login");
          return;
        }
      }

      setLoginStep("workspaces");
    } catch (err) {
      const msg = err?.response?.data?.detail || errMsg(err, "Gagal memeriksa workspace akun Google Anda");
      setLoginAlert(msg);
      toast.error(msg);
    } finally {
      setBusyGoogle(false);
    }
  };

  const handleGoogleLoginClick = async () => {
    setBusyGoogle(true);
    setLoginAlert(null);
    let errReason = "";
    try {
      const res = await googleBasicSignIn();
      if (res?.user?.email) {
        let idToken = null;
        try {
          if (typeof res.user.getIdToken === "function") {
            idToken = await res.user.getIdToken();
          }
        } catch {}
        await proceedAfterGoogleAuth({
          email: res.user.email,
          name: res.user.displayName || res.user.email.split("@")[0],
          picture: res.user.photoURL || "",
          idToken,
        });
        return;
      }
    } catch (err) {
      errReason = String(err?.code || err?.message || "generic");
    } finally {
      setBusyGoogle(false);
    }

    setGoogleFallbackReason(errReason || "generic");
    setGoogleFallbackForm({
      email: googleProfile?.email || verifiedInvite?.email || "",
      name: googleProfile?.name || "",
    });
    setGoogleModalOpen(true);
  };

  const openGoogleFallbackModal = (reason = "") => {
    setGoogleFallbackReason(reason);
    setGoogleFallbackForm({
      email: googleProfile?.email || verifiedInvite?.email || "",
      name: googleProfile?.name || "",
    });
    setGoogleModalOpen(true);
  };

  const handleLaunchWorkspaceCard = async (wsItem) => {
    if (!wsItem || !googleProfile) return;
    if (wsItem.status === "suspended") {
      return toast.error(`Workspace "${wsItem.name || wsItem.brand_name}" sedang ditangguhkan oleh administrator platform.`);
    }
    setLaunchingRoomId(wsItem.room_id);
    setLoginAlert(null);
    try {
      await signIntoSpecificRoom(wsItem, googleProfile, "login");
    } catch (err) {
      const respData = err?.response?.data;
      if (err?.response?.status === 402 || respData?.error_code === "QUOTA_EXCEEDED") {
        const msg = respData?.detail || "Kuota anggota workspace telah penuh (maks. 5 anggota pada paket Free). Hubungi Super Admin workspace untuk upgrade paket.";
        setLoginAlert(msg);
        toast.error(msg);
      } else if (respData?.status === "pending") {
        const msg = respData.detail || "Akun Google Anda di room ini masih menunggu persetujuan Super Admin.";
        setLoginAlert(msg);
        toast.warning(msg);
      } else {
        const msg = respData?.detail || errMsg(err, "Gagal masuk ke workspace");
        setLoginAlert(msg);
        toast.error(msg);
      }
    } finally {
      setLaunchingRoomId("");
    }
  };

  const handleJoinWithInviteCode = async (e) => {
    e.preventDefault();
    if (!googleProfile?.email) {
      return toast.error("Silakan masuk dengan akun Google terlebih dahulu.");
    }
    const cleanCode = inviteCode.trim().toUpperCase();
    if (!cleanCode || cleanCode.length < 4) {
      return toast.error("Masukkan kode undangan room dari Admin perusahaan Anda.");
    }
    setJoiningByCode(true);
    setLoginAlert(null);
    try {
      const { data } = await api.post("/public/rooms/join-with-code", {
        invite_code: cleanCode,
        email: googleProfile.email,
        name: googleProfile.name,
        picture: googleProfile.picture || undefined,
        idToken: googleProfile.idToken || undefined,
      });
      const joinedRoom = data?.room;
      if (joinedRoom?.room_id) {
        cacheRoomHostMapping(joinedRoom);
        switchRoom(joinedRoom.room_id, joinedRoom);
      }
      if (data?.token) setAuthToken(data.token);
      if (data?.user?.user_id) setAuthUserId(data.user.user_id);
      if (data?.account_vault_entry || data?.user) {
        upsertAccountInVault(data.account_vault_entry || data.user);
      }
      if (data?.user) {
        setManualGoogleAuth(data.user);
      }
      setSession({
        token: data.token,
        user: data.user,
        account_vault_entry: data.account_vault_entry || data.user,
        workspace: data.workspace,
        prefs: data.prefs || { theme_mode: "light" },
        room: joinedRoom,
      });
      syncWorkspaceMirror(api, true).catch(() => {});
      toast.success(`Berhasil bergabung ke ${joinedRoom?.name || joinedRoom?.brand_name || "CIRCLESPACE"}! Lengkapi data onboarding Anda.`);
    } catch (err) {
      const respData = err?.response?.data;
      const msg =
        err?.response?.status === 402 || respData?.error_code === "QUOTA_EXCEEDED"
          ? respData?.detail || "Kuota anggota room telah penuh (maks. 5 anggota pada paket Free). Hubungi Admin room untuk upgrade paket."
          : respData?.detail || errMsg(err, "Kode undangan room tidak valid");
      setLoginAlert(msg);
      toast.error(msg);
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleRequestRoomAccess = async () => {
    if (!googleProfile?.email) return;
    setRequestingAccess(true);
    setLoginAlert(null);
    try {
      await signIntoSpecificRoom(currentRoomDisplay, googleProfile, "signup");
    } catch (err) {
      const respData = err?.response?.data;
      if (err?.response?.status === 402 || respData?.error_code === "QUOTA_EXCEEDED") {
        const msg = respData?.detail || "Kuota anggota workspace telah penuh (maks. 5 anggota pada paket Free). Hubungi Super Admin untuk upgrade paket.";
        setLoginAlert(msg);
        toast.error(msg);
      } else if (respData?.status === "pending") {
        const msg = respData.detail || "Permintaan akses Anda sedang menunggu persetujuan Super Admin.";
        setLoginAlert(msg);
        toast.warning(msg);
      } else {
        toast.error(respData?.detail || errMsg(err, "Gagal mengajukan akses ke room ini"));
      }
    } finally {
      setRequestingAccess(false);
    }
  };

  const openCreateRoomModal = (prefillProfile = null) => {
    const prof = prefillProfile && prefillProfile.email ? prefillProfile : googleProfile;
    setRoomForm({
      ...INITIAL_ROOM_FORM,
      brand_name: "CIRCLESPACE",
      admin_name: prof?.name || "",
      admin_email: prof?.email || "",
    });
    setSubdomainTouched(false);
    setRoomDomainCheck(null);
    setCreateRoomOpen(true);
  };

  const handleRoomAssetUpload = async (fieldKey, file) => {
    if (!file) return;
    setUploadingRoomAsset(fieldKey);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await api.post("/public/rooms/upload-asset", fd);
      if (data?.id) {
        setRoomForm((prev) => ({ ...prev, [fieldKey]: data.id }));
        toast.success("Aset branding room berhasil diunggah!");
      }
    } catch (err) {
      toast.error(errMsg(err, "Gagal mengunggah gambar room"));
    } finally {
      setUploadingRoomAsset("");
    }
  };

  const handleCreateRoomSubmit = async (e) => {
    e.preventDefault();
    const cleanBrand = "CIRCLESPACE";
    const cleanName = roomForm.name.trim();
    const cleanSub = sanitizeRoomSubdomain(roomForm.subdomain || cleanName);
    const cleanCustomDom = normalizeCustomDomainClient(roomForm.custom_domain);
    const cleanEmail = roomForm.admin_email.trim().toLowerCase();

    if (!cleanName) {
      return toast.error("Nama Workspace wajib diisi.");
    }
    if (!cleanSub || cleanSub.length < 2) {
      return toast.error("Slug URL workspace minimal 2 karakter (huruf kecil, angka, atau tanda hubung).");
    }
    if (roomDomainCheck && roomDomainCheck.available === false) {
      return toast.error(roomDomainCheck.detail || "Slug URL atau domain khusus sudah digunakan.");
    }
    if (!roomForm.admin_name.trim() || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return toast.error("Nama lengkap dan email Google Super Admin wajib diisi dengan valid.");
    }

    setCreatingRoom(true);
    try {
      const allowedList = String(roomForm.allowed_domains || "")
        .split(",")
        .map((x) => x.trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean);

      const { data } = await api.post("/public/rooms", {
        brand_name: cleanBrand,
        name: cleanName,
        tagline: roomForm.tagline.trim() || "Enterprise Collaboration & Management",
        description: roomForm.description.trim(),
        org_levels: String(roomForm.org_levels || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        divisions: String(roomForm.divisions || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        logo_file_id: roomForm.logo_file_id,
        favicon_file_id: roomForm.favicon_file_id,
        login_image_file_id: roomForm.login_image_file_id,
        subdomain: cleanSub,
        custom_domain: cleanCustomDom || null,
        allowed_domains: allowedList,
        auto_join_domain: roomForm.auto_join_domain,
        require_approval: roomForm.require_approval,
        admin_name: roomForm.admin_name.trim(),
        admin_email: cleanEmail,
        admin_picture: googleProfile?.picture || undefined,
        idToken: googleProfile?.email === cleanEmail ? googleProfile?.idToken : undefined,
        auth_provider: "google",
      });

      const createdRoom = data?.room || {
        room_id: cleanSub,
        subdomain: cleanSub,
        custom_domain: cleanCustomDom || null,
        brand_name: cleanBrand,
        name: cleanName,
      };
      cacheRoomHostMapping(createdRoom);
      if (data?.workspace) cacheRoomHostMapping(data.workspace);

      switchRoom(createdRoom.room_id, createdRoom);
      if (data?.token) setAuthToken(data.token);
      if (data?.user?.user_id) setAuthUserId(data.user.user_id);
      if (data?.account_vault_entry || data?.user) {
        upsertAccountInVault(data.account_vault_entry || data.user);
      }
      if (data?.user) {
        setManualGoogleAuth(data.user);
      }

      setCreateRoomOpen(false);
      setSession({
        token: data.token,
        user: data.user,
        account_vault_entry: data.account_vault_entry || data.user,
        workspace: data.workspace,
        prefs: data.prefs || { theme_mode: "light" },
        room: createdRoom,
      });
      syncWorkspaceMirror(api, true).catch(() => {});
      toast.success(`Workspace "${cleanName}" di CIRCLESPACE siap digunakan! Selamat datang, ${data?.user?.name || "Admin"}.`);
    } catch (err) {
      toast.error(errMsg(err, "Gagal membuat room workspace baru"));
    } finally {
      setCreatingRoom(false);
    }
  };

  const currentRoomDisplay = {
    room_id: brand?.room_id || resolvedRoomMeta?.room_id || activeRoomId || DEFAULT_ROOM_ID,
    subdomain: brand?.subdomain || resolvedRoomMeta?.subdomain || (activeRoomId === DEFAULT_ROOM_ID ? "asliri" : activeRoomId),
    custom_domain: brand?.custom_domain ?? resolvedRoomMeta?.custom_domain ?? null,
    brand_name: "CIRCLESPACE",
    logo_file_id: brand?.logo_file_id || resolvedRoomMeta?.logo_file_id || "default_workspace_logo",
  };

  const loginHeadline = t(
    "auth_login_headline",
    activeRoomId === DEFAULT_ROOM_ID
      ? "CIRCLESPACE"
      : (brand?.name || currentRoomDisplay.brand_name || "CIRCLESPACE")
  );

  return (
    <div className="flex min-h-dvh lg:h-dvh lg:overflow-hidden bg-background p-2.5 sm:p-5">
      <Floating image={brand.login_image_file_id} t={t} />
      <div className="flex flex-1 flex-col items-center justify-start lg:h-full lg:overflow-y-auto scroll-thin px-2.5 py-4 sm:px-4 sm:py-6 lg:max-w-[620px]">
        <div className="my-auto w-full max-w-md py-2 sm:py-4 animate-rise">
          {/* Workspace Brand Bar + Create Room Trigger */}
          <div className="mb-6" data-testid="login-room-bar">
            <div className="flex items-center justify-between gap-2.5 rounded-2xl border bg-surface2/80 p-2.5 shadow-2xs">
              <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1">
                <img
                  src={resolvePublicLogoSrc(currentRoomDisplay.logo_file_id, currentRoomDisplay.room_id)}
                  alt={loginHeadline}
                  className="h-9 w-9 shrink-0 rounded-xl border bg-surface object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold tracking-tight text-ink leading-tight" data-testid="login-brand-headline">
                    {loginHeadline}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openCreateRoomModal()}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-brand px-3 text-[11px] font-bold text-white shadow-xs transition-opacity hover:opacity-90 cursor-pointer"
                data-testid="create-room-btn"
              >
                <Plus size={14} />
                <span>Buat Room</span>
              </button>
            </div>
          </div>

          {/* URL Status Message if present */}
          {status && (
            <div className="mb-5 rounded-2xl border bg-soft-yellow p-3.5 text-xs text-amber-900 dark:text-amber-100 flex items-start gap-2.5 leading-relaxed" data-testid="login-status-message">
              <ShieldAlert size={17} className="shrink-0 mt-0.5 text-amber-600" />
              <span>
                {status === "pending"
                  ? t("auth_status_pending", STATUS_MSG.pending)
                  : status === "inactive"
                  ? t("auth_status_inactive", STATUS_MSG.inactive)
                  : status === "not_allowed"
                  ? t("auth_status_not_allowed", STATUS_MSG.not_allowed)
                  : t("auth_status_error", STATUS_MSG.error)}
              </span>
            </div>
          )}

          {/* Verified Email Invitation Banner */}
          {verifiedInvite && (
            <div className="mb-5 rounded-2xl border border-emerald-200 bg-soft-green p-3.5 text-xs text-emerald-950 dark:border-emerald-900/50 dark:text-emerald-100 flex items-start gap-2.5 leading-relaxed" data-testid="login-invite-banner">
              <Mail size={17} className="shrink-0 mt-0.5 text-emerald-600" />
              <div>
                <p className="font-bold">Undangan Resmi ke {verifiedInvite.workspace_name}</p>
                <p className="mt-0.5">
                  Anda diundang sebagai <b>{verifiedInvite.role}</b> untuk email <span className="font-mono font-semibold">{verifiedInvite.email}</span>. Masuk dengan Google untuk langsung bergabung.
                </p>
              </div>
            </div>
          )}

          {/* Alert Message */}
          {loginAlert && (
            <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 leading-relaxed animate-fadeIn">
              <ShieldAlert size={17} className="shrink-0 mt-0.5 text-amber-600" />
              <span>{loginAlert}</span>
            </div>
          )}

          {/* STEP 1: GOOGLE-ONLY SIGN IN */}
          {loginStep === "google" && (
            <div className="space-y-5 animate-fadeIn" data-testid="login-google-only-view">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
                  {t("auth_welcome_login", "Selamat Datang Kembali")}
                </h1>
                <p className="mt-2 text-xs text-sub leading-relaxed">
                  Masuk menggunakan akun Google Anda untuk meluncurkan workspace perusahaan atau bergabung dengan kode undangan room.
                </p>
              </div>

              <button
                type="button"
                onClick={handleGoogleLoginClick}
                disabled={busyGoogle}
                className="flex h-12 w-full items-center justify-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-surface text-sm font-bold text-ink shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-md active:translate-y-0 disabled:opacity-60 cursor-pointer"
                data-testid="login-google-button"
              >
                <GoogleIcon size={20} />
                <span>{busyGoogle ? "Menghubungkan Akun Google..." : t("auth_google_login", "Masuk dengan Akun Google")}</span>
              </button>

              <button
                type="button"
                onClick={() => openGoogleFallbackModal("")}
                className="w-full text-center text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                data-testid="login-google-direct-btn"
              >
                {t("auth_google_fallback_link", "Muncul Error 403 / popup diblokir? Masuk menggunakan Email Google")}
              </button>
            </div>
          )}

          {/* STEP 2: POST-GOOGLE WORKSPACE LAUNCHER / INVITE CODE -> ONBOARDING */}
          {loginStep === "workspaces" && googleProfile && (
            <div className="space-y-5 animate-fadeIn" data-testid="workspace-launcher-view">
              {/* Signed-in Google Profile Pill */}
              <div className="flex items-center justify-between gap-3 rounded-2xl border bg-surface2/70 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar user={{ name: googleProfile.name, avatar: googleProfile.picture }} size={34} showStatus={false} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">{googleProfile.name}</p>
                    <p className="truncate text-[11px] text-sub">{googleProfile.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLoginStep("google");
                    setLoginAlert(null);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                  data-testid="launcher-change-email-btn"
                >
                  <LogOut size={12} />
                  <span>Ganti akun</span>
                </button>
              </div>

              {discoveredWorkspaces.length > 0 ? (
                <>
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-ink">
                      Selamat datang kembali!
                    </h1>
                    <p className="mt-1 text-xs text-sub">
                      Pilih workspace untuk langsung masuk, atau buat / gabung ke room baru.
                    </p>
                  </div>

                  {/* Ready to launch rooms */}
                  <div className="space-y-2.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-sub">Siap diluncurkan</p>
                    {discoveredWorkspaces.map((wsItem) => {
                      const isLaunching = launchingRoomId === wsItem.room_id;
                      return (
                        <button
                          key={wsItem.room_id}
                          type="button"
                          disabled={Boolean(launchingRoomId)}
                          onClick={() => handleLaunchWorkspaceCard(wsItem)}
                          className="group flex w-full items-center justify-between gap-3 rounded-2xl border bg-surface p-3.5 text-left shadow-2xs transition-all hover:border-brand/60 hover:shadow-sm disabled:opacity-60 cursor-pointer"
                          data-testid={`launcher-room-card-${wsItem.room_id}`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <img
                              src={resolvePublicLogoSrc(wsItem.logo_file_id, wsItem.room_id)}
                              alt={wsItem.brand_name || wsItem.name}
                              className="h-11 w-11 shrink-0 rounded-xl border bg-surface2 object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-sm font-extrabold text-ink">
                                  {wsItem.brand_name || wsItem.name}
                                </p>
                                {wsItem.status === "suspended" && (
                                  <span className="text-[10px] font-bold text-rose-600">· Ditangguhkan</span>
                                )}
                                {wsItem.user_status === "pending" && (
                                  <span className="text-[10px] font-bold text-amber-600">· Menunggu Approval</span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-sub">
                                {Array.isArray(wsItem.member_avatars) && wsItem.member_avatars.length > 0 && (
                                  <div className="flex items-center -space-x-1.5">
                                    {wsItem.member_avatars.slice(0, 5).map((av, idx) => (
                                      <img
                                        key={idx}
                                        src={av}
                                        alt=""
                                        className="h-5 w-5 rounded-md border border-surface object-cover bg-surface2"
                                      />
                                    ))}
                                  </div>
                                )}
                                <span className="tabular-nums">{wsItem.member_count || 1} anggota</span>
                                <span>•</span>
                                <span>{isLaunching ? "Membuka workspace..." : formatLastSignIn(wsItem.last_sign_in_at)}</span>
                              </div>
                            </div>
                          </div>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sub transition-transform group-hover:translate-x-0.5 group-hover:text-ink">
                            <ArrowRight size={17} />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Secondary actions when user already has rooms */}
                  <div className="grid gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openCreateRoomModal(googleProfile)}
                      className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-amber-200/80 dark:border-slate-700 bg-[#F7F3EC] dark:bg-surface2 px-4 py-3 text-xs font-extrabold text-ink transition-colors hover:border-brand/50 cursor-pointer"
                      data-testid="launcher-create-workspace-btn"
                    >
                      <Plus size={15} />
                      <span>Buat workspace / room baru</span>
                    </button>

                    {!showExtraCodeBox ? (
                      <button
                        type="button"
                        onClick={() => setShowExtraCodeBox(true)}
                        className="text-center text-xs font-semibold text-brand hover:underline cursor-pointer py-1"
                        data-testid="launcher-toggle-invite-code-btn"
                      >
                        Punya kode undangan room lain? Gabung dengan kode
                      </button>
                    ) : (
                      <form onSubmit={handleJoinWithInviteCode} className="rounded-2xl border bg-surface2/50 p-3.5 space-y-2.5" data-testid="join-invite-code-form">
                        <label className="block text-xs font-bold text-ink">Gabung ke Room Lain via Kode Undangan</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={inviteCode}
                            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                            placeholder="Contoh: ACME-8F2K9A"
                            className="h-10 min-w-0 flex-1 rounded-xl border bg-surface px-3 font-mono text-xs uppercase tracking-wider text-ink outline-none focus:border-brand"
                            data-testid="invite-code-input"
                          />
                          <button
                            type="submit"
                            disabled={joiningByCode}
                            className="btn-accent h-10 shrink-0 rounded-xl px-4 text-xs font-bold disabled:opacity-50 cursor-pointer"
                            data-testid="invite-code-submit-btn"
                          >
                            {joiningByCode ? "Memproses..." : "Gabung"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </>
              ) : (
                /* CASE: LOGGED IN WITH GOOGLE, NO ROOM YET */
                <div className="space-y-4" data-testid="launcher-empty-state">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-ink">
                      Belum Ada Workspace Terhubung
                    </h1>
                    <p className="mt-1.5 text-xs text-sub leading-relaxed">
                      Akun Google <b className="text-ink">{googleProfile.email}</b> belum terdaftar di room mana pun. Masukkan kode undangan dari perusahaan Anda untuk langsung masuk &amp; mengisi onboarding divisi, atau buat room baru.
                    </p>
                  </div>

                  {/* Path 1: Join via Room Invite Code -> Onboarding */}
                  <form
                    onSubmit={handleJoinWithInviteCode}
                    className="rounded-2xl border border-brand/30 bg-surface p-4 shadow-xs space-y-3"
                    data-testid="join-invite-code-form"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                        <Ticket size={18} />
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-ink">Gabung dengan Kode Undangan Room</p>
                        <p className="text-[11px] text-sub">Minta kode undangan dari Super Admin / HR perusahaan Anda</p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        required
                        autoFocus
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="Masukkan Kode (mis. ASLI-CIRCLE)"
                        className="h-11 min-w-0 flex-1 rounded-xl border bg-surface2 px-3.5 font-mono text-xs font-semibold uppercase tracking-wider text-ink outline-none focus:border-brand"
                        data-testid="invite-code-input"
                      />
                      <button
                        type="submit"
                        disabled={joiningByCode}
                        className="btn-accent h-11 shrink-0 rounded-xl px-4 text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        data-testid="invite-code-submit-btn"
                      >
                        <span>{joiningByCode ? "Memeriksa..." : "Gabung & Onboarding"}</span>
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </form>

                  <div className="flex items-center gap-3">
                    <div className="h-[1px] flex-1 bg-border" />
                    <span className="text-[11px] font-medium text-sub">ATAU</span>
                    <div className="h-[1px] flex-1 bg-border" />
                  </div>

                  {/* Path 2: Create a Brand New Room as Company Owner */}
                  <button
                    type="button"
                    onClick={() => openCreateRoomModal(googleProfile)}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl border border-amber-200/80 dark:border-slate-700 bg-[#F7F3EC] dark:bg-surface2 px-4 py-3.5 text-sm font-extrabold text-ink transition-colors hover:border-brand/50 cursor-pointer"
                    data-testid="launcher-create-workspace-btn"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white dark:bg-surface shadow-2xs border text-ink">
                      <Plus size={16} />
                    </span>
                    <span>Buat Workspace / Room Baru</span>
                  </button>

                  {/* Path 3: Optional access request if user came to a specific room portal */}
                  {hasExplicitRoomParam && (
                    <button
                      type="button"
                      disabled={requestingAccess}
                      onClick={handleRequestRoomAccess}
                      className="w-full text-center text-xs font-semibold text-sub hover:text-ink hover:underline cursor-pointer pt-1"
                      data-testid="launcher-request-access-btn"
                    >
                      {requestingAccess
                        ? "Mengirim permintaan akses..."
                        : `Atau ajukan izin gabung ke ${currentRoomDisplay.brand_name}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-sub text-center">
            <ShieldCheck size={13} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{t("auth_footer_security_note", "Autentikasi Google terisolasi aman per workspace room.")}</span>
          </p>
          <div className="mt-2.5 text-center">
            <Link
              to="/platform-admin"
              className="text-[11px] font-medium text-sub hover:text-ink hover:underline"
              data-testid="login-platform-admin-link"
            >
              Platform Owner Console
            </Link>
          </div>
        </div>
      </div>

      {/* Google Fallback Email Modal (when popup blocked / iframe Error 403) */}
      <Dialog open={googleModalOpen} onOpenChange={setGoogleModalOpen}>
        <DialogContent className="max-w-md rounded-3xl bg-surface p-6 shadow-xl" data-testid="google-auth-dialog">
          <DialogHeader>
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl border bg-surface2 shadow-xs">
              <GoogleIcon size={24} />
            </div>
            <DialogTitle className="text-center text-lg font-bold text-ink">
              Masuk dengan Akun Google
            </DialogTitle>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!googleFallbackForm.email.trim()) return toast.error("Masukkan alamat email Google Anda");
              proceedAfterGoogleAuth({
                email: googleFallbackForm.email.trim(),
                name: googleFallbackForm.name.trim() || googleFallbackForm.email.split("@")[0],
                picture: "",
                idToken: null,
              });
            }}
            className="space-y-3.5 pt-2"
          >
            {googleFallbackReason && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50/80 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                {googleFallbackReason.includes("unauthorized-domain") ? (
                  <>Domain <b>{window.location.hostname}</b> belum terdaftar di Authorized Domains Firebase. Masukkan email Google Anda di bawah untuk melanjutkan.</>
                ) : googleFallbackReason.includes("popup-blocked") ? (
                  <>Popup Google diblokir oleh browser Anda. Masukkan email Google Anda di bawah untuk melanjutkan.</>
                ) : googleFallbackReason.includes("popup-closed-by-user") ? (
                  <>Popup login Google ditutup sebelum selesai. Anda tetap bisa memasukkan email Google Anda di bawah.</>
                ) : (
                  <>Popup Google OAuth sedang dibatasi di mode preview. Masukkan email Google Anda di bawah untuk mencari room workspace Anda.</>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-sub">Email Google *</label>
              <div className="relative flex items-center">
                <Mail size={15} className="absolute left-3 text-sub" />
                <input
                  type="email"
                  required
                  autoFocus
                  value={googleFallbackForm.email}
                  onChange={(e) => setGoogleFallbackForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="nama@gmail.com atau email Google perusahaan"
                  className="h-10 w-full rounded-xl border bg-surface2 pl-9 pr-3 text-xs text-ink outline-none focus:border-brand"
                  data-testid="google-modal-email"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-sub">Nama Lengkap (opsional)</label>
              <input
                type="text"
                value={googleFallbackForm.name}
                onChange={(e) => setGoogleFallbackForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Nama sesuai akun Google Anda"
                className="h-10 w-full rounded-xl border bg-surface2 px-3 text-xs text-ink outline-none focus:border-brand"
                data-testid="google-modal-name"
              />
            </div>

            <button
              type="submit"
              disabled={busyGoogle}
              className="btn-accent h-11 w-full rounded-2xl text-xs font-bold shadow-md cursor-pointer disabled:opacity-50 mt-2"
              data-testid="google-modal-submit"
            >
              {busyGoogle ? "Memeriksa Akun Google..." : "Lanjutkan dengan Google"}
            </button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Success Access Request Dialog */}
      <Dialog open={successDialog} onOpenChange={setSuccessDialog}>
        <DialogContent className="max-w-md rounded-3xl bg-surface p-6 shadow-xl" data-testid="signup-success-dialog">
          <DialogHeader>
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <CheckCircle2 size={32} />
            </div>
            <DialogTitle className="text-center text-lg font-bold text-ink">
              Permintaan Akses Terkirim!
            </DialogTitle>
          </DialogHeader>

          <div className="py-2 text-center space-y-3">
            <p className="text-xs text-sub leading-relaxed max-w-xs mx-auto">
              Permohonan bergabung Anda telah diteruskan melalui Asisten CIRCLESPACE ke Super Admin workspace.
            </p>

            {registeredData && (
              <div className="rounded-2xl border bg-surface2 p-3 text-left text-xs space-y-1 flex items-center gap-3">
                <Avatar user={{ name: registeredData.name, avatar: registeredData.avatar }} size={40} showStatus={false} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-ink truncate">{registeredData.name}</p>
                  <p className="text-sub truncate">{registeredData.email}</p>
                </div>
              </div>
            )}

            <button
              onClick={() => setSuccessDialog(false)}
              className="btn-accent h-10 w-full rounded-full text-xs font-semibold cursor-pointer"
              data-testid="signup-done-btn"
            >
              Tutup
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Isolated Tenant Room Dialog (Google Super Admin, No Password) */}
      <Dialog open={createRoomOpen} onOpenChange={setCreateRoomOpen}>
        <DialogContent className="max-w-2xl rounded-3xl bg-surface p-5 sm:p-6 shadow-xl" data-testid="create-room-dialog">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                <Layers size={22} />
              </div>
              <div className="min-w-0 text-left">
                <DialogTitle className="text-lg font-extrabold text-ink">
                  Buat Room Workspace Baru
                </DialogTitle>
                <DialogDescription className="text-xs text-sub mt-0.5">
                  Setiap room memiliki database, file unggahan, kode undangan, domain khusus, dan autentikasi Google terpisah.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleCreateRoomSubmit} className="space-y-5 pt-1" data-testid="create-room-form">
            {/* Bagian 1: Identitas & Branding Workspace */}
            <div className="space-y-4 rounded-2xl border bg-surface2/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                  <Building2 size={15} className="text-brand" />
                  1. Identitas &amp; Branding Workspace
                </h3>
                <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[10px] font-bold text-brand">
                  Sama seperti Identitas Workspace
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border bg-surface p-3 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={roomForm.logo_file_id ? `/api/public/rooms/staging/${roomForm.logo_file_id}` : DEFAULT_WORKSPACE_LOGO}
                      alt="Logo room preview"
                      className="h-11 w-11 shrink-0 rounded-xl border bg-surface2 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink truncate">Logo Workspace</p>
                      <p className="text-[10px] text-sub leading-tight">Header sidebar &amp; room</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg bg-brand px-2 text-[11px] font-semibold text-white hover:opacity-90">
                      <Upload size={12} />
                      <span>{uploadingRoomAsset === "logo_file_id" ? "Mengunggah..." : "Unggah Logo"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          handleRoomAssetUpload("logo_file_id", e.target.files?.[0]);
                          e.target.value = "";
                        }}
                        data-testid="room-logo-upload-input"
                      />
                    </label>
                    {roomForm.logo_file_id && (
                      <button
                        type="button"
                        onClick={() => setRoomForm((p) => ({ ...p, logo_file_id: null }))}
                        className="text-[10px] font-semibold text-rose-500 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border bg-surface p-3 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={roomForm.favicon_file_id ? `/api/public/rooms/staging/${roomForm.favicon_file_id}` : (roomForm.logo_file_id ? `/api/public/rooms/staging/${roomForm.logo_file_id}` : DEFAULT_WORKSPACE_LOGO)}
                      alt="Favicon room preview"
                      className="h-11 w-11 shrink-0 rounded-xl border bg-surface2 object-contain p-1"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink truncate">Icon Website</p>
                      <p className="text-[10px] text-sub leading-tight">Browser Tab &amp; PWA</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg bg-brand px-2 text-[11px] font-semibold text-white hover:opacity-90">
                      <Upload size={12} />
                      <span>{uploadingRoomAsset === "favicon_file_id" ? "Mengunggah..." : "Unggah Icon"}</span>
                      <input
                        type="file"
                        accept="image/*,.ico,.svg"
                        hidden
                        onChange={(e) => {
                          handleRoomAssetUpload("favicon_file_id", e.target.files?.[0]);
                          e.target.value = "";
                        }}
                        data-testid="room-favicon-upload-input"
                      />
                    </label>
                    {roomForm.favicon_file_id && (
                      <button
                        type="button"
                        onClick={() => setRoomForm((p) => ({ ...p, favicon_file_id: null }))}
                        className="text-[10px] font-semibold text-rose-500 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border bg-surface p-3 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={roomForm.login_image_file_id ? `/api/public/rooms/staging/${roomForm.login_image_file_id}` : DEFAULT_LOGIN_IMG}
                      alt="Login bg preview"
                      className="h-11 w-14 shrink-0 rounded-xl border bg-surface2 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink truncate">Gambar Login</p>
                      <p className="text-[10px] text-sub leading-tight">Banner sisi kiri masuk</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg bg-brand px-2 text-[11px] font-semibold text-white hover:opacity-90">
                      <ImageIcon size={12} />
                      <span>{uploadingRoomAsset === "login_image_file_id" ? "Mengunggah..." : "Unggah Foto"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          handleRoomAssetUpload("login_image_file_id", e.target.files?.[0]);
                          e.target.value = "";
                        }}
                        data-testid="room-login-image-upload-input"
                      />
                    </label>
                    {roomForm.login_image_file_id && (
                      <button
                        type="button"
                        onClick={() => setRoomForm((p) => ({ ...p, login_image_file_id: null }))}
                        className="text-[10px] font-semibold text-rose-500 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-sub">Nama Aplikasi *</label>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sub">
                      <Lock size={10} /> Terkunci
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    readOnly
                    value="CIRCLESPACE"
                    className="h-10 w-full rounded-xl border bg-surface2/80 px-3 text-xs font-extrabold tracking-wide text-ink outline-none cursor-not-allowed select-none"
                    data-testid="room-brand-name-input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Nama Workspace *</label>
                  <input
                    type="text"
                    required
                    value={roomForm.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRoomForm((prev) => ({
                        ...prev,
                        brand_name: "CIRCLESPACE",
                        name: val,
                        subdomain: subdomainTouched ? prev.subdomain : sanitizeRoomSubdomain(val),
                      }));
                    }}
                    placeholder="Contoh: PT Acme Nusantara"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-name-input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Tagline</label>
                  <input
                    type="text"
                    value={roomForm.tagline}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, tagline: e.target.value }))}
                    placeholder="Enterprise Collaboration & Management"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-tagline-input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Deskripsi</label>
                  <input
                    type="text"
                    value={roomForm.description}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="Portal kolaborasi resmi perusahaan"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-description-input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Level Organisasi</label>
                  <input
                    type="text"
                    value={roomForm.org_levels}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, org_levels: e.target.value }))}
                    placeholder="Executive, Division, Department, Team"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-org-levels-input"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Divisi Awal (pisahkan koma)</label>
                  <input
                    type="text"
                    value={roomForm.divisions}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, divisions: e.target.value }))}
                    placeholder="Management, Marketing, Sales, IT, Finance, Legal, HRGA"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-divisions-input"
                  />
                </div>
              </div>
            </div>

            {/* Bagian 2: Subdomain, Domain Khusus & Kebijakan Akses */}
            <div className="space-y-3.5 rounded-2xl border bg-surface2/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                  <Globe size={15} className="text-brand" />
                  2. Subdomain, Domain Khusus &amp; Kebijakan Akses
                </h3>
                {checkingRoomDomain ? (
                  <span className="text-[11px] font-medium text-sub">Memeriksa ketersediaan...</span>
                ) : roomDomainCheck && (roomForm.subdomain || roomForm.custom_domain) ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      roomDomainCheck.available
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                    }`}
                    data-testid="room-domain-availability"
                  >
                    {roomDomainCheck.available ? <Check size={11} /> : <AlertCircle size={11} />}
                    {roomDomainCheck.available ? "Tersedia" : "Sudah Dipakai"}
                  </span>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Slug URL Workspace *</label>
                  <div className="flex items-center overflow-hidden rounded-xl border bg-surface focus-within:border-brand">
                    <span className="shrink-0 border-r bg-surface2 px-2.5 py-2.5 font-mono text-[11px] font-semibold text-sub">
                      /w/
                    </span>
                    <input
                      type="text"
                      required
                      value={roomForm.subdomain}
                      onChange={(e) => {
                        setSubdomainTouched(true);
                        setRoomForm((prev) => ({ ...prev, subdomain: sanitizeRoomSubdomain(e.target.value) }));
                      }}
                      placeholder="nama-perusahaan"
                      className="h-10 min-w-0 flex-1 bg-transparent px-3 font-mono text-xs text-ink outline-none"
                      data-testid="room-subdomain-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Domain Khusus (Custom Domain / CNAME Opsional)</label>
                  <input
                    type="text"
                    value={roomForm.custom_domain}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, custom_domain: e.target.value }))}
                    onBlur={(e) => setRoomForm((prev) => ({ ...prev, custom_domain: normalizeCustomDomainClient(e.target.value) }))}
                    placeholder="mis. portal.perusahaananda.co.id"
                    className="h-10 w-full rounded-xl border bg-surface px-3 font-mono text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-custom-domain-input"
                  />
                </div>
              </div>

              {roomDomainCheck && roomDomainCheck.available === false && roomDomainCheck.detail && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{roomDomainCheck.detail}</p>
              )}

              <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-surface px-3 py-2 text-xs">
                <Link2 size={14} className="shrink-0 text-brand" />
                <span className="text-sub">Alamat Portal Room:</span>
                <code className="font-mono font-semibold text-ink break-all">
                  {getRoomPortalUrl({
                    room_id: roomForm.subdomain || "workspace-baru",
                    subdomain: roomForm.subdomain || "workspace-baru",
                    custom_domain: normalizeCustomDomainClient(roomForm.custom_domain),
                  })}
                </code>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-sub">
                  Domain Email Perusahaan yang Diizinkan (pisahkan koma, opsional)
                </label>
                <input
                  type="text"
                  value={roomForm.allowed_domains}
                  onChange={(e) => setRoomForm((prev) => ({ ...prev, allowed_domains: e.target.value }))}
                  placeholder="mis. acmecorp.co.id, acme.id"
                  className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                  data-testid="room-allowed-domains-input"
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 pt-0.5">
                <div className="flex items-center justify-between gap-2 rounded-xl border bg-surface p-2.5">
                  <div>
                    <p className="text-xs font-semibold text-ink">Auto-join domain email</p>
                    <p className="text-[10px] text-sub">Karyawan berdomain sama langsung aktif</p>
                  </div>
                  <Switch
                    checked={roomForm.auto_join_domain}
                    onCheckedChange={(v) => setRoomForm((prev) => ({ ...prev, auto_join_domain: Boolean(v) }))}
                    data-testid="room-auto-join-switch"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border bg-surface p-2.5">
                  <div>
                    <p className="text-xs font-semibold text-ink">Approval Admin domain luar</p>
                    <p className="text-[10px] text-sub">Akun eksternal perlu approval admin</p>
                  </div>
                  <Switch
                    checked={roomForm.require_approval}
                    onCheckedChange={(v) => setRoomForm((prev) => ({ ...prev, require_approval: Boolean(v) }))}
                    data-testid="room-require-approval-switch"
                  />
                </div>
              </div>
            </div>

            {/* Bagian 3: Akun Super Admin Room (Google Auth Only) */}
            <div className="space-y-3 rounded-2xl border bg-surface2/40 p-4">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                  <ShieldCheck size={15} className="text-brand" />
                  3. Akun Google Super Admin Room
                </h3>
                <p className="mt-0.5 text-[11px] text-sub">
                  Super Admin masuk menggunakan akun Google di bawah ini (tanpa password terpisah). Data room terisolasi penuh dari room lain.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Nama Lengkap Super Admin *</label>
                  <input
                    type="text"
                    required
                    value={roomForm.admin_name}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, admin_name: e.target.value }))}
                    placeholder="Contoh: Budi Santoso"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-admin-name-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sub">Email Google Super Admin *</label>
                  <input
                    type="email"
                    required
                    value={roomForm.admin_email}
                    onChange={(e) => setRoomForm((prev) => ({ ...prev, admin_email: e.target.value }))}
                    placeholder="admin@perusahaananda.co.id"
                    className="h-10 w-full rounded-xl border bg-surface px-3 text-xs text-ink outline-none focus:border-brand"
                    data-testid="room-admin-email-input"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateRoomOpen(false)}
                className="h-11 rounded-2xl border bg-surface2 px-5 text-xs font-bold text-ink hover:bg-surface cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingRoom || (roomDomainCheck && roomDomainCheck.available === false)}
                className="btn-accent h-11 rounded-2xl px-6 text-xs font-bold shadow-md disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                data-testid="create-room-submit-btn"
              >
                {creatingRoom ? "Membuat Room & Database Terisolasi..." : "Buat Room & Masuk sebagai Super Admin"}
                <ArrowRight size={15} />
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
