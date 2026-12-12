import API from "../../services/api.js";
import { getTrialSession } from "../../services/trialAuthSession.js";
import { canAccess } from "../../services/entitlements.js";
import { getGrantPipelineData } from "../proposal-manager/services/grantPipelineStore.js";
import { getProjectWorkspaceData } from "../proposal-manager/services/projectWorkspaceStore.js";
import { getColorReviewsData, listPursuits } from "../proposal-manager/services/colorReviewsStore.js";

const GENERIC = /^(proposal manager|super admin)$/i;

export function spokenNameFromSession() {
  const session = getTrialSession();
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem("rbac_current_user") || "null");
  } catch {
    user = null;
  }
  const raw = String(session?.user?.name || user?.name || user?.displayName || "").trim();
  if (raw && !GENERIC.test(raw)) return raw.split(/\s+/)[0];
  if (!session?.token && user?.role === "Proposal Manager") return "Jordan";
  const email = String(session?.user?.email || user?.collabEmail || user?.email || "");
  const local = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  if (local) {
    const bit = local.split(/\s+/)[0];
    return bit.charAt(0).toUpperCase() + bit.slice(1);
  }
  return raw.split(/\s+/)[0] || "there";
}

function demoWorkspace() {
  if (getTrialSession()?.token) return undefined;
  const pipeline = getGrantPipelineData()?.items || [];
  const project = getProjectWorkspaceData() || {};
  const reviews = listPursuits({ demo: true });
  const color = getColorReviewsData();
  return {
    grantPipeline: { items: pipeline },
    projectWorkspace: { projects: project.projects || [], tasks: project.tasks || [] },
    colorReviews: { pursuits: reviews.length ? reviews : color?.pursuits || [] },
  };
}

export async function askSageAssistant({ question, route, history }) {
  if (!canAccess("sageAi")) {
    throw Object.assign(new Error("Sage Assistant is not included in this plan."), { code: "feature_forbidden" });
  }
  const res = await API.post(
    "/sage/assist",
    { question, route, history, workspace: demoWorkspace() },
    { timeout: 60_000 },
  );
  return res.data;
}
