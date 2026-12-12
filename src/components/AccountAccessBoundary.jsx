import React, { useEffect, useReducer, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { fetchTrialMe } from "../services/api.js";
import { accountScope, canAccess, isAccountSession } from "../services/entitlements.js";
import { getTrialSession, SESSION_CHANGED, setTrialSession, applyVerifiedProfile } from "../services/trialAuthSession.js";
import { isMainAppRfpAuditor } from "../features/rfp-collaboration/rfpCollabSession.js";
import { validateTabSession } from "../services/tabSessionManager.js";

/** Revalidate on entry, focus, server denial and during long-running sessions. */
export default function AccountAccessBoundary({ children, pathname: rawPath }) {
  let pathname;
  try { pathname = decodeURIComponent(rawPath); } catch { pathname = "/invalid"; }
  const [, rerender] = useReducer(n => n + 1, 0);
  const [verifiedToken, setVerifiedToken] = useState(null);
  const [problem, setProblem] = useState("");
  const [denial, setDenial] = useState("");
  const session = getTrialSession();
  const token = session?.token;
  useEffect(() => {
    const sync = e => {
      if (e.type !== "storage" || !e.key || ["juno_trial_session", "rbac_current_user"].includes(e.key)) rerender();
    };
    window.addEventListener(SESSION_CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SESSION_CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!token) return;
    let active = true;
    let busy = false;
    const refresh = async () => {
      if (!active || busy || getTrialSession()?.token !== token) return;
      busy = true;
      try {
        const data = await fetchTrialMe();
        if (!active) return;
        const next = applyVerifiedProfile(token, data);
        if (!next) return;
        setProblem(next.entitlements ? "" : "Account permissions are unavailable.");
        setVerifiedToken(token);
      } catch {
        if (!active || getTrialSession()?.token !== token) return;
        setTrialSession({ ...getTrialSession(), entitlements: null });
        setVerifiedToken(null);
        setProblem("Could not verify account permissions. Check your connection and retry.");
      } finally { busy = false; }
    };
    const onDenied = e => { setDenial(e.detail || "Your plan or role does not allow this action."); void refresh(); };
    const onVisible = () => { if (!document.hidden) void refresh(); };
    void refresh();
    const timer = window.setInterval(onVisible, 60_000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("juno:access-denied", onDenied);
    window.addEventListener("juno:refresh-access", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("juno:access-denied", onDenied);
      window.removeEventListener("juno:refresh-access", refresh);
    };
  }, [token]);
  if (!isAccountSession(session)) {
    if (verifiedToken || (!/^\/collaboration(?:\/|$)/i.test(pathname) && !validateTabSession().valid))
      return <Navigate to="/login?reason=no_session" replace />;
    return children;
  }
  if (!validateTabSession().valid) return <Navigate to="/login?reason=no_session" replace />;
  if (!token) return <Navigate to="/login?reason=session_expired" replace />;
  if (problem || verifiedToken !== token || !session.entitlements) {
    return <main className="p-6" role="status">{problem || "Verifying account permissions…"} {problem && <>
      <button onClick={() => window.dispatchEvent(new Event("juno:refresh-access"))}>Retry</button> · <Link to="/login">Sign in again</Link>
    </>}</main>;
  }
  if (/^\/(?:rbac|test-)/i.test(pathname) && !/^\/rbac\/(?:proposal-manager|rfp-auditor)(?:\/|$)/i.test(pathname)) {
    return <Navigate to="/app/home" replace />;
  }
  if (/^\/(?:collaboration|rbac\/rfp-auditor)(?:\/|$)/i.test(pathname) && !canAccess("collaboration")) {
    return <Navigate to="/app/home" replace />;
  }
  if (/^\/app\/rfp-collaboration(?:\/|$)/i.test(pathname) && isMainAppRfpAuditor()) {
    return <Navigate to="/rbac/rfp-auditor" replace />;
  }
  if (/^\/collaboration(?:\/|$)/i.test(pathname)) {
    return <Navigate to={isMainAppRfpAuditor() ? pathname.replace(/^\/collaboration/i, "/rbac/rfp-auditor") : "/app/rfp-collaboration"} replace />;
  }
  return <React.Fragment key={accountScope(session)}>
    {denial && <aside className="p-3 bg-amber-100 text-slate-900 text-center" role="alert">{denial} <button onClick={() => setDenial("")}>Dismiss</button></aside>}
    {children}
  </React.Fragment>;
}
