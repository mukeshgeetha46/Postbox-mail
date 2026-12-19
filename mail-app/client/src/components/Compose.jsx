import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  CalendarClock,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  Paperclip,
  Send,
  Strikethrough,
  Trash2,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useUI } from "../store/ui";
import { useShallow } from "zustand/react/shallow";
import { bytes, cleanHtml, draftData } from "../utils/mail";
import { IconButton } from "./Common";
function Recipients({ label, values, onChange }) {
  const [input, setInput] = useState(""),
    [suggestions, setSuggestions] = useState([]),
    [focused, setFocused] = useState(false),
    [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!focused) {
      setSuggestions([]);
      return;
    }
    let live = true;
    const timer = setTimeout(
      () =>
        api
          .get("/contacts/suggest", { params: { q: input } })
          .then(({ data }) => {
            if (live) setSuggestions(data);
          })
          .catch(() => {}),
      250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [input, focused]);
  function add(value) {
    const addresses = value
      .split(/[,;\s]+/)
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    if (!addresses.length) return;
    if (addresses.some((v) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) {
      setInvalid(true);
      return;
    }
    onChange([...new Set([...values, ...addresses])]);
    setInput("");
    setSuggestions([]);
    setFocused(false);
    setInvalid(false);
  }
  return (
    <div className="recipient-row">
      <span>{label}</span>
      <div className="recipient-chips">
        {values.map((v) => (
          <span className="chip" key={v}>
            {v}
            <button
              aria-label={"Remove " + v}
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              <X size={13} />
            </button>
          </span>
        ))}
        <input
          value={input}
          aria-label={label}
          aria-invalid={invalid}
          placeholder={values.length ? "" : "Find users by name or address"}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            setInput(e.target.value);
            setFocused(true);
            setInvalid(false);
          }}
          onBlur={() => {
            setFocused(false);
            if (input.trim()) add(input);
          }}
          onKeyDown={(e) => {
            if (["Enter", ",", ";", "Tab"].includes(e.key) && input.trim()) {
              e.preventDefault();
              add(input);
            } else if (e.key === "Backspace" && !input)
              onChange(values.slice(0, -1));
          }}
        />
        {focused && suggestions.length > 0 && (
          <div className="suggestions panel">
            {suggestions
              .filter((s) => !values.includes(s.email))
              .map((s) => (
                <button
                  key={s.email}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(s.email)}
                >
                  <strong>{s.name}</strong>
                  <small>{s.email}</small>
                </button>
              ))}
          </div>
        )}
        {invalid && (
          <small className="form-error">Enter a valid email address.</small>
        )}
      </div>
    </div>
  );
}
export default function Compose({ initial }) {
  const {
    closeCompose,
    refreshMail,
    refreshDrafts,
    toast,
    openCompose,
    activeThread,
  } = useUI(
    useShallow((state) => ({
      closeCompose: state.closeCompose,
      refreshMail: state.refreshMail,
      refreshDrafts: state.refreshDrafts,
      toast: state.toast,
      openCompose: state.openCompose,
      activeThread: state.activeThread,
    })),
  );
  const [data, setData] = useState(() => ({
    to: [],
    cc: [],
    bcc: [],
    subject: "",
    body_html: "",
    ...(initial.id
      ? draftData(initial)
      : {
          to: initial.to || [],
          cc: initial.cc || [],
          bcc: initial.bcc || [],
          subject: initial.subject || "",
          body_html: initial.body_html || "",
          parent_id: initial.parent_id,
        }),
  }));
  const [branding, setBranding] = useState(null);
  const [brandingError, setBrandingError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api
      .get("/branding", {
        params: { draft_id: initial.id },
        signal: controller.signal,
      })
      .then(({ data }) => {
        setBranding(data);
        setData((current) =>
          current.banner_id === undefined
            ? {
                ...current,
                banner_id:
                  data.company_banner_id || data.personal_banner_id || null,
              }
            : current,
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setBrandingError(errorMessage(error));
      });
    return () => controller.abort();
  }, [initial.id]);
  const options = branding
    ? [
        ...(branding.company_banner_id
          ? [
              {
                id: branding.company_banner_id,
                image: branding.company_image,
                label: "Company banner",
              },
            ]
          : []),
        ...(branding.personal_banner_id
          ? [
              {
                id: branding.personal_banner_id,
                image: branding.personal_image,
                label: "Personal banner",
              },
            ]
          : []),
        ...(branding.saved_banner
          ? [{ ...branding.saved_banner, label: "Saved draft banner" }]
          : []),
      ]
    : [];
  const selectedBanner =
    data.banner_id === undefined ? options[0]?.id || "" : data.banner_id || "";
  const bannerPreview =
    options.find((option) => option.id === selectedBanner)?.image ||
    (initial.banner_id === selectedBanner ? initial.banner_image : null);
  const [files, setFiles] = useState(initial.attachments || []),
    [showCc, setShowCc] = useState(
      Boolean(
        initial.cc?.length ||
        initial.bcc?.length ||
        initial.recipients?.some((r) => r.type !== "to"),
      ),
    ),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(null),
    [minimized, setMinimized] = useState(false),
    [expanded, setExpanded] = useState(false),
    [schedule, setSchedule] = useState(""),
    [showSchedule, setShowSchedule] = useState(Boolean(initial.scheduleOpen));
  const draftId = useRef(initial.id),
    latest = useRef(data),
    queue = useRef(Promise.resolve()),
    inputRef = useRef(),
    timer = useRef();
  latest.current = data;
  const editor = useEditor({
    extensions: [StarterKit],
    content: cleanHtml(data.body_html),
    autofocus: initial.quickReply ? "start" : false,
    onUpdate: ({ editor }) =>
      setData((d) => ({ ...d, body_html: editor.getHTML() })),
    editorProps: {
      attributes: { class: "compose-editor", "aria-label": "Message body" },
    },
  });
  const persist = useCallback(() => {
    clearTimeout(timer.current);
    const snapshot = latest.current;
    const task = queue.current
      .catch(() => {})
      .then(async () => {
        const result = draftId.current
          ? await api.put("/mail/drafts/" + draftId.current, snapshot)
          : await api.post("/mail/drafts", snapshot);
        draftId.current = result.data.id;
        setData((current) =>
          current.banner_id === undefined
            ? { ...current, banner_id: result.data.banner_id ?? null }
            : current,
        );
        setStatus("Saved");
        refreshDrafts();
        return draftId.current;
      });
    queue.current = task;
    return task;
  }, [refreshDrafts]);
  useEffect(() => {
    if (
      !draftId.current &&
      !data.to.length &&
      !data.cc.length &&
      !data.bcc.length &&
      !data.subject &&
      !data.body_html
    )
      return;
    setStatus("Saving…");
    timer.current = setTimeout(
      () => persist().catch((e) => setStatus(errorMessage(e))),
      850,
    );
    return () => clearTimeout(timer.current);
  }, [data, persist]);
  async function upload(selected) {
    if (!selected.length) return;
    setBusy(true);
    try {
      const id = await persist();
      for (const file of selected) {
        if (file.size > 25 * 1024 * 1024) {
          toast(file.name + " exceeds 25 MB");
          continue;
        }
        const form = new FormData();
        form.append("file", file);
        const { data: attachment } = await api.post(
          "/attachments/" + id,
          form,
          {
            onUploadProgress: (e) =>
              setProgress(Math.round((e.progress || 0) * 100)),
          },
        );
        setFiles((old) => [...old, attachment]);
        refreshDrafts();
      }
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }
  const uploadedInitialFiles = useRef(false);
  useEffect(() => {
    if (!uploadedInitialFiles.current && initial.filesToUpload?.length) {
      uploadedInitialFiles.current = true;
      upload(initial.filesToUpload);
    }
  }, []);
  async function removeFile(file) {
    try {
      await api.delete("/attachments/" + file.id);
      setFiles((old) => old.filter((f) => f.id !== file.id));
      refreshDrafts();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  async function send() {
    if (!data.to.length && !data.cc.length && !data.bcc.length) {
      toast("Add a recipient first");
      return;
    }
    if (showSchedule && (!schedule || Date.parse(schedule) <= Date.now())) {
      toast("Choose a future send time");
      return;
    }
    setBusy(true);
    try {
      const id = await persist();
      const { data: message } = await api.post(
        "/mail/drafts/" + id + "/send",
        showSchedule ? { scheduled_at: new Date(schedule).toISOString() } : {},
      );
      closeCompose();
      refreshMail();
      if (message.status === "sent") {
        toast("Message sent");
        return;
      }
      toast(showSchedule ? "Message scheduled" : "Sending message…", {
        label: showSchedule ? "Cancel" : "Undo",
        run: async () => {
          try {
            const { data } = await api.post("/mail/" + id + "/undo");
            openCompose(data);
            refreshMail();
          } catch (e) {
            toast(errorMessage(e));
          }
        },
      });
    } catch (e) {
      toast(errorMessage(e));
      setBusy(false);
    }
  }
  async function close(discard = false) {
    setBusy(true);
    clearTimeout(timer.current);
    try {
      if (discard) {
        await queue.current.catch(() => {});
        if (draftId.current)
          await api.delete("/mail/drafts/" + draftId.current);
      } else if (
        draftId.current ||
        data.subject ||
        data.to.length ||
        data.cc.length ||
        data.bcc.length ||
        data.body_html
      )
        await persist();
      closeCompose();
      refreshDrafts();
    } catch (e) {
      toast(errorMessage(e));
      setBusy(false);
    }
  }
  const inlineTarget =
    !expanded && !minimized && initial.inlineThread === activeThread
      ? document.getElementById("thread-reply-" + activeThread)
      : null;
  const compact = Boolean(inlineTarget && initial.quickReply);
  useEffect(() => {
    if (inlineTarget)
      inlineTarget.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [inlineTarget]);
  const composer = (
    <div
      className={
        "compose-window " +
        (inlineTarget ? "inline-compose " : expanded ? "expanded " : "") +
        (compact ? "compact-reply " : "") +
        (minimized ? "minimized" : "")
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy) upload([...e.dataTransfer.files]);
      }}
    >
      <div className="compose-header">
        <strong>
          {compact
            ? "Reply to " + (initial.replyName || "recipient")
            : initial.composeTitle ||
              (initial.parent_id ? "Reply" : "New message")}
        </strong>
        <span>{status}</span>
        {!compact && (
          <IconButton
            icon={Minus}
            label={minimized ? "Restore" : "Minimize"}
            onClick={() => setMinimized(!minimized)}
          />
        )}
        <IconButton
          icon={expanded ? Minimize2 : Maximize2}
          label="Resize"
          onClick={() => {
            setExpanded(!expanded);
            setMinimized(false);
          }}
        />
        <IconButton
          icon={X}
          label="Save and close"
          onClick={() => close()}
          disabled={busy}
        />
      </div>
      {!minimized && (
        <>
          {!compact && (
            <>
              <div className="recipient-top">
                <Recipients
                  label="To"
                  values={data.to}
                  onChange={(to) => setData((d) => ({ ...d, to }))}
                />
                <button
                  className="text-button"
                  onClick={() => setShowCc(!showCc)}
                >
                  Cc Bcc
                </button>
              </div>
              {showCc && (
                <>
                  <Recipients
                    label="Cc"
                    values={data.cc}
                    onChange={(cc) => setData((d) => ({ ...d, cc }))}
                  />
                  <Recipients
                    label="Bcc"
                    values={data.bcc}
                    onChange={(bcc) => setData((d) => ({ ...d, bcc }))}
                  />
                </>
              )}
              <label className="compose-subject">
                <span>Subject</span>
                <input
                  value={data.subject}
                  onChange={(e) =>
                    setData((d) => ({ ...d, subject: e.target.value }))
                  }
                />
              </label>
            </>
          )}
          {(options.length > 0 || selectedBanner) && (
            <label className="compose-banner-select">
              <span>Banner</span>
              <select
                aria-label="Email banner"
                value={selectedBanner}
                disabled={busy || !branding}
                onChange={(event) =>
                  setData((current) => ({
                    ...current,
                    banner_id: event.target.value || null,
                  }))
                }
              >
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
                {selectedBanner &&
                  !options.some((option) => option.id === selectedBanner) && (
                    <option value={selectedBanner}>Saved draft banner</option>
                  )}
                <option value="">No banner</option>
              </select>
            </label>
          )}
          <div className="editor-scroll">
            {bannerPreview && (
              <img
                className="compose-mail-banner"
                src={bannerPreview}
                alt="Outgoing email banner"
              />
            )}
            <EditorContent editor={editor} />
          </div>
          <div className="attachments-list">
            {files.map((file) => (
              <div className="attachment-chip" key={file.id}>
                <Paperclip size={16} />
                <span>
                  {file.filename}
                  <small>{bytes(file.size)}</small>
                </span>
                <IconButton
                  icon={X}
                  label="Remove attachment"
                  onClick={() => removeFile(file)}
                />
              </div>
            ))}
            {progress !== null && <progress value={progress} max="100" />}
          </div>
          <div className="format-toolbar">
            {[
              [Bold, "Bold", "toggleBold"],
              [Italic, "Italic", "toggleItalic"],
              [Strikethrough, "Strike", "toggleStrike"],
              [List, "Bullet list", "toggleBulletList"],
              [ListOrdered, "Numbered list", "toggleOrderedList"],
            ].map(([Icon, label, method]) => (
              <IconButton
                key={label}
                icon={Icon}
                label={label}
                onClick={() => editor?.chain().focus()[method]().run()}
              />
            ))}
          </div>
          {brandingError && (
            <small className="form-error compose-banner-error">
              {brandingError}
            </small>
          )}
          {showSchedule && (
            <label className="schedule-field">
              Send at{" "}
              <input
                type="datetime-local"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
              />
            </label>
          )}
          <div className="compose-footer">
            <button className="primary" disabled={busy} onClick={send}>
              <Send size={16} />{" "}
              {showSchedule ? "Schedule" : compact ? "Send reply" : "Send"}
            </button>
            <IconButton
              icon={CalendarClock}
              label="Schedule send"
              active={showSchedule}
              onClick={() => setShowSchedule(!showSchedule)}
            />
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                upload([...e.target.files]);
                e.target.value = "";
              }}
            />
            <IconButton
              icon={Paperclip}
              label="Attach files"
              disabled={busy}
              onClick={() => inputRef.current.click()}
            />
            <span className="compose-hint">Drop files here · 25 MB each</span>
            <IconButton
              icon={Trash2}
              label="Discard draft"
              disabled={busy}
              onClick={() => close(true)}
            />
          </div>
        </>
      )}
    </div>
  );
  return inlineTarget ? createPortal(composer, inlineTarget) : composer;
}
