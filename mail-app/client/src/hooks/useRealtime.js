import { useEffect } from "react";
import { io } from "socket.io-client";
import { useAuth } from "../store/auth";
import { useUI } from "../store/ui";
export function useRealtime() {
  const token = useAuth((state) => state.accessToken);
  const userId = useAuth((state) => state.user?.id);
  useEffect(() => {
    if (!token) return;
    const socket = io(
      import.meta.env.VITE_SOCKET_URL || "http://localhost:4000",
      { auth: { token } },
    );
    const refresh = () => useUI.getState().refreshMail();
    socket.on("new_mail", () => {
      refresh();
      useUI.getState().toast("New mail received");
      if (
        useAuth.getState().user?.settings?.notifications &&
        "Notification" in window &&
        Notification.permission === "granted"
      )
        new Notification("Postbox", { body: "You have a new message." });
    });
    ["mail_updated", "mail_read"].forEach((event) => socket.on(event, refresh));
    socket.on("unread_count_update", (counts) =>
      useUI.getState().setUnreadCounts(counts, userId),
    );
    socket.on("connect", () => {
      useUI.getState().setConnected(true);
      refresh();
    });
    socket.on("disconnect", () => useUI.getState().setConnected(false));
    socket.on("mailbox_suspended", () => {
      if (useAuth.getState().user?.id === userId) useAuth.getState().clear();
    });
    return () => {
      socket.disconnect();
      useUI.getState().setConnected(false);
    };
  }, [token, userId]);
}
