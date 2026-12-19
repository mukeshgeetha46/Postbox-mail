import { create } from "zustand";
export const useUI = create((set) => {
  let mailRefreshTimer;
  function refreshMail() {
    if (mailRefreshTimer) return;
    mailRefreshTimer = setTimeout(() => {
      mailRefreshTimer = undefined;
      set((state) => ({ mailRevision: state.mailRevision + 1 }));
    }, 40);
  }
  return {
    revision: 0,
    mailRevision: 0,
    draftRevision: 0,
    unreadCounts: {},
    unreadCountsUserId: null,
    connected: false,
    setConnected: (connected) => set({ connected }),
    setUnreadCounts: (unreadCounts, unreadCountsUserId) =>
      set({ unreadCounts, unreadCountsUserId }),
    refreshMail,
    refreshDrafts: () =>
      set((state) => ({ draftRevision: state.draftRevision + 1 })),
    compose: null,
    toasts: [],
    activeThread: null,
    setActiveThread: (activeThread) => set({ activeThread }),
    refresh: () => {
      set((state) => ({ revision: state.revision + 1 }));
      refreshMail();
    },
    openCompose: (compose) => set({ compose: compose || {} }),
    closeCompose: () => set({ compose: null }),
    toast: (message, action) => {
      const id = crypto.randomUUID();
      set((state) => ({ toasts: [...state.toasts, { id, message, action }] }));
      setTimeout(
        () =>
          set((state) => ({
            toasts: state.toasts.filter((item) => item.id !== id),
          })),
        action ? 10000 : 4500,
      );
    },
    dismiss: (id) =>
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  };
});
