import { useEffect, useState, useRef } from "react";
import {
  Download,
  Plus,
  Search,
  Tag,
  Trash2,
  Upload,
  Users,
  Pencil,
} from "lucide-react";
import { api, download, errorMessage } from "../api/http";
import { useUI } from "../store/ui";
import { useShallow } from "zustand/react/shallow";
import { useLiveQuery } from "../hooks/useLiveQuery";
import { Empty, IconButton, Loading } from "../components/Common";
import { initials } from "../utils/mail";
const defaults = {
  contacts: { name: "", email: "", phone: "" },
  labels: { name: "", color: "#597d69" },
};
export default function Organize({ kind }) {
  const contacts = kind === "contacts";
  const [query, setQuery] = useState(""),
    [edit, setEdit] = useState(null),
    [form, setForm] = useState(defaults[kind]),
    [error, setError] = useState("");
  const { revision, refresh, toast, openCompose } = useUI(
      useShallow((state) => ({
        revision: state.revision,
        refresh: state.refresh,
        toast: state.toast,
        openCompose: state.openCompose,
      })),
    ),
    file = useRef();
  const {
    data,
    loading,
    waiting,
    error: loadError,
  } = useLiveQuery(
    "/" + kind + (contacts ? "?q=" + encodeURIComponent(query) : ""),
    revision,
  );
  const items = data || [];
  useEffect(() => {
    setEdit(null);
    setQuery("");
    setForm(defaults[kind]);
  }, [kind]);
  function show(item) {
    setEdit(item?.id || "new");
    setForm(
      item
        ? Object.fromEntries(
            Object.keys(defaults[kind]).map((key) => [key, item[key]]),
          )
        : defaults[kind],
    );
    setError("");
  }
  async function submit(e) {
    e.preventDefault();
    try {
      await (edit === "new"
        ? api.post("/" + kind, form)
        : api.put("/" + kind + "/" + edit, form));
      setEdit(null);
      refresh();
      toast(contacts ? "Contact saved" : "Label saved");
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function remove(item) {
    if (!confirm("Delete " + item.name + "?")) return;
    try {
      await api.delete("/" + kind + "/" + item.id);
      refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  async function importCsv(selected) {
    if (!selected) return;
    try {
      const { data } = await api.post("/contacts/import", {
        csv: await selected.text(),
      });
      toast(data.imported + " contacts imported");
      refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  return (
    <section className="management">
      <div className="management-header">
        <div>
          <h1>{contacts ? "Contacts" : "Labels"}</h1>
          <p>
            {contacts
              ? "People you keep in touch with."
              : "Organize conversations in your own way."}
          </p>
        </div>
        <button className="primary" onClick={() => show()}>
          <Plus size={18} /> {contacts ? "New contact" : "New label"}
        </button>
      </div>
      {contacts && (
        <div className="management-toolbar">
          <div className="inline-search">
            <Search size={17} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find contacts"
            />
          </div>
          <button className="secondary" onClick={() => file.current.click()}>
            <Upload size={16} /> Import CSV
          </button>
          <button
            className="secondary"
            onClick={() =>
              download("/contacts/export", "contacts.csv").catch((e) =>
                toast(errorMessage(e)),
              )
            }
          >
            <Download size={16} /> Export
          </button>
          <input
            type="file"
            accept=".csv,text/csv"
            ref={file}
            hidden
            onChange={(e) => {
              importCsv(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </div>
      )}
      {waiting ? (
        loading ? (
          <Loading />
        ) : null
      ) : !data && loadError ? (
        <Empty title="Could not load items" text={loadError} />
      ) : !items.length ? (
        <Empty
          icon={contacts ? Users : Tag}
          title={contacts ? "No contacts yet" : "No labels yet"}
          text={
            contacts
              ? "Add a contact or import a CSV."
              : "Create a label to organize your mail."
          }
        />
      ) : (
        <div className="management-table">
          <div className="table-head">
            <span>Name</span>
            <span>{contacts ? "Email address" : "Color"}</span>
            <span>{contacts ? "Phone" : ""}</span>
            <span>Actions</span>
          </div>
          {items.map((item) => (
            <div className="table-row" key={item.id}>
              <span>
                {contacts ? (
                  <span className="avatar">{initials(item.name)}</span>
                ) : (
                  <Tag size={19} color={item.color} fill={item.color} />
                )}
                <strong>{item.name}</strong>
              </span>
              <span>
                {contacts ? (
                  <button
                    className="text-button"
                    onClick={() => openCompose({ to: [item.email] })}
                  >
                    {item.email}
                  </button>
                ) : (
                  <>
                    <span
                      className="color-swatch"
                      style={{ background: item.color }}
                    />
                    {item.color}
                  </>
                )}
              </span>
              <span>{item.phone}</span>
              <span>
                <IconButton
                  icon={Pencil}
                  label="Edit"
                  onClick={() => show(item)}
                />
                <IconButton
                  icon={Trash2}
                  label="Delete"
                  onClick={() => remove(item)}
                />
              </span>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <div className="modal-backdrop">
          <form className="form-modal panel" onSubmit={submit}>
            <h2>
              {edit === "new" ? "New" : "Edit"} {contacts ? "contact" : "label"}
            </h2>
            {Object.keys(form).map((key) => (
              <label className="field" key={key}>
                {key[0].toUpperCase() + key.slice(1)}
                <input
                  type={
                    key === "email"
                      ? "email"
                      : key === "color"
                        ? "color"
                        : "text"
                  }
                  required={key !== "phone"}
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                />
              </label>
            ))}
            {error && <p className="form-error">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="secondary"
                onClick={() => setEdit(null)}
              >
                Cancel
              </button>
              <button className="primary">Save</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
