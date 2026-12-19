import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarClock,
  Clock,
  Download,
  Eye,
  ExternalLink,
  FileText,
  Forward,
  MoreHorizontal,
  Paperclip,
  Printer,
  ReplyAll,
  Send,
  Star,
  Trash2,
} from "lucide-react";
import { api, download, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { useShallow } from "zustand/react/shallow";
import { useLiveQuery } from "../hooks/useLiveQuery";
import {
  bytes,
  avatarTone,
  cleanHtml,
  initials,
  replyData,
} from "../utils/mail";
import { Empty, IconButton, Loading } from "./Common";
import MessageDocument from "./MessageDocument";
function MessageNavigation({ navigation }) {
  return (
    <div className="thread-navigation">
      <span className="thread-position">
        {navigation.position} of {navigation.total}
      </span>
      <IconButton
        icon={ChevronLeft}
        label="Previous message"
        disabled={!navigation.canPrevious || navigation.navigating}
        onClick={navigation.onPrevious}
      />
      <IconButton
        icon={ChevronRight}
        label="Next message"
        disabled={!navigation.canNext || navigation.navigating}
        onClick={navigation.onNext}
      />
    </div>
  );
}
export default function Thread({
  id,
  initialMessage,
  onClose,
  onAction,
  revision,
  navigation,
}) {
  const [expanded, setExpanded] = useState({}),
    [menu, setMenu] = useState(null),
    [snooze, setSnooze] = useState(""),
    [preview, setPreview] = useState(null),
    [printMessages, setPrintMessages] = useState(null),
    [preparingPrint, setPreparingPrint] = useState(false);
  const user = useAuth((s) => s.user),
    { openCompose, toast, setActiveThread, compose } = useUI(
      useShallow((state) => ({
        openCompose: state.openCompose,
        toast: state.toast,
        setActiveThread: state.setActiveThread,
        compose: state.compose,
      })),
    );
  const initial = useMemo(
    () => (initialMessage ? [initialMessage] : undefined),
    [initialMessage],
  );
  const {
    data: messages,
    loading,
    error,
    errorStatus,
  } = useLiveQuery("/mail/" + id + "/thread", revision, initial);
  const viewed = useRef({ id: null, ids: new Set(), latest: null });
  const scrollRef = useRef(null);
  const quickFiles = useRef(null);
  const nearBottom = useRef(true);
  const printRequest = useRef(null);
  useEffect(() => {
    setActiveThread(id);
    setMenu(null);
    setSnooze("");
    setPreview(null);
    setPrintMessages(null);
    setPreparingPrint(false);
    return () => {
      setActiveThread(null);
      printRequest.current?.abort();
      printRequest.current = null;
    };
  }, [id, setActiveThread]);
  useEffect(() => {
    const clearPrint = () => setPrintMessages(null);
    window.addEventListener("afterprint", clearPrint);
    return () => window.removeEventListener("afterprint", clearPrint);
  }, []);
  useEffect(() => {
    if (errorStatus === 404) onClose();
  }, [errorStatus]);
  useEffect(() => {
    if (!messages?.length) return;
    const visible = messages.filter(
      (message) => !message.is_draft || message.id === id,
    );
    const latest = visible.at(-1)?.id;
    const previous = viewed.current;
    const changedThread = previous.id !== id;
    const newlyViewed = visible.filter(
      (message) => changedThread || !previous.ids.has(message.id),
    );
    viewed.current = {
      id,
      ids: new Set(visible.map((message) => message.id)),
      latest,
    };
    if (changedThread) {
      setExpanded({ [id]: true, [latest]: true });
      scrollRef.current?.scrollTo({ top: 0 });
      nearBottom.current = true;
    } else if (latest && latest !== previous.latest) {
      setExpanded((old) => ({ ...old, [latest]: true }));
      if (nearBottom.current && !useUI.getState().compose) {
        requestAnimationFrame(() =>
          scrollRef.current?.scrollTo({
            top: scrollRef.current.scrollHeight,
            behavior: "smooth",
          }),
        );
      }
    }
    const unread = newlyViewed
      .filter((message) => !message.is_read && !message.is_draft)
      .map((message) => message.id);
    if (unread.length) onAction(unread, "read", { value: true });
  }, [messages, id]);
  useEffect(() => {
    function key(e) {
      if (
        e.key === "r" &&
        !e.target.isContentEditable &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) &&
        !useUI.getState().compose &&
        messages
      ) {
        e.preventDefault();
        const message = messages.filter((item) => !item.is_draft).at(-1);
        if (!message) return;
        const data = replyData(message, user, "reply");
        openCompose({
          ...data,
          inlineThread: id,
          quickReply: data.to.length > 0,
          replyName:
            message.sender_address === user.email
              ? data.to[0] || "recipient"
              : message.sender_name,
        });
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [messages, user, openCompose]);
  async function showPreview(file) {
    try {
      const { data } = await api.get("/attachments/" + file.id, {
        responseType: "blob",
      });
      const url = URL.createObjectURL(
        new Blob([data], { type: file.mime_type }),
      );
      setPreview({ url, file });
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  async function printConversation() {
    if (printRequest.current) return;
    const controller = new AbortController();
    printRequest.current = controller;
    setPreparingPrint(true);
    try {
      // The list preview may contain only one message. Fetch the complete conversation for printing.
      const { data } = await api.get("/mail/" + id + "/thread", {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!data.length) throw new Error("This conversation is empty");
      flushSync(() => setPrintMessages(data));
      await Promise.allSettled(
        [...document.querySelectorAll(".message-print-root .mail-banner")].map(
          (image) => image.decode(),
        ),
      );
      if (!controller.signal.aborted) window.print();
    } catch (error) {
      if (!controller.signal.aborted) toast(errorMessage(error));
    } finally {
      if (printRequest.current === controller) {
        printRequest.current = null;
        if (!controller.signal.aborted) setPreparingPrint(false);
      }
    }
  }
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  if (!messages?.length)
    return (
      <section className="reading-pane">
        <div className="thread-toolbar">
          <IconButton
            icon={ArrowLeft}
            label="Back to mail list"
            onClick={onClose}
          />
          <MessageNavigation navigation={navigation} />
        </div>
        {loading ? (
          <Loading />
        ) : error ? (
          <Empty title="Could not load conversation" text={error} />
        ) : null}
      </section>
    );
  const current = messages.find((m) => m.id === id) || messages.at(-1);
  const latest = messages.filter((m) => !m.is_draft).at(-1) || current;
  const reply = replyData(latest, user, "reply");
  const replyName =
    latest.sender_address === user.email
      ? messages.find((message) => message.sender_address === reply.to[0])
          ?.sender_name ||
        reply.to[0] ||
        "recipient"
      : latest.sender_name;
  function startReply(type = "reply", extra = {}) {
    if (compose) {
      toast("Save or close your current draft first.");
      return;
    }
    const data = replyData(latest, user, type);
    openCompose({
      ...data,
      inlineThread: id,
      quickReply: type === "reply" && data.to.length > 0,
      replyName,
      ...(type === "forward" ? { composeTitle: "Forward message" } : {}),
      ...extra,
    });
  }
  return (
    <section className="reading-pane">
      <div className="thread-toolbar">
        <div className="thread-meta">
          <IconButton
            icon={ArrowLeft}
            label="Back to mail list"
            onClick={onClose}
          />
          {current.labels.map((label) => (
            <span
              className="label-pill"
              key={label.id}
              style={{ background: label.color + "30" }}
            >
              <span className="label-dot" style={{ background: label.color }} />{" "}
              {label.name}
            </span>
          ))}
          <span className="thread-folder">{current.folder}</span>
        </div>
        <div className="thread-actions">
          <IconButton
            icon={Archive}
            label="Archive"
            onClick={() => onAction([id], "move", { folder: "archive" })}
          />
          <div className="relative">
            <IconButton
              icon={Clock}
              label="Snooze"
              onClick={() => setMenu(menu === "snooze" ? null : "snooze")}
            />
            {menu === "snooze" && (
              <div className="small-menu panel">
                <label className="field">
                  Snooze until
                  <input
                    type="datetime-local"
                    value={snooze}
                    onChange={(event) => setSnooze(event.target.value)}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!snooze}
                  onClick={() => {
                    onAction([id], "snooze", {
                      until: new Date(snooze).toISOString(),
                    });
                    setMenu(null);
                  }}
                >
                  Snooze
                </button>
              </div>
            )}
          </div>
          <IconButton
            icon={Trash2}
            label="Trash"
            onClick={() => onAction([id], "trash")}
          />
          <div className="relative">
            <IconButton
              icon={MoreHorizontal}
              label="More options"
              onClick={() => setMenu(menu === "more" ? null : "more")}
            />
            {menu === "more" && (
              <div className="small-menu panel">
                <button
                  onClick={() => {
                    onAction([id], "read", { value: !current.is_read });
                    setMenu(null);
                  }}
                >
                  {current.is_read ? "Mark unread" : "Mark read"}
                </button>
                <button
                  onClick={() => {
                    onAction([id], "move", { folder: "spam" });
                    setMenu(null);
                  }}
                >
                  Report spam
                </button>
                <button
                  onClick={async () => {
                    try {
                      await api.post("/blocked", {
                        email: current.sender_address,
                      });
                      toast("Sender blocked");
                      setMenu(false);
                    } catch (e) {
                      toast(errorMessage(e));
                    }
                  }}
                >
                  Block sender
                </button>
                <button
                  onClick={() => {
                    onAction([id], "important", {
                      value: !current.is_important,
                    });
                    setMenu(false);
                  }}
                >
                  Toggle importance
                </button>
              </div>
            )}
          </div>
          <MessageNavigation navigation={navigation} />
        </div>
      </div>
      <div
        className="thread-content"
        ref={scrollRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          nearBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            130;
        }}
      >
        <div className="thread-subject-row">
          <h1>{current.subject || "(No subject)"}</h1>
          <div className="thread-subject-actions">
            <IconButton
              icon={Printer}
              label="Print conversation"
              disabled={preparingPrint}
              onClick={printConversation}
            />
            <a
              className="icon-button"
              href={"/message/" + encodeURIComponent(id)}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in new window"
              aria-label="Open in new window"
              onClick={(event) => {
                if (
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                window.open(
                  event.currentTarget.href,
                  "_blank",
                  "popup=yes,width=1000,height=800,noopener,noreferrer",
                );
              }}
            >
              <ExternalLink size={19} />
            </a>
          </div>
        </div>
        {messages
          .filter((message) => !message.is_draft || message.id === id)
          .map((message) => (
            <article className="message" key={message.id}>
              <div
                className="message-heading"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter")
                    setExpanded((s) => ({
                      ...s,
                      [message.id]: !s[message.id],
                    }));
                }}
                onClick={() =>
                  setExpanded((s) => ({ ...s, [message.id]: !s[message.id] }))
                }
              >
                <span
                  className={
                    "avatar thread-avatar " + avatarTone(message.sender_address)
                  }
                >
                  {initials(message.sender_name)}
                </span>
                <div className="message-from">
                  <div className="message-identity">
                    <strong>{message.sender_name}</strong>
                    {expanded[message.id] && (
                      <small>&lt;{message.sender_address}&gt;</small>
                    )}
                  </div>
                  {!expanded[message.id] && (
                    <small>{message.body_text.slice(0, 80)}</small>
                  )}
                  {expanded[message.id] && (
                    <small>
                      to{" "}
                      {message.recipients
                        .filter((r) => r.type === "to")
                        .map((r) =>
                          r.address === user.email ? user.name : r.address,
                        )
                        .join(", ")}
                    </small>
                  )}
                </div>
                <time>
                  {new Date(
                    message.sent_at || message.created_at,
                  ).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
                <IconButton
                  icon={Star}
                  label="Star"
                  active={message.is_starred}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAction([message.id], "star", {
                      value: !message.is_starred,
                    });
                  }}
                />
                <ChevronDown size={16} />
              </div>
              {expanded[message.id] && (
                <>
                  {message.banner_image && (
                    <img
                      className="mail-banner"
                      src={message.banner_image}
                      alt="Sender banner"
                    />
                  )}
                  <div
                    className="mail-body"
                    dangerouslySetInnerHTML={{
                      __html: cleanHtml(message.body_html),
                    }}
                  />
                  {message.attachments.length > 0 && (
                    <div className="thread-attachments">
                      {message.attachments.map((file) => (
                        <div className="attachment-card" key={file.id}>
                          <span className="file-tile">
                            <FileText size={17} />
                          </span>
                          <span>
                            <strong>{file.filename}</strong>
                            <small>{bytes(file.size)}</small>
                          </span>
                          {/^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(
                            file.mime_type,
                          ) && (
                            <IconButton
                              icon={Eye}
                              label="Preview attachment"
                              onClick={() => showPreview(file)}
                            />
                          )}
                          <IconButton
                            icon={Download}
                            label="Download attachment"
                            onClick={() =>
                              download(
                                "/attachments/" + file.id,
                                file.filename,
                              ).catch((e) => toast(errorMessage(e)))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </article>
          ))}
      </div>
      <div className="thread-reply">
        {!latest.is_draft && compose?.inlineThread !== id && (
          <div className="quick-reply">
            <div className="quick-reply-heading">
              <span>Reply to {replyName}</span>
              <div>
                <IconButton
                  icon={ReplyAll}
                  label="Reply all"
                  onClick={() => startReply("all")}
                />
                <button
                  className="quick-forward"
                  onClick={() => startReply("forward")}
                >
                  <Forward size={14} /> Forward
                </button>
              </div>
            </div>
            <button
              className="quick-reply-placeholder"
              onClick={() => startReply()}
            >
              Write a quick reply…
            </button>
            <div className="quick-reply-toolbar">
              <input
                ref={quickFiles}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  if (event.target.files.length)
                    startReply("reply", {
                      filesToUpload: Array.from(event.target.files),
                    });
                  event.target.value = "";
                }}
              />
              <IconButton
                icon={Paperclip}
                label="Attach files"
                onClick={() => quickFiles.current.click()}
              />
              <IconButton
                icon={CalendarClock}
                label="Schedule reply"
                onClick={() => startReply("reply", { scheduleOpen: true })}
              />
              <button className="primary" disabled>
                <Send size={14} /> Send reply
              </button>
            </div>
          </div>
        )}
        <div id={"thread-reply-" + id} />
      </div>
      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}>
          <div
            className="preview-modal panel"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between">
              <strong>{preview.file.filename}</strong>
              <button onClick={() => setPreview(null)}>Close</button>
            </div>
            {preview.file.mime_type.startsWith("image/") ? (
              <img src={preview.url} alt={preview.file.filename} />
            ) : (
              <iframe
                title={preview.file.filename}
                src={preview.url}
                sandbox=""
              />
            )}
          </div>
        </div>
      )}
      {printMessages &&
        createPortal(
          <div className="message-print-root" aria-hidden="true">
            <MessageDocument messages={printMessages} messageId={id} />
          </div>,
          document.body,
        )}
    </section>
  );
}
