import { useEffect, useMemo, useState } from "react";
import {
  NavLink,
  Outlet,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Archive,
  ArrowDownUp,
  CalendarClock,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  File,
  Inbox,
  LogOut,
  Mail,
  Menu,
  Moon,
  Pencil,
  Plus,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Sun,
  Tag,
  Trash2,
  Users,
  Flag,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { useShallow } from "zustand/react/shallow";
import { useRealtime } from "../hooks/useRealtime";
import { initials } from "../utils/mail";
import { IconButton, Logo, Toasts } from "./Common";
import Compose from "./Compose";
export const folders = [
  ["inbox", "Inbox", Inbox],
  ["starred", "Starred", Star],
  ["snoozed", "Snoozed", Clock],
  ["sent", "Sent", Send],
  ["drafts", "Drafts", File],
  ["scheduled", "Scheduled", CalendarClock],
  ["important", "Important", Flag],
  ["archive", "Archive", Archive],
  ["all", "All mail", Mail],
  ["spam", "Spam", ShieldAlert],
  ["trash", "Trash", Trash2],
];
const initialSearch = {
  q: "",
  from: "",
  to: "",
  subject: "",
  after: "",
  before: "",
  attachment: false,
  unread: false,
};
export default function Layout() {
  const user = useAuth((s) => s.user),
    updateUser = useAuth((s) => s.updateUser),
    clear = useAuth((s) => s.clear);
  const {
    revision,
    mailRevision,
    connected,
    unreadCounts,
    unreadCountsUserId,
    compose,
    openCompose,
    toast,
  } = useUI(
    useShallow((state) => ({
      revision: state.revision,
      mailRevision: state.connected ? 0 : state.mailRevision,
      connected: state.connected,
      unreadCounts: state.unreadCounts,
      unreadCountsUserId: state.unreadCountsUserId,
      compose: state.compose,
      openCompose: state.openCompose,
      toast: state.toast,
    })),
  );
  const counts = unreadCountsUserId === user.id ? unreadCounts : {};
  const [labels, setLabels] = useState([]),
    [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [profile, setProfile] = useState(false),
    [advanced, setAdvanced] = useState(false);
  const [search, setSearch] = useState(initialSearch);
  const outletContext = useMemo(() => ({ labels }), [labels]);
  const [params] = useSearchParams(),
    navigate = useNavigate();
  useRealtime();
  useEffect(() => {
    let live = true;
    api
      .get("/labels")
      .then(({ data }) => {
        if (live) setLabels(data);
      })
      .catch((err) => toast(errorMessage(err)));
    return () => {
      live = false;
    };
  }, [revision, user.id]);
  useEffect(() => {
    if (connected) return;
    let live = true;
    api
      .get("/mail/counts")
      .then(({ data }) => {
        if (live && !useUI.getState().connected)
          useUI.getState().setUnreadCounts(data, user.id);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user.id, connected, connected ? 0 : mailRevision]);
  useEffect(() => {
    setSearch((old) => ({ ...old, q: params.get("q") || "" }));
  }, [params.get("q")]);
  const theme = user.settings?.theme || "system";
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", dark ? "#191321" : "#f5eefb");
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    function key(event) {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) ||
        event.target.isContentEditable ||
        compose
      )
        return;
      if (event.key === "c") {
        event.preventDefault();
        openCompose({ body_html: user.signature || "" });
      }
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("mail-search")?.focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [compose, user.signature, openCompose]);
  function performSearch(event) {
    event.preventDefault();
    const query = new URLSearchParams();
    Object.entries(search).forEach(([key, value]) => {
      if (value)
        query.set(
          key,
          ["after", "before"].includes(key)
            ? new Date(value + "T00:00:00").toISOString()
            : String(value),
        );
    });
    navigate("/mail/all?" + query);
    setAdvanced(false);
  }
  async function toggleTheme() {
    try {
      const next = document.documentElement.classList.contains("dark")
        ? "light"
        : "dark";
      const { data } = await api.put("/settings", {
        ...user.settings,
        theme: next,
      });
      updateUser({ ...user, settings: data.settings });
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  async function logout() {
    try {
      await api.post("/auth/logout", {
        refreshToken: useAuth.getState().refreshToken,
      });
    } finally {
      clear();
      navigate("/login");
    }
  }
  return (
    <div className={"app-shell " + (collapsed ? "collapsed" : "")}>
      <header className="topbar">
        <div className="top-brand">
          <IconButton
            icon={Menu}
            label="Toggle sidebar"
            onClick={() => {
              if (window.innerWidth < 900) setMobile(!mobile);
              else setCollapsed(!collapsed);
            }}
          />
          <Logo />
        </div>
        <form className="search-bar" onSubmit={performSearch}>
          <Search size={20} />
          <input
            id="mail-search"
            aria-label="Search mail"
            placeholder="Search your mail"
            value={search.q}
            onChange={(e) => setSearch({ ...search, q: e.target.value })}
          />
          <kbd>/</kbd>
          <IconButton
            icon={SlidersHorizontal}
            label="Advanced search"
            onClick={() => setAdvanced(!advanced)}
          />
          {advanced && (
            <div className="advanced panel">
              <h3>Advanced search</h3>
              {["from", "to", "subject", "after", "before"].map((key) => (
                <label className="field" key={key}>
                  {key[0].toUpperCase() + key.slice(1)}
                  <input
                    type={["after", "before"].includes(key) ? "date" : "text"}
                    value={search[key]}
                    onChange={(e) =>
                      setSearch({ ...search, [key]: e.target.value })
                    }
                  />
                </label>
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  checked={search.attachment}
                  onChange={(e) =>
                    setSearch({ ...search, attachment: e.target.checked })
                  }
                />{" "}
                Has attachment
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={search.unread}
                  onChange={(e) =>
                    setSearch({ ...search, unread: e.target.checked })
                  }
                />{" "}
                Unread only
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setSearch(initialSearch)}
                >
                  Clear
                </button>
                <button className="primary">Search</button>
              </div>
            </div>
          )}
        </form>
        <div className="top-actions">
          <IconButton
            icon={
              theme === "dark" ||
              (theme === "system" &&
                window.matchMedia("(prefers-color-scheme: dark)").matches)
                ? Sun
                : Moon
            }
            label="Toggle theme"
            onClick={toggleTheme}
          />
          <IconButton
            icon={Settings}
            label="Settings"
            onClick={() => navigate("/settings")}
          />
          <div className="profile-wrap">
            <button
              className="profile-button"
              onClick={() => setProfile(!profile)}
            >
              <span className="avatar">
                {user.avatar_url ? (
                  <img src={user.avatar_url} alt="" />
                ) : (
                  initials(user.name)
                )}
              </span>
              <span className="profile-name">{user.name.split(" ")[0]}</span>
              <ChevronDown size={15} />
            </button>
            {profile && (
              <div className="profile-menu panel">
                <strong>{user.name}</strong>
                <small>{user.email}</small>
                {user.role === "admin" && (
                  <button
                    onClick={() => {
                      navigate("/admin");
                      setProfile(false);
                    }}
                  >
                    <ShieldCheck size={16} /> Companies
                  </button>
                )}
                <button
                  onClick={() => {
                    navigate("/settings");
                    setProfile(false);
                  }}
                >
                  <Settings size={16} /> Settings
                </button>
                <button onClick={logout}>
                  <LogOut size={16} /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      {mobile && (
        <button
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={"sidebar " + (mobile ? "mobile-open" : "")}>
        <button
          className="compose-button"
          onClick={() => {
            openCompose({ body_html: user.signature || "" });
            setMobile(false);
          }}
        >
          <Pencil size={19} />
          <span>Compose</span>
          <kbd>C</kbd>
        </button>
        <div className="sidebar-heading">MAILBOX</div>
        <nav>
          {folders.map(([id, label, Icon]) => (
            <NavLink
              key={id}
              to={"/mail/" + id}
              onClick={() => setMobile(false)}
              className={({ isActive }) =>
                "nav-item " + (isActive ? "selected" : "")
              }
            >
              <Icon size={19} />
              <span>{label}</span>
              {counts[id] > 0 && <b>{counts[id]}</b>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-heading labels-heading">
          <span>LABELS</span>
          <IconButton
            icon={Plus}
            label="Manage labels"
            onClick={() => navigate("/labels")}
          />
        </div>
        <nav>
          {labels.map((label) => (
            <NavLink
              key={label.id}
              to={"/mail/all?label=" + label.id}
              onClick={() => setMobile(false)}
              className={
                "nav-item " +
                (params.get("label") === label.id ? "selected" : "")
              }
            >
              <span className="label-dot" style={{ background: label.color }} />
              <span>{label.name}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {user.role === "admin" && (
            <NavLink
              to="/admin"
              className="nav-item"
              onClick={() => setMobile(false)}
            >
              <ShieldCheck size={19} />
              <span>Admin companies</span>
            </NavLink>
          )}
          <NavLink to="/contacts" className="nav-item">
            <Users size={19} />
            <span>Contacts</span>
          </NavLink>
          <NavLink to="/labels" className="nav-item">
            <Tag size={19} />
            <span>Manage labels</span>
          </NavLink>
          <div className="sidebar-user">
            <span
              className="online-dot"
              style={connected ? undefined : { background: "var(--muted)" }}
            />
            <span>{connected ? "Live mail" : "Connecting…"}</span>
          </div>
        </div>
      </aside>
      <main className="workspace">
        <Outlet context={outletContext} />
      </main>
      <footer className="mail-footer">
        <span>Postbox · {connected ? "Synced" : "Connecting"}</span>
        <span>
          Keyboard shortcuts: <kbd>C</kbd> Compose <kbd>/</kbd> Search{" "}
          <kbd>J</kbd> <kbd>K</kbd> Navigate
        </span>
      </footer>
      {compose && <Compose key={compose.id || "new"} initial={compose} />}
      <Toasts />
    </div>
  );
}
