import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { api } from "../api/http";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
import { useLiveQuery } from "../hooks/useLiveQuery";
import { useRealtime } from "../hooks/useRealtime";
import { Empty, Loading, Logo, Toasts } from "../components/Common";
import MessageDocument from "../components/MessageDocument";

export default function MessageWindow() {
  const { id } = useParams();
  const theme = useAuth((state) => state.user?.settings?.theme || "system");
  const revision = useUI((state) => state.mailRevision);
  const toast = useUI((state) => state.toast);
  const {
    data: messages,
    loading,
    error,
  } = useLiveQuery("/mail/" + encodeURIComponent(id) + "/thread", revision);
  const readIds = useRef(new Set());
  useRealtime();
  useEffect(() => {
    const title = document.title;
    return () => {
      document.title = title;
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && media.matches),
      );
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    if (!messages?.length) return;
    const current =
      messages.find((message) => message.id === id) || messages.at(-1);
    document.title = (current.subject || "(No subject)") + " · Postbox";
    const unread = messages.filter(
      (message) =>
        !message.is_read &&
        !message.is_draft &&
        !readIds.current.has(message.id),
    );
    if (!unread.length) return;
    const ids = unread.map((message) => message.id);
    ids.forEach((messageId) => readIds.current.add(messageId));
    api
      .post("/mail/actions/bulk", { ids, action: "read", value: true })
      .catch(() =>
        ids.forEach((messageId) => readIds.current.delete(messageId)),
      );
  }, [messages, id]);

  return (
    <main className="message-window">
      <header className="message-window-toolbar">
        <Link to="/mail/inbox" aria-label="Open Postbox inbox">
          <Logo />
        </Link>
        <button
          className="secondary message-window-print"
          disabled={!messages?.length}
          onClick={async () => {
            await Promise.allSettled(
              [
                ...document.querySelectorAll(".message-document .mail-banner"),
              ].map((image) => image.decode()),
            );
            window.print();
          }}
        >
          <Printer size={17} /> Print
        </button>
      </header>
      {messages?.length ? (
        <MessageDocument
          messages={messages}
          messageId={id}
          downloads
          onError={toast}
        />
      ) : error ? (
        <Empty title="Could not open message" text={error} />
      ) : loading ? (
        <Loading />
      ) : null}
      <Toasts />
    </main>
  );
}
