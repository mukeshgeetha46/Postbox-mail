import axios from "axios";
import { useAuth } from "../store/auth";
const baseURL = import.meta.env.VITE_API_URL || "http://localhost:4000/api";
export const api = axios.create({ baseURL, timeout: 30000 });
const refreshes = new Map();
api.interceptors.request.use((config) => {
  const state = useAuth.getState();
  const token = state.accessToken;
  config._postboxUserId = state.user?.id;
  config._postboxToken = token;
  if (token) config.headers.Authorization = "Bearer " + token;
  return config;
});
function renewSession(userId, failedToken) {
  if (refreshes.has(userId)) return refreshes.get(userId);
  const renew = async () => {
    const current = useAuth.getState().syncSession();
    if (current.user?.id !== userId || !current.refreshToken)
      throw new Error("Session expired");
    if (current.accessToken !== failedToken) return;
    const { data } = await axios.post(baseURL + "/auth/refresh", {
      refreshToken: current.refreshToken,
    });
    // A separate reader window may have signed out or refreshed while this was running.
    const latest = useAuth.getState().syncSession();
    if (
      latest.user?.id === userId &&
      latest.refreshToken === current.refreshToken
    )
      useAuth.getState().setSession(data);
  };
  const task = (
    navigator.locks?.request
      ? navigator.locks.request("postbox-refresh", renew)
      : renew()
  ).finally(() => refreshes.delete(userId));
  refreshes.set(userId, task);
  return task;
}
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    const publicAuth = [
      "/auth/login",
      "/auth/refresh",
      "/auth/logout",
      "/auth/forgot-password",
      "/auth/reset-password",
    ];
    if (
      error.response?.status === 401 &&
      config &&
      !config._retried &&
      config._postboxUserId &&
      !publicAuth.includes(config.url)
    ) {
      config._retried = true;
      try {
        await renewSession(config._postboxUserId, config._postboxToken);
        const current = useAuth.getState().syncSession();
        if (current.user?.id !== config._postboxUserId || !current.accessToken)
          return Promise.reject(error);
        return api(config);
      } catch (refreshError) {
        const current = useAuth.getState().syncSession();
        if (
          current.user?.id === config._postboxUserId &&
          current.accessToken !== config._postboxToken
        )
          return api(config);
        if (current.user?.id === config._postboxUserId)
          useAuth.getState().clear();
        return Promise.reject(refreshError);
      }
    }
    return Promise.reject(error);
  },
);
export const errorMessage = (error) =>
  error.response?.data?.error || error.message || "Something went wrong";
export async function download(url, filename) {
  const response = await api.get(url, { responseType: "blob" });
  const objectUrl = URL.createObjectURL(response.data);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
