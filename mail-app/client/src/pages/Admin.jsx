import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  Mail,
  Plus,
  Search,
  Users,
} from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useLiveQuery } from "../hooks/useLiveQuery";
import { useUI } from "../store/ui";
import { Empty, Loading } from "../components/Common";
import BannerSettings from "../components/BannerSettings";

function AdminDialog({
  title,
  children,
  onSubmit,
  onClose,
  busy,
  error,
  submitLabel,
}) {
  return (
    <div className="modal-backdrop">
      <form className="form-modal panel" onSubmit={onSubmit}>
        <h2>{title}</h2>
        {children}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Admin() {
  const {
    data: companies,
    waiting,
    loading,
    error: loadError,
  } = useLiveQuery("/admin/companies");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const toast = useUI((state) => state.toast);
  const matching = (companies || []).filter((company) =>
    (company.name + " " + company.domain)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/admin/companies", { name, domain });
      toast("Company created");
      navigate("/admin/companies/" + data.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="management company-management">
      <div className="management-header">
        <div>
          <h1>Companies</h1>
          <p>Manage company domains, mailboxes and assigned users.</p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setName("");
            setDomain("");
            setError("");
            setCreating(true);
          }}
        >
          <Plus size={18} /> Create company
        </button>
      </div>
      <div className="management-toolbar">
        <div className="inline-search">
          <Search size={17} />
          <input
            aria-label="Find company"
            placeholder="Find a company"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <small>{companies?.length || 0} companies</small>
      </div>
      {waiting ? (
        loading ? (
          <Loading />
        ) : null
      ) : !companies && loadError ? (
        <Empty title="Could not load companies" text={loadError} />
      ) : matching.length ? (
        <div className="company-grid">
          {matching.map((company) => (
            <Link
              to={"/admin/companies/" + company.id}
              className="company-card panel"
              key={company.id}
            >
              <div className="company-card-heading">
                <span className="company-icon">
                  <Building2 size={22} />
                </span>
                <div>
                  <h2>{company.name}</h2>
                  <small>@{company.domain}</small>
                </div>
                <ChevronRight size={18} />
              </div>
              <div className="company-stats">
                <span>
                  <Mail size={15} />
                  <strong>{company.mailbox_count}</strong> Mailboxes
                </span>
                <span>
                  <Users size={15} />
                  <strong>{company.user_count}</strong> Users
                </span>
                {company.suspended_count > 0 && (
                  <span className="company-suspended">
                    {company.suspended_count} suspended
                  </span>
                )}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Empty
          icon={Building2}
          title="No companies found"
          text="Create a company to start adding mailboxes."
        />
      )}
      {creating && (
        <AdminDialog
          title="Create company"
          submitLabel="Create company"
          onSubmit={create}
          onClose={() => setCreating(false)}
          busy={busy}
          error={error}
        >
          <label className="field">
            Company name
            <input
              required
              maxLength={100}
              placeholder="MK Technologies"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            Mail domain
            <input
              required
              placeholder="mk.com"
              value={domain}
              onChange={(event) => setDomain(event.target.value)}
            />
            <small>Mailboxes will use this domain, such as john@mk.com.</small>
          </label>
        </AdminDialog>
      )}
    </section>
  );
}

export function AdminCompany() {
  const { id } = useParams();
  const [revision, setRevision] = useState(0);
  const {
    data,
    waiting,
    loading,
    error: loadError,
    updateData,
  } = useLiveQuery("/admin/companies/" + id, revision);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toast = useUI((state) => state.toast);
  const company = data?.company;
  const mailboxes = data?.mailboxes || [];
  const matching = mailboxes.filter((mailbox) =>
    (mailbox.email + " " + (mailbox.user_name || ""))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  function show(type, mailbox = null) {
    setDialog({ type, mailbox });
    setForm(
      type === "rename"
        ? { name: company.name }
        : type === "mailbox"
          ? { local_part: "" }
          : { name: "", password: "" },
    );
    setError("");
  }
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (dialog.type === "rename") {
        const { data: updated } = await api.patch(
          "/admin/companies/" + id,
          form,
        );
        updateData((previous) => ({
          ...previous,
          company: { ...previous.company, ...updated },
        }));
        toast("Company renamed");
      } else if (dialog.type === "mailbox") {
        const { data: mailbox } = await api.post(
          "/admin/companies/" + id + "/mailboxes",
          form,
        );
        updateData((previous) => ({
          ...previous,
          mailboxes: [...previous.mailboxes, mailbox].sort((a, b) =>
            a.email.localeCompare(b.email),
          ),
        }));
        toast("Mailbox reserved. Add a user to activate it.");
      } else {
        const { data: user } = await api.post(
          "/admin/mailboxes/" + dialog.mailbox.id + "/assign",
          form,
        );
        updateData((previous) => ({
          ...previous,
          mailboxes: previous.mailboxes.map((mailbox) =>
            mailbox.id === dialog.mailbox.id
              ? {
                  ...mailbox,
                  user_id: user.id,
                  user_name: user.name,
                  role: user.role,
                  status: "active",
                }
              : mailbox,
          ),
        }));
        toast("User added to " + user.email);
      }
      setDialog(null);
      setForm({});
      setRevision((value) => value + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function toggleStatus(mailbox) {
    const suspended = mailbox.status !== "suspended";
    if (
      suspended &&
      !window.confirm(
        "Suspend " +
          mailbox.email +
          "? The user will be signed out, scheduled outgoing messages cancelled, and incoming mail blocked until reactivated.",
      )
    )
      return;
    setBusy(true);
    try {
      await api.patch("/admin/mailboxes/" + mailbox.id + "/status", {
        suspended,
      });
      updateData((previous) => ({
        ...previous,
        mailboxes: previous.mailboxes.map((item) =>
          item.id === mailbox.id
            ? { ...item, status: suspended ? "suspended" : "active" }
            : item,
        ),
      }));
      toast(suspended ? "Mailbox suspended" : "Mailbox reactivated");
      setRevision((value) => value + 1);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="management company-management">
      <Link className="company-back text-button" to="/admin">
        <ArrowLeft size={16} /> All companies
      </Link>
      {waiting ? (
        loading ? (
          <Loading />
        ) : null
      ) : !company ? (
        <Empty
          title="Could not load company"
          text={loadError || "Company not found."}
        />
      ) : (
        <>
          <div className="management-header">
            <div>
              <h1>{company.name}</h1>
              <p>
                @{company.domain} · {mailboxes.length}{" "}
                {mailboxes.length === 1 ? "mailbox" : "mailboxes"}
              </p>
            </div>
            <div className="company-heading-actions">
              <button className="secondary" onClick={() => show("rename")}>
                Rename
              </button>
              <button className="primary" onClick={() => show("mailbox")}>
                <Plus size={18} /> Create mailbox
              </button>
            </div>
          </div>
          <BannerSettings
            key={company.id}
            title="Company mail banner"
            description="This banner is the default for outgoing mail from this company."
            image={company.banner_image}
            onSave={async (image) => {
              const { data: updated } = await api.put(
                "/admin/companies/" + id + "/banner",
                { image },
              );
              updateData((previous) => ({ ...previous, company: updated }));
              toast(image ? "Company banner saved" : "Company banner removed");
            }}
          />
          <div className="management-toolbar">
            <div className="inline-search">
              <Search size={17} />
              <input
                aria-label="Find mailbox or user"
                placeholder="Find a mailbox or user"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <small>
              {
                mailboxes.filter((mailbox) => mailbox.status === "active")
                  .length
              }{" "}
              active ·{" "}
              {
                mailboxes.filter((mailbox) => mailbox.status === "unassigned")
                  .length
              }{" "}
              unassigned ·{" "}
              {
                mailboxes.filter((mailbox) => mailbox.status === "suspended")
                  .length
              }{" "}
              suspended
            </small>
          </div>
          {matching.length ? (
            <div className="management-table company-mailboxes">
              <div className="table-head">
                <span>Mail address</span>
                <span>Assigned user</span>
                <span>Status</span>
                <span>Manage</span>
              </div>
              {matching.map((mailbox) => (
                <div className="table-row" key={mailbox.id}>
                  <span>
                    <Mail size={17} />
                    <strong>{mailbox.email}</strong>
                  </span>
                  <span>{mailbox.user_name || "—"}</span>
                  <span>
                    <span className={"mailbox-status status-" + mailbox.status}>
                      {mailbox.status === "unassigned"
                        ? "Unassigned"
                        : mailbox.status === "active"
                          ? "Active"
                          : "Suspended"}
                    </span>
                  </span>
                  <span>
                    {mailbox.status === "unassigned" ? (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => show("assign", mailbox)}
                      >
                        <Plus size={15} /> Add user
                      </button>
                    ) : mailbox.role === "admin" ? (
                      <small>Administrator</small>
                    ) : (
                      <button
                        className={
                          mailbox.status === "suspended"
                            ? "primary"
                            : "secondary suspend-button"
                        }
                        disabled={busy}
                        onClick={() => toggleStatus(mailbox)}
                      >
                        {mailbox.status === "suspended"
                          ? "Reactivate"
                          : "Suspend"}
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={Mail}
              title="No mailboxes found"
              text="Reserve a mailbox address, then add its user."
            />
          )}
        </>
      )}
      {dialog && (
        <AdminDialog
          title={
            dialog.type === "rename"
              ? "Rename company"
              : dialog.type === "mailbox"
                ? "Create mailbox"
                : "Add mailbox user"
          }
          submitLabel={
            dialog.type === "rename"
              ? "Save name"
              : dialog.type === "mailbox"
                ? "Create mailbox"
                : "Add user"
          }
          onSubmit={save}
          onClose={() => {
            setDialog(null);
            setForm({});
          }}
          busy={busy}
          error={error}
        >
          {dialog.type === "rename" ? (
            <label className="field">
              Company name
              <input
                required
                value={form.name}
                maxLength={100}
                onChange={(event) => setForm({ name: event.target.value })}
              />
            </label>
          ) : dialog.type === "mailbox" ? (
            <label className="field">
              Mailbox address
              <div className="domain-input">
                <input
                  required
                  maxLength={64}
                  placeholder="john"
                  value={form.local_part}
                  onChange={(event) =>
                    setForm({ local_part: event.target.value })
                  }
                />
                <span>@{company.domain}</span>
              </div>
              <small>The address is reserved until you assign its user.</small>
            </label>
          ) : (
            <>
              <label className="field">
                Mailbox address
                <input readOnly value={dialog.mailbox.email} />
              </label>
              <label className="field">
                Full name
                <input
                  required
                  maxLength={100}
                  placeholder="John Smith"
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                />
              </label>
              <label className="field">
                Initial password
                <input
                  required
                  type="password"
                  minLength={8}
                  maxLength={72}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) =>
                    setForm({ ...form, password: event.target.value })
                  }
                />
                <small>
                  The user will sign in with this mailbox address and password.
                </small>
              </label>
            </>
          )}
        </AdminDialog>
      )}
    </section>
  );
}
