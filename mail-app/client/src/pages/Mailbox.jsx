import { useEffect, useRef, useState } from "react";
import {
  useLocation,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Inbox,
  Mail,
  MailOpen,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Star,
  Tag,
  Trash2,
} from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { useShallow } from "zustand/react/shallow";
import { useLiveQuery } from "../hooks/useLiveQuery";
import { avatarTone, initials, timeLabel } from "../utils/mail";
import { Empty, IconButton, Loading } from "../components/Common";
import { folders } from "../components/Layout";
import Thread from "../components/Thread";
const emptyResult = { items: [], total: 0 };
export default function Mailbox() {
  const { folder = "inbox" } = useParams(),
    [params] = useSearchParams(),
    { labels } = useOutletContext();
  const { mailRevision, draftRevision, refreshMail, openCompose, toast } =
    useUI(
      useShallow((state) => ({
        mailRevision: state.mailRevision,
        draftRevision: folder === "drafts" ? state.draftRevision : 0,
        refreshMail: state.refreshMail,
        openCompose: state.openCompose,
        toast: state.toast,
      })),
    );
  const user = useAuth((s) => s.user);
  const [selected, setSelected] = useState([]),
    [active, setActive] = useState(null),
    [activeMessage, setActiveMessage] = useState(null),
    [activePosition, setActivePosition] = useState(0),
    [navigating, setNavigating] = useState(false),
    [page, setPage] = useState(1),
    [sort, setSort] = useState("newest"),
    [menu, setMenu] = useState(null),
    [snooze, setSnooze] = useState("");
  const location = useLocation();
  const navigationRequest = useRef(null);
  const activeRef = useRef(null);
  const listRef = useRef(null);
  const listScroll = useRef(0);
  const limit = user.settings?.pageSize || 25,
    query = params.toString();
  const label = labels.find((l) => l.id === params.get("label"));
  const title =
    label?.name ||
    (params.get("q") ||
    params.get("from") ||
    params.get("to") ||
    params.get("subject")
      ? "Search results"
      : folders.find((f) => f[0] === folder)?.[1] || "Mailbox");
  useEffect(() => {
    navigationRequest.current?.abort();
    navigationRequest.current = null;
    setNavigating(false);
    setPage(1);
    setActive(null);
    activeRef.current = null;
    setActiveMessage(null);
    setSelected([]);
    listScroll.current = 0;
    return () => navigationRequest.current?.abort();
  }, [folder, query, location.key]);
  function mailboxUrl(pageNumber) {
    const requestParams = new URLSearchParams(query);
    Object.entries({ folder, page: pageNumber, limit, sort }).forEach(
      ([key, value]) => requestParams.set(key, value),
    );
    return "/mail?" + requestParams.toString();
  }
  const {
    data: loadedResult,
    loading,
    waiting,
    error,
    updateData,
    primeData,
  } = useLiveQuery(
    mailboxUrl(page),
    folder === "drafts" ? mailRevision + ":" + draftRevision : mailRevision,
  );
  const result = loadedResult || emptyResult;
  useEffect(() => {
    if (!active && loadedResult && page > 1 && !loadedResult.items.length)
      setPage(page - 1);
  }, [loadedResult, page, active]);
  const items = result.items;
  const activeIndex = items.findIndex((mail) => mail.id === active);
  const currentIndex =
    activeIndex >= 0 ? activeIndex : Math.min(activePosition, items.length);
  const previousIndex = currentIndex - 1;
  const nextIndex = activeIndex >= 0 ? currentIndex + 1 : currentIndex;
  const canPrevious = previousIndex >= 0 || page > 1;
  const canNext = nextIndex < items.length || page * limit < result.total;
  const position = Math.min(
    (page - 1) * limit + currentIndex + 1,
    Math.max(result.total, 1),
  );
  useEffect(() => {
    if (activeIndex >= 0) setActivePosition(activeIndex);
  }, [activeIndex]);
  useEffect(() => {
    if (!active && listRef.current)
      listRef.current.scrollTop = listScroll.current;
  }, [active, page]);

  function closeMessage() {
    navigationRequest.current?.abort();
    navigationRequest.current = null;
    setNavigating(false);
    setActive(null);
    activeRef.current = null;
    setActiveMessage(null);
  }
  function changePage(nextPage) {
    listScroll.current = 0;
    if (listRef.current) listRef.current.scrollTop = 0;
    setSelected([]);
    setPage(nextPage);
  }
  async function act(ids, action, extra = {}) {
    if (!ids.length) return;
    try {
      await api.post("/mail/actions/bulk", { ids, action, ...extra });
      const flags = {
        read: "is_read",
        star: "is_starred",
        important: "is_important",
      };
      if (flags[action]) {
        updateData((previous) => ({
          ...previous,
          items: previous.items.map((mail) =>
            ids.includes(mail.id)
              ? { ...mail, [flags[action]]: extra.value }
              : mail,
          ),
        }));
      }
      if (["move", "trash", "delete", "restore", "snooze"].includes(action)) {
        setSelected([]);
        if (ids.includes(activeRef.current)) closeMessage();
      }
      refreshMail();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  function open(mail, index = items.findIndex((item) => item.id === mail.id)) {
    if (mail.folder === "drafts" && mail.status !== "queued") {
      openCompose(mail);
      return;
    }
    if (!active && listRef.current)
      listScroll.current = listRef.current.scrollTop;
    setSelected([]);
    setActiveMessage(mail);
    setActivePosition(Math.max(index, 0));
    activeRef.current = mail.id;
    setActive(mail.id);
  }
  async function navigateMessage(direction) {
    if (navigating || navigationRequest.current || !active) return;
    if (direction < 0 ? !canPrevious : !canNext) return;
    const targetIndex = direction < 0 ? previousIndex : nextIndex;
    if (targetIndex >= 0 && targetIndex < items.length) {
      open(items[targetIndex], targetIndex);
      return;
    }

    const targetPage = page + direction;
    const controller = new AbortController();
    navigationRequest.current = controller;
    setNavigating(true);
    try {
      const url = mailboxUrl(targetPage);
      const { data } = await api.get(url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const index = direction < 0 ? data.items.length - 1 : 0;
      const mail = data.items[index];
      if (mail) {
        primeData(url, data);
        listScroll.current = 0;
        setPage(targetPage);
        open(mail, index);
      } else {
        refreshMail();
      }
    } catch (error) {
      if (!controller.signal.aborted) toast(errorMessage(error));
    } finally {
      if (navigationRequest.current === controller) {
        navigationRequest.current = null;
        setNavigating(false);
      }
    }
  }
  useEffect(() => {
    function key(e) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
        useUI.getState().compose
      )
        return;
      const ids = active ? [active] : selected;
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        if (active) navigateMessage(e.key === "j" ? 1 : -1);
        else if (items.length) open(e.key === "j" ? items[0] : items.at(-1));
      }
      if (e.key === "Escape" && active) closeMessage();
      if (e.key === "e" && ids.length) {
        e.preventDefault();
        act(ids, "move", { folder: "archive" });
      }
      if (e.key === "#" && ids.length) {
        e.preventDefault();
        act(ids, "trash");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    active,
    selected,
    items,
    page,
    navigating,
    currentIndex,
    result.total,
    folder,
    query,
    sort,
  ]);
  const toggle = (id) =>
    setSelected((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
    );
  const selection = selected.length > 0;
  const contextIds = selection ? selected : active ? [active] : [];
  async function emptyTrash() {
    if (!confirm("Permanently delete every message in trash?")) return;
    try {
      await api.delete("/mail/actions/trash");
      refreshMail();
      toast("Trash emptied");
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  async function undo(mail) {
    try {
      const { data } = await api.post("/mail/" + mail.id + "/undo");
      openCompose(data);
      refreshMail();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  return (
    <div className={"mailbox " + (active ? "has-thread" : "")}>
      <section className="mail-list-pane">
        <div className="mail-heading">
          <div>
            <h1>{title}</h1>
            <p>
              {loadedResult
                ? `${result.total} ${result.total === 1 ? "message" : "messages"}`
                : " "}
            </p>
          </div>
          <div className="heading-actions">
            {folder === "trash" && (
              <button className="secondary" onClick={emptyTrash}>
                Empty trash
              </button>
            )}
            <button
              className="secondary sort-button"
              onClick={() => {
                setSort(sort === "newest" ? "oldest" : "newest");
                changePage(1);
              }}
            >
              {sort === "newest" ? (
                <ArrowDown size={15} />
              ) : (
                <ArrowUp size={15} />
              )}{" "}
              {sort === "newest" ? "Newest" : "Oldest"}
            </button>
          </div>
        </div>
        <div className="list-toolbar">
          <label className="select-all">
            <input
              type="checkbox"
              aria-label="Select all messages"
              checked={
                items.length > 0 && items.every((m) => selected.includes(m.id))
              }
              onChange={(e) =>
                setSelected(e.target.checked ? items.map((m) => m.id) : [])
              }
            />
          </label>
          {selection ? (
            <>
              <span className="selected-count">{selected.length} selected</span>
              <IconButton
                icon={Archive}
                label="Archive"
                onClick={() => act(selected, "move", { folder: "archive" })}
              />
              <IconButton
                icon={Trash2}
                label="Trash"
                onClick={() => act(selected, "trash")}
              />
              <IconButton
                icon={Mail}
                label="Mark unread"
                onClick={() => act(selected, "read", { value: false })}
              />
              <IconButton
                icon={MailOpen}
                label="Mark read"
                onClick={() => act(selected, "read", { value: true })}
              />
              <div className="relative">
                <IconButton
                  icon={MoreHorizontal}
                  label="More actions"
                  onClick={() => setMenu(menu ? "" : "bulk")}
                />
                {menu === "bulk" && (
                  <div className="small-menu panel">
                    <button
                      onClick={() => {
                        act(selected, "move", { folder: "inbox" });
                        setMenu(null);
                      }}
                    >
                      Move to inbox
                    </button>
                    <button
                      onClick={() => {
                        act(selected, "move", { folder: "spam" });
                        setMenu(null);
                      }}
                    >
                      Mark spam
                    </button>
                    <button
                      onClick={() => {
                        act(selected, "restore");
                        setMenu(null);
                      }}
                    >
                      Restore / not spam
                    </button>
                    <button
                      onClick={() => {
                        act(selected, "star", { value: true });
                        setMenu(null);
                      }}
                    >
                      Star
                    </button>
                    <button
                      onClick={() => {
                        act(selected, "important", { value: true });
                        setMenu(null);
                      }}
                    >
                      Mark important
                    </button>
                    <button
                      onClick={() => {
                        act(selected, "unsnooze");
                        setMenu(null);
                      }}
                    >
                      Unsnooze
                    </button>
                    {folder === "trash" && (
                      <button
                        onClick={() => {
                          if (confirm("Delete selected messages forever?"))
                            act(selected, "delete");
                          setMenu(null);
                        }}
                      >
                        Delete forever
                      </button>
                    )}
                    {labels.map((l) => (
                      <div key={l.id} className="label-menu-line">
                        <button
                          onClick={() => {
                            act(selected, "label", { label_id: l.id });
                            setMenu(null);
                          }}
                        >
                          Add {l.name}
                        </button>
                        <button
                          onClick={() => {
                            act(selected, "unlabel", { label_id: l.id });
                            setMenu(null);
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <IconButton
                icon={RefreshCw}
                label="Refresh mail"
                onClick={refreshMail}
              />
              <span className="list-toolbar-label">All messages</span>
            </>
          )}
          <div className="pagination">
            <span>
              {result.total
                ? (page - 1) * limit +
                  1 +
                  "–" +
                  Math.min(page * limit, result.total) +
                  " of " +
                  result.total
                : "0 messages"}
            </span>
            <IconButton
              icon={ChevronLeft}
              label="Previous page"
              disabled={page <= 1}
              onClick={() => changePage(page - 1)}
            />
            <IconButton
              icon={ChevronRight}
              label="Next page"
              disabled={page * limit >= result.total}
              onClick={() => changePage(page + 1)}
            />
          </div>
        </div>
        <div className="mail-list" ref={listRef}>
          {waiting ? (
            loading ? (
              <Loading />
            ) : null
          ) : !loadedResult && error ? (
            <Empty title="Could not load mail" text={error} />
          ) : !items.length ? (
            <Empty
              title={
                folder === "inbox" ? "You’re all caught up" : "No messages here"
              }
              text={
                folder === "inbox"
                  ? "New conversations will appear in your inbox."
                  : "Messages in this view will appear here."
              }
            />
          ) : (
            items.map((mail) => (
              <div
                className={
                  "mail-row " +
                  (!mail.is_read ? "unread " : "") +
                  (active === mail.id ? "current " : "") +
                  (selected.includes(mail.id) ? "checked" : "")
                }
                key={mail.id}
                onClick={() => open(mail)}
                role="row"
              >
                <input
                  type="checkbox"
                  aria-label={"Select " + mail.subject}
                  checked={selected.includes(mail.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggle(mail.id)}
                />
                <IconButton
                  icon={Star}
                  label={mail.is_starred ? "Unstar" : "Star"}
                  active={mail.is_starred}
                  onClick={(e) => {
                    e.stopPropagation();
                    act([mail.id], "star", { value: !mail.is_starred });
                  }}
                />
                <span
                  className={
                    "avatar row-avatar " + avatarTone(mail.sender_address)
                  }
                >
                  {initials(mail.sender_name)}
                </span>
                <div className="row-content">
                  <div className="row-sender">
                    {!mail.is_read && <span className="unread-dot" />}
                    <span>
                      {mail.sender_id === user.id
                        ? mail.recipients.map((r) => r.address).join(", ") ||
                          "Draft"
                        : mail.sender_name}
                    </span>
                  </div>
                  <div className="row-message">
                    <div className="row-subject">
                      {mail.status === "failed" && (
                        <span className="failed-tag">Failed</span>
                      )}
                      {mail.subject || "(No subject)"}
                      {mail.labels.map((l) => (
                        <span
                          key={l.id}
                          className="label-pill"
                          style={{
                            background: l.color + "30",
                            color: "var(--text)",
                          }}
                        >
                          {l.name}
                        </span>
                      ))}
                    </div>
                    <span className="row-snippet">
                      {mail.send_error || mail.body_text}
                    </span>
                  </div>
                  <div className="row-meta">
                    {mail.is_important && (
                      <Flag size={13} color="var(--accent)" />
                    )}
                    {mail.attachments.length > 0 && (
                      <Paperclip size={13} className="row-paperclip" />
                    )}
                    <span className="row-time">
                      {timeLabel(
                        mail.scheduled_at && mail.status === "queued"
                          ? mail.scheduled_at
                          : mail.sent_at || mail.created_at,
                      )}
                    </span>
                  </div>
                </div>
                <div className="row-hover" onClick={(e) => e.stopPropagation()}>
                  {mail.status === "queued" ? (
                    <IconButton
                      icon={RotateCcw}
                      label="Cancel scheduled send"
                      onClick={() => undo(mail)}
                    />
                  ) : (
                    <>
                      <IconButton
                        icon={Flag}
                        label="Toggle importance"
                        active={mail.is_important}
                        onClick={() =>
                          act([mail.id], "important", {
                            value: !mail.is_important,
                          })
                        }
                      />
                      <IconButton
                        icon={Archive}
                        label="Archive"
                        onClick={() =>
                          act([mail.id], "move", { folder: "archive" })
                        }
                      />
                      <IconButton
                        icon={Trash2}
                        label="Delete"
                        onClick={() => act([mail.id], "trash")}
                      />
                      <IconButton
                        icon={mail.is_read ? Mail : MailOpen}
                        label="Toggle read"
                        onClick={() =>
                          act([mail.id], "read", { value: !mail.is_read })
                        }
                      />
                      <IconButton
                        icon={Clock}
                        label="Snooze"
                        onClick={() => {
                          setMenu(mail.id);
                          setSnooze("");
                        }}
                      />
                    </>
                  )}
                </div>
                {menu === mail.id && (
                  <div
                    className="snooze-pop panel"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="field">
                      Snooze until
                      <input
                        type="datetime-local"
                        value={snooze}
                        onChange={(e) => setSnooze(e.target.value)}
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={!snooze}
                      onClick={() => {
                        act([mail.id], "snooze", {
                          until: new Date(snooze).toISOString(),
                        });
                        setMenu(null);
                      }}
                    >
                      Snooze
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setMenu(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
      {active && (
        <Thread
          id={active}
          initialMessage={
            items.find((mail) => mail.id === active) || activeMessage
          }
          onClose={closeMessage}
          onAction={act}
          revision={mailRevision}
          navigation={{
            position,
            total: Math.max(result.total, position),
            canPrevious,
            canNext,
            navigating,
            onPrevious: () => navigateMessage(-1),
            onNext: () => navigateMessage(1),
          }}
        />
      )}
    </div>
  );
}
