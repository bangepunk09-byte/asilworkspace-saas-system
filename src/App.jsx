import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Component, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Toaster } from "./components/ui/sonner";
import { AppProvider, useApp } from "./context/AppContext";
import { api } from "./lib/api";
import { setActiveRoomId } from "./lib/roomContext";
import Shell from "./components/Shell";
import { Spinner } from "./components/common";
import { routeLoaders } from "./lib/routePreload";

import Dashboard from "./pages/Dashboard";
import Beranda from "./pages/Beranda";
import Employees from "./pages/Employees";
import Messages from "./pages/Messages";
import Tasks from "./pages/Tasks";
import Projects from "./pages/Projects";
import EmployeeArchives from "./pages/EmployeeArchives";

const Login = lazy(routeLoaders["/login"]);
const PlatformAdmin = lazy(routeLoaders["/platform-admin"]);
const Groups = lazy(routeLoaders["/groups"]);
const Directory = lazy(routeLoaders["/directory"]);
const Profile = lazy(routeLoaders["/people"]);
const Org = lazy(routeLoaders["/org"]);
const Settings = lazy(routeLoaders["/settings"]);
const Onboarding = lazy(routeLoaders["/onboarding"]);
const Schedule = lazy(routeLoaders["/schedule"]);
const Marketplace = lazy(routeLoaders["/marketplace"]);
const NotificationList = lazy(() =>
  import("./components/NotificationPanel").then((m) => ({ default: m.NotificationList }))
);

function RouteFallback() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(id);
  }, []);
  if (!visible) return <div className="min-h-[50vh]" />;
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />
    </div>
  );
}

function ErrorFallback({ onReload }) {
  const { t } = useApp() || {};
  const tr = t || ((_k, fb) => fb || _k);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center text-ink">
      <p className="text-base font-bold">{tr("err_page_title", "Terjadi kendala saat memuat halaman.")}</p>
      <button
        type="button"
        onClick={onReload}
        className="btn-accent h-10 px-5 text-xs font-bold"
      >
        {tr("err_reload_btn", "Muat Ulang Halaman")}
      </button>
    </div>
  );
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <ErrorFallback
          onReload={() => {
            this.setState({ hasError: false });
            window.location.reload();
          }}
        />
      );
    }
    return this.props.children;
  }
}

function AuthCallback() {
  const done = useRef(false);
  const navigate = useNavigate();
  const { setSession, t } = useApp();
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const sid = new URLSearchParams(window.location.hash.slice(1)).get("session_id");
    window.history.replaceState(null, "", window.location.pathname);
    if (sid) {
      api.post("/auth/session", { session_id: sid })
        .then(({ data }) => { setSession(data); navigate("/", { replace: true }); })
        .catch((e) => { setSession(null); navigate(`/login?status=${e?.response?.data?.detail || "error"}`, { replace: true }); });
    } else {
      setSession(null);
      navigate("/login", { replace: true });
    }
  }, [navigate, setSession]);
  return <Spinner label={t("err_signing_in", "Signing you in")} />;
}

function RoomPathEntry() {
  const { roomSlug } = useParams();
  const navigate = useNavigate();
  const { session, refreshWorkspace } = useApp();
  useEffect(() => {
    const slug = String(roomSlug || "").trim();
    if (!slug) {
      navigate("/login", { replace: true });
      return;
    }
    setActiveRoomId(slug, { syncUrl: false });
    if (typeof refreshWorkspace === "function") {
      try { refreshWorkspace(); } catch {}
    }
    if (session?.user?.user_id) {
      navigate(`/?room=${encodeURIComponent(slug)}`, { replace: true });
    } else {
      navigate(`/login?room=${encodeURIComponent(slug)}`, { replace: true });
    }
  }, [roomSlug, navigate, session, refreshWorkspace]);
  return <Spinner label="Membuka workspace CIRCLESPACE..." />;
}

function InviteRedirect() {
  const { token } = useParams();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const room = searchParams.get("room");
  const next = new URLSearchParams();
  if (token) next.set("invite", token);
  if (room) next.set("room", room);
  return <Navigate to={`/login?${next.toString()}`} replace />;
}

function Protected({ children }) {
  const { session, t } = useApp();
  if (session === undefined) return <Spinner label={t("err_loading_circle", "Memuat CIRCLESPACE")} />;
  if (!session?.user?.user_id) return <Navigate to="/login" replace />;
  if (session.user?.needs_onboarding) {
    return (
      <Suspense fallback={<Spinner label={t("err_loading_page", "Memuat halaman")} />}>
        <Onboarding />
      </Suspense>
    );
  }
  return children;
}

function LazyPage({ children }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

function Router() {
  const location = useLocation();
  const { t } = useApp();
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Suspense fallback={<Spinner label={t("err_loading_page", "Memuat halaman")} />}>
            <Login />
          </Suspense>
        }
      />
      <Route path="/w/:roomSlug" element={<RoomPathEntry />} />
      <Route path="/invite/:token" element={<InviteRedirect />} />
      <Route
        path="/platform-admin"
        element={
          <Suspense fallback={<Spinner label="Memuat CIRCLESPACE Control Plane..." />}>
            <PlatformAdmin />
          </Suspense>
        }
      />
      <Route element={<Protected><Shell /></Protected>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/beranda" element={<Beranda />} />
        <Route path="/beranda/:pid" element={<Beranda />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:cid" element={<Messages />} />
        <Route path="/groups" element={<LazyPage><Groups /></LazyPage>} />
        <Route path="/directory" element={<LazyPage><Directory /></LazyPage>} />
        <Route path="/employee" element={<Employees />} />
        <Route path="/people" element={<Employees />} />
        <Route path="/people/:uid" element={<LazyPage><Profile /></LazyPage>} />
        <Route path="/org" element={<LazyPage><Org /></LazyPage>} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/schedule" element={<LazyPage><Schedule /></LazyPage>} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:pid" element={<Projects />} />
        <Route path="/marketplace" element={<LazyPage><Marketplace /></LazyPage>} />
        <Route path="/marketplace/:itemId" element={<LazyPage><Marketplace /></LazyPage>} />
        <Route path="/notifications" element={<LazyPage><div className="h-[calc(100dvh-7.5rem)] bg-surface md:h-screen"><NotificationList /></div></LazyPage>} />
        <Route path="/archives" element={<LazyPage><EmployeeArchives /></LazyPage>} />
        <Route path="/settings" element={<LazyPage><Settings /></LazyPage>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function PWANavigationBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    const onNav = (e) => {
      const url = e?.detail?.url;
      if (url && typeof url === "string") {
        navigate(url);
      }
    };
    window.addEventListener("circle:navigate", onNav);
    return () => window.removeEventListener("circle:navigate", onNav);
  }, [navigate]);
  return null;
}

export default function App() {
  return (
    <AppProvider>
      <AppErrorBoundary>
        <BrowserRouter>
          <PWANavigationBridge />
          <Router />
        </BrowserRouter>
      </AppErrorBoundary>
      <Toaster position="top-center" richColors closeButton />
    </AppProvider>
  );
}
