import React, { useEffect, useRef, useState } from "react";
import API from "../../services/api.js";
import { getTrialSession } from "../../services/trialAuthSession.js";
import { canManageBilling } from "../../../juno-backend/planPolicy.js";

const support = <a href="mailto:contact@marlncorp.com?subject=JUNO%20organization%20billing">contact@marlncorp.com</a>;
const messages = {
  billing_not_configured: "Online checkout is not configured. Contact MARLN for billing assistance.",
  billing_manager_required: "Only an organization manager can start checkout.",
  existing_subscription_contact_support: "This organization already has a subscription record. Contact MARLN to manage it.",
  payment_pending_activation: "Payment has already completed. Refresh permissions after it is processed; do not pay again.",
  checkout_requires_support: "The previous checkout could not be verified. Contact MARLN before paying.",
  checkout_state_changed: "The previous checkout changed. Retry to check its status.",
  workspace_auth_required: "Your session has expired. Sign in again to continue.",
};
export default function OrganizationCheckout({ session }) {
  const [plan, setPlan] = useState("team");
  const [period, setPeriod] = useState("monthly");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false), mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = session?.entitlements?.plan;
  if (!current) return null;
  if (current === "walkthrough") return <p>Purchases are disabled in this walkthrough.</p>;
  if (current !== "trial") return <p>To change or cancel your existing subscription, contact MARLN at {support}. Your operator will update the existing agreement.</p>;
  if (!canManageBilling(session.user?.role)) return <p>Ask your organization manager to start checkout.</p>;
  async function submit(event) {
    event.preventDefault();
    if (lock.current || getTrialSession()?.token !== session.token) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      const { data } = await API.post("/billing/checkout", { plan, period, paymentMethod: "stripe" }, { timeout: 35000 });
      if (!mounted.current || getTrialSession()?.token !== session.token) return;
      const dest = new URL(data.url);
      if (dest.origin !== "https://checkout.stripe.com" || dest.username || dest.password) throw Error("Unexpected payment destination");
      window.location.assign(dest.href);
    } catch (error) {
      if (!mounted.current) return;
      setMessage(messages[error.response?.data?.error] || "Could not open Stripe Checkout. Retry or contact MARLN for assistance.");
      lock.current = false; setBusy(false);
    }
  }
  return <form onSubmit={submit} className="my-4 space-y-3">
    <h3>Start a paid subscription</h3>
    <p>Purchasing for <strong>{session.tenantName}</strong>. Review the price and payment details on Stripe before paying.</p>
    <fieldset disabled={busy} className="flex flex-wrap gap-3">
      <label>Subscription plan <select value={plan} onChange={e => setPlan(e.target.value)}>
        <option value="team">Team</option><option value="professional">Professional</option><option value="enterprise_pro">Enterprise Pro</option>
      </select></label>
      <label>Billing period <select value={period} onChange={e => setPeriod(e.target.value)}>
        <option value="monthly">Monthly</option><option value="annual">Annual</option>
      </select></label>
      <button type="submit" className="btn">{busy ? "Opening checkout…" : "Continue to Stripe Checkout"}</button>
    </fieldset>
    {message && <p role="alert">{message} {support}</p>}
  </form>;
}
