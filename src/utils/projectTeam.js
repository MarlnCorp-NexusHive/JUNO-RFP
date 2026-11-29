/**
 * Team name for the Proposal Manager workspace (formerly "Proposal Team").
 * Accounts created before the rename still store the old name, so checks accept both.
 */
export const PROJECT_TEAM_NAME = "Project Team";
const LEGACY_PROJECT_TEAM_NAME = "Proposal Team";

export function isProjectTeamName(team) {
  const value = String(team || "").trim().toLowerCase();
  return value === PROJECT_TEAM_NAME.toLowerCase() || value === LEGACY_PROJECT_TEAM_NAME.toLowerCase();
}
