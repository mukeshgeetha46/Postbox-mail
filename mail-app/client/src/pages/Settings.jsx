import { useEffect, useState } from "react";
import {
  Bell,
  Filter,
  Lock,
  Palette,
  Plus,
  ShieldAlert,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { cleanHtml } from "../utils/mail";
import { IconButton, Spinner } from "../components/Common";
import BannerSettings from "../components/BannerSettings";
import { useLiveQuery } from "../hooks/useLiveQuery";
const blankRule = {
  from_contains: "",
  subject_contains: "",
  label_id: null,
  archive: false,
  mark_read: false,
};
export default function Settings() {
  const user = useAuth((s) => s.user),
    updateUser = useAuth((s) => s.updateUser);
  const toast = useUI((state) => state.toast);
  const refresh = useUI((state) => state.refresh);
  const {
    data: branding,
    updateData: updateBranding,
    error: brandingError,
  } = useLiveQuery("/branding");
  const [profile, setProfile] = useState({
    name: user.name,
    avatar_url: user.avatar_url || "",
    signature: user.signature || "",
  });
  const [settings, setSettings] = useState(user.settings),
    [vacation, setVacation] = useState(user.vacation),
    [password, setPassword] = useState({ currentPassword: "", password: "" }),
    [rules, setRules] = useState([]),
    [labels, setLabels] = useState([]),
    [blocked, setBlocked] = useState([]),
    [block, setBlock] = useState(""),
    [rule, setRule] = useState(blankRule),
    [editing, setEditing] = useState(null),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [a, b, c] = await Promise.all([
        api.get("/filters"),
        api.get("/labels"),
        api.get("/blocked"),
      ]);
      setRules(a.data);
      setLabels(b.data);
      setBlocked(c.data);
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function save(e, fn) {
    e.preventDefault();
    setBusy(true);
    try {
      await fn();
      toast("Settings saved");
      refresh();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function saveSettings() {
    if (settings.notifications && "Notification" in window) {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Browser notifications were not granted");
        settings.notifications = false;
      }
    }
    const { data } = await api.put("/settings", settings);
    setSettings(data.settings);
    updateUser({ ...user, settings: data.settings });
  }
  async function saveVacation() {
    const { data } = await api.put("/vacation", {
      ...vacation,
      message: cleanHtml(vacation.message),
      start: vacation.start ? new Date(vacation.start).toISOString() : null,
      end: vacation.end ? new Date(vacation.end).toISOString() : null,
    });
    setVacation(data.vacation);
    updateUser({ ...user, vacation: data.vacation });
  }
  async function saveRule() {
    await (editing
      ? api.put("/filters/" + editing, rule)
      : api.post("/filters", rule));
    setRule(blankRule);
    setEditing(null);
    load();
  }
  async function unblock(address) {
    try {
      await api.delete("/blocked", { data: { email: address } });
      load();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  return (
    <section className="management settings-page">
      <div className="management-header">
        <div>
          <h1>Settings</h1>
          <p>Make Postbox work the way you do.</p>
        </div>
      </div>
      <div className="settings-grid">
        {branding ? (
          <BannerSettings
            title="Personal mail banner"
            description="Use your own banner when composing mail. Your company banner is selected by default when available."
            image={branding.personal_image}
            onSave={async (image) => {
              const { data } = await api.put("/branding/personal", { image });
              updateBranding((previous) => ({ ...previous, ...data }));
              toast(
                image ? "Personal banner saved" : "Personal banner removed",
              );
            }}
          />
        ) : (
          brandingError && (
            <div className="settings-card panel form-error">
              {brandingError}
            </div>
          )
        )}
        <form
          className="settings-card panel"
          onSubmit={(e) =>
            save(e, async () => {
              const { data } = await api.patch("/auth/profile", {
                ...profile,
                avatar_url: profile.avatar_url || null,
                signature: cleanHtml(profile.signature),
              });
              updateUser(data);
            })
          }
        >
          <h2>
            <UserRound size={20} /> Profile
          </h2>
          <label className="field">
            Display name
            <input
              required
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
            />
          </label>
          <label className="field">
            Avatar URL
            <input
              type="url"
              value={profile.avatar_url}
              onChange={(e) =>
                setProfile({ ...profile, avatar_url: e.target.value })
              }
            />
          </label>
          <label className="field">
            Email signature
            <textarea
              rows="3"
              value={profile.signature}
              onChange={(e) =>
                setProfile({ ...profile, signature: e.target.value })
              }
            />
          </label>
          <button className="primary" disabled={busy}>
            Save profile
          </button>
        </form>
        <form
          className="settings-card panel"
          onSubmit={(e) => save(e, saveSettings)}
        >
          <h2>
            <Palette size={20} /> Appearance & preferences
          </h2>
          <label className="field">
            Theme
            <select
              value={settings.theme}
              onChange={(e) =>
                setSettings({ ...settings, theme: e.target.value })
              }
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="field">
            Emails per page
            <select
              value={settings.pageSize}
              onChange={(e) =>
                setSettings({ ...settings, pageSize: Number(e.target.value) })
              }
            >
              {[10, 25, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.notifications}
              onChange={(e) =>
                setSettings({ ...settings, notifications: e.target.checked })
              }
            />{" "}
            Browser notifications
          </label>
          <button className="primary" disabled={busy}>
            Save preferences
          </button>
        </form>
        <form
          className="settings-card panel"
          onSubmit={(e) => save(e, saveVacation)}
        >
          <h2>
            <Bell size={20} /> Vacation responder
          </h2>
          <label className="check">
            <input
              type="checkbox"
              checked={vacation.enabled}
              onChange={(e) =>
                setVacation({ ...vacation, enabled: e.target.checked })
              }
            />{" "}
            Enable automatic replies
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              Start
              <input
                type="datetime-local"
                value={vacation.start?.slice(0, 16) || ""}
                onChange={(e) =>
                  setVacation({ ...vacation, start: e.target.value })
                }
              />
            </label>
            <label className="field">
              End
              <input
                type="datetime-local"
                value={vacation.end?.slice(0, 16) || ""}
                onChange={(e) =>
                  setVacation({ ...vacation, end: e.target.value })
                }
              />
            </label>
          </div>
          <label className="field">
            Subject
            <input
              value={vacation.subject}
              onChange={(e) =>
                setVacation({ ...vacation, subject: e.target.value })
              }
            />
          </label>
          <label className="field">
            Message
            <textarea
              rows="3"
              value={vacation.message}
              onChange={(e) =>
                setVacation({ ...vacation, message: e.target.value })
              }
            />
          </label>
          <button className="primary" disabled={busy}>
            Save responder
          </button>
        </form>
        <form
          className="settings-card panel"
          onSubmit={(e) =>
            save(e, async () => {
              const { data } = await api.post(
                "/auth/change-password",
                password,
              );
              useAuth.getState().setSession(data);
              setPassword({ currentPassword: "", password: "" });
            })
          }
        >
          <h2>
            <Lock size={20} /> Change password
          </h2>
          <label className="field">
            Current password
            <input
              type="password"
              required
              value={password.currentPassword}
              onChange={(e) =>
                setPassword({ ...password, currentPassword: e.target.value })
              }
            />
          </label>
          <label className="field">
            New password
            <input
              type="password"
              required
              minLength={8}
              value={password.password}
              onChange={(e) =>
                setPassword({ ...password, password: e.target.value })
              }
            />
          </label>
          <button className="primary" disabled={busy}>
            Update password
          </button>
        </form>
        <div className="settings-card panel">
          <h2>
            <Filter size={20} /> Mail filters
          </h2>
          {rules.map((r) => (
            <div className="rule-item" key={r.id}>
              <button
                className="text-button"
                onClick={() => {
                  setEditing(r.id);
                  setRule(
                    Object.fromEntries(
                      Object.keys(blankRule).map((k) => [k, r[k]]),
                    ),
                  );
                }}
              >
                {r.from_contains || r.subject_contains} →{" "}
                {[
                  r.archive && "Archive",
                  r.mark_read && "Mark read",
                  labels.find((l) => l.id === r.label_id)?.name,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </button>
              <IconButton
                icon={Trash2}
                label="Delete filter"
                onClick={async () => {
                  try {
                    await api.delete("/filters/" + r.id);
                    load();
                  } catch (e) {
                    toast(errorMessage(e));
                  }
                }}
              />
            </div>
          ))}
          <form onSubmit={(e) => save(e, saveRule)}>
            <label className="field">
              From contains
              <input
                value={rule.from_contains}
                onChange={(e) =>
                  setRule({ ...rule, from_contains: e.target.value })
                }
              />
            </label>
            <label className="field">
              Subject contains
              <input
                value={rule.subject_contains}
                onChange={(e) =>
                  setRule({ ...rule, subject_contains: e.target.value })
                }
              />
            </label>
            <label className="field">
              Apply label
              <select
                value={rule.label_id || ""}
                onChange={(e) =>
                  setRule({ ...rule, label_id: e.target.value || null })
                }
              >
                <option value="">None</option>
                {labels.map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={rule.archive}
                onChange={(e) =>
                  setRule({ ...rule, archive: e.target.checked })
                }
              />{" "}
              Archive
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={rule.mark_read}
                onChange={(e) =>
                  setRule({ ...rule, mark_read: e.target.checked })
                }
              />{" "}
              Mark read
            </label>
            <button className="primary" disabled={busy}>
              {editing ? "Update filter" : "Create filter"}
            </button>
          </form>
        </div>
        <div className="settings-card panel">
          <h2>
            <ShieldAlert size={20} /> Blocked senders
          </h2>
          {blocked.map((address) => (
            <div className="rule-item" key={address}>
              <span>{address}</span>
              <button className="text-button" onClick={() => unblock(address)}>
                Unblock
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) =>
              save(e, async () => {
                await api.post("/blocked", { email: block });
                setBlock("");
                load();
              })
            }
          >
            <label className="field">
              Email address
              <input
                type="email"
                required
                value={block}
                onChange={(e) => setBlock(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              Block sender
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
