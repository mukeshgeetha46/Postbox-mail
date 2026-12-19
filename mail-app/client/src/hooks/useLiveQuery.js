import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";

// Keep the last successful result visible while a socket event triggers a refresh.
export function useLiveQuery(url, revision = 0, initialData) {
  const userId = useAuth((state) => state.user?.id);
  const key = userId + ":" + url;
  const cache = useRef(new Map());
  const [state, setState] = useState({
    key: null,
    loading: false,
    error: null,
  });
  const cached = cache.current.get(key);
  const data = cached ?? initialData;
  const current = state.key === key ? state : {};

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    const timer = setTimeout(() => {
      if (live && !cache.current.has(key) && initialData === undefined) {
        setState({ key, loading: true, error: null });
      }
    }, 180);
    api
      .get(url, { signal: controller.signal })
      .then(({ data: response }) => {
        if (!live) return;
        primeData(url, response);
        setState({ key, loading: false, error: null });
      })
      .catch((error) => {
        if (live && !controller.signal.aborted) {
          setState({
            key,
            loading: false,
            error: errorMessage(error),
            errorStatus: error.response?.status,
          });
        }
      })
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, revision]);

  function updateData(update) {
    const previous = cache.current.get(key) ?? initialData;
    if (previous === undefined) return;
    cache.current.set(key, update(previous));
    setState({ key, loading: false, error: null });
  }
  function primeData(nextUrl, response) {
    const nextKey = userId + ":" + nextUrl;
    cache.current.delete(nextKey);
    cache.current.set(nextKey, response);
    if (cache.current.size > 24)
      cache.current.delete(cache.current.keys().next().value);
  }

  return {
    data,
    loading: data === undefined && Boolean(current.loading),
    waiting: data === undefined && !current.error,
    error: current.error,
    errorStatus: current.errorStatus,
    updateData,
    primeData,
  };
}
