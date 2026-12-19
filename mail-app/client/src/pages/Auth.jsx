import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Mail, ShieldCheck } from "lucide-react";
import { api, errorMessage } from "../api/http";
import { useAuth } from "../store/auth";
import { Logo, Spinner } from "../components/Common";
const copy = {
  login: [
    "Welcome back",
    "Sign in to keep your conversations moving.",
    "Sign in",
  ],
  forgot: [
    "Reset your password",
    "Enter your email to receive a password reset link.",
    "Send reset link",
  ],
  reset: [
    "Set a new password",
    "Choose a new password for your mailbox.",
    "Update password",
  ],
};
export default function Auth({ mode }) {
  const [values, setValues] = useState({ email: "", password: "" });
  const [config, setConfig] = useState({ mailMode: "internal", passwordResetByEmail: false });
  useEffect(() => {
    api.get("/config").then(({ data }) => setConfig(data)).catch(() => {});
  }, []);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [params] = useSearchParams(),
    navigate = useNavigate(),
    setSession = useAuth((s) => s.setSession);
  const [heading, description, button] = copy[mode];
  const field = (name, label, type = "text") => (
    <label className="field">
      {label}
      <input
        type={type}
        value={values[name]}
        onChange={(e) => setValues({ ...values, [name]: e.target.value })}
        required
        minLength={name === "password" && mode !== "login" ? 8 : undefined}
        placeholder={
          name === "email"
            ? "yourname@mk.com"
            : "Your password"
        }
        autoComplete={
          name === "password"
            ? mode === "login"
              ? "current-password"
              : "new-password"
            : name
        }
      />
    </label>
  );
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const endpoints = {
        login: "login",
        forgot: "forgot-password",
        reset: "reset-password",
      };
      const body =
        mode === "reset"
          ? { token: params.get("token"), password: values.password }
          : mode === "forgot"
            ? { email: values.email }
            : values;
      const { data } = await api.post("/auth/" + endpoints[mode], body);
      if (mode === "login") {
        setSession(data);
        navigate("/mail/inbox");
      } else if (mode === "reset") navigate("/login");
      else setSuccess(data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <section className="auth-main">
        <Logo />
        <div className="auth-form">
          <h1>{heading}</h1>
          <p>{mode === "forgot" && !config.passwordResetByEmail
            ? "Email password recovery is unavailable for internal mailboxes. Contact the person who manages this Postbox installation."
            : description}</p>
          {(mode !== "forgot" || config.passwordResetByEmail) && <form onSubmit={submit}>
            {mode !== "reset" && field("email", "Email address", "email")}
            {mode !== "forgot" && field("password", "Password", "password")}
            {mode === "login" && (
              <Link className="forgot-link" to="/forgot-password">
                Forgot password?
              </Link>
            )}
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            {success && <div className="form-success">{success}</div>}
            <button className="primary auth-submit" disabled={busy}>
              {busy ? <Spinner /> : button}
              <ArrowRight size={18} />
            </button>
          </form>}
          <div className="auth-footer">
            {mode === "login" ? (
              <>New mailboxes are created by your administrator.</>
            ) : (
              <Link to="/login">Back to sign in</Link>
            )}
          </div>
        </div>
        <small className="auth-copyright">
          © {new Date().getFullYear()} Postbox
        </small>
      </section>
      <section className="auth-art">
        <div className="auth-art-inner">
          <div className="auth-envelope">
            <Mail size={74} strokeWidth={1.2} />
          </div>
          <div className="auth-art-card">
            <div className="avatar">J</div>
            <div>
              <strong>Jamie Chen</strong>
              <p>Let's make something great.</p>
            </div>
            <span className="unread-dot" />
          </div>
          <h2>
            A little more room
            <br />
            for what matters.
          </h2>
          <p>A thoughtful workspace for your everyday conversations.</p>
          <div className="auth-secure">
            <ShieldCheck size={17} /> Your mailbox, your space
          </div>
        </div>
      </section>
    </div>
  );
}
