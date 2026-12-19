import { create } from "zustand";
const key = "postbox-session";
const emptySession = { user: null, accessToken: null, refreshToken: null };
function read() {
  try {
    return { ...emptySession, ...JSON.parse(localStorage.getItem(key)) };
  } catch {
    return emptySession;
  }
}
export const useAuth = create((set) => ({
  ...read(),
  syncSession: () => {
    const session = read();
    set(session);
    return session;
  },
  setSession: (session) => {
    localStorage.setItem(key, JSON.stringify(session));
    set(session);
  },
  updateUser: (user) =>
    set(() => {
      const stored = read();
      if (stored.user?.id !== user.id) return stored;
      const session = { ...stored, user };
      localStorage.setItem(key, JSON.stringify(session));
      return session;
    }),
  clear: () => {
    localStorage.removeItem(key);
    set({ user: null, accessToken: null, refreshToken: null });
  },
}));

window.addEventListener("storage", (event) => {
  if (event.key === key || event.key === null) useAuth.getState().syncSession();
});
