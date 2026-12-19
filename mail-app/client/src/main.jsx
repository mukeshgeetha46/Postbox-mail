import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, Link } from "react-router-dom";
import { useAuth } from "./store/auth";
import Auth from "./pages/Auth";
import Layout from "./components/Layout";
import Mailbox from "./pages/Mailbox";
import Organize from "./pages/Organize";
import Settings from "./pages/Settings";
import Admin, { AdminCompany } from "./pages/Admin";
import MessageWindow from "./pages/MessageWindow";
import { api } from "./api/http";
import { Empty } from "./components/Common";
import "./styles.css";
function App() {
  const user = useAuth((s) => s.user);
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    api
      .get("/auth/me")
      .then(({ data }) => {
        if (useAuth.getState().user?.id === userId)
          useAuth.getState().updateUser(data);
      })
      .catch(() => {});
  }, [user?.id]);
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={user ? <Navigate to="/mail/inbox" /> : <Auth mode="login" />}
        />
        <Route
          path="/register"
          element={
            <Navigate
              to={user?.role === "admin" ? "/admin" : "/login"}
              replace
            />
          }
        />
        <Route path="/forgot-password" element={<Auth mode="forgot" />} />
        <Route path="/reset-password" element={<Auth mode="reset" />} />
        <Route
          path="/message/:id"
          element={
            user ? (
              <MessageWindow key={user.id} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          element={
            user ? <Layout key={user.id} /> : <Navigate to="/login" replace />
          }
        >
          <Route index element={<Navigate to="/mail/inbox" replace />} />
          <Route path="/mail/:folder" element={<Mailbox />} />
          <Route path="/contacts" element={<Organize kind="contacts" />} />
          <Route path="/labels" element={<Organize kind="labels" />} />
          <Route path="/settings" element={<Settings />} />
          <Route
            path="/admin"
            element={
              user?.role === "admin" ? (
                <Admin />
              ) : (
                <Navigate to="/mail/inbox" replace />
              )
            }
          />
          <Route
            path="/admin/companies/:id"
            element={
              user?.role === "admin" ? (
                <AdminCompany />
              ) : (
                <Navigate to="/mail/inbox" replace />
              )
            }
          />
        </Route>
        <Route
          path="*"
          element={
            <div className="not-found">
              <Empty
                title="Page not found"
                text="This page is no longer available."
              />
              <Link className="primary" to="/">
                Back to Postbox
              </Link>
            </div>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
createRoot(document.getElementById("root")).render(<App />);
