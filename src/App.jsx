// Trigger redeploy: trivial comment added
import React from "react";
import LandingPage from "./components/LandingPage";
import CookiePolicy from "./components/CookiePolicy";
import PrivacyPolicy from "./components/PrivacyPolicy";
import PrivacyConsentBanner from "./components/PrivacyConsentBanner";
import SubprocessorsPage from "./components/SubprocessorsPage";
import TermsOfService from "./components/TermsOfService";
import LoginPage from "./components/LoginPage";
import CorporateInfo from "./components/CorporateInfo";
import SuperAdminDashboard from "./components/SuperAdminDashboard";
import RBACUsers from "./components/RBACUsers";
import RBACTeams from "./components/RBACTeams";
import RBACTemplates from "./components/RBACTemplates";
import RBACLogs from "./components/RBACLogs";
import SystemHealthDashboard from "./components/SystemHealthDashboard";
import MarketingHeadLayout from "./features/marketing-head/pages/MarketingHeadLayout";
import MarketingHeadDashboard from "./features/marketing-head/pages/MarketingHeadDashboard";
import MarketingHeadTeamManagement from './features/marketing-head/components/MarketingHeadTeamManagement';
import MarketingHeadCampaignManagement from './features/marketing-head/components/MarketingHeadCampaignManagement';
import MarketingManagerDashboard from "./components/MarketingManagerDashboard";
import AdmissionSpocDashboard from "./features/admission-head/pages/AdmissionSpocDashboard";
import HRHeadLayout from "./features/hr-head/pages/HRHeadLayout";
import HRHeadDashboard from "./features/hr-head/pages/Dashboard";
import HRManagerDashboard from "./components/HRManagerDashboard";
import DirectorDashboard from "./components/DirectorDashboard";
import DirectorAnalyticsReports from './features/director/components/DirectorAnalyticsReports';
import DirectorDepartments from './features/director/components/DirectorDepartments';
import DirectorApprovalCenter from './features/director/components/DirectorApprovalCenter';
import DirectorStrategicPlanning from './features/director/components/DirectorStrategicPlanning';
import DirectorAuditCompliance from './features/director/components/DirectorAuditCompliance';
import DirectorMeetingsCalendar from './features/director/components/DirectorMeetingsCalendar';
import DirectorUserManagement from './features/director/components/DirectorUserManagement';
import DirectorCommunicationHub from './features/director/components/DirectorCommunicationHub';
import Unauthorized from "./components/Unauthorized";
import MarketingHeadLeadsManagement from './features/marketing-head/components/MarketingHeadLeadsManagement';
import MarketingHeadResourceManagement from './features/marketing-head/components/MarketingHeadResourceManagement';
import MarketingHeadReportingAnalytics from './features/marketing-head/components/MarketingHeadReportingAnalytics';
import CommunicationHub from './features/hr-head/pages/CommunicationHub';
import MarketingHeadCommunicationHub from './features/marketing-head/components/MarketingHeadCommunicationHub';
import MarketingHeadTrainingDevelopment from './features/marketing-head/components/MarketingHeadTrainingDevelopment';
import MarketingHeadComplianceQuality from './features/marketing-head/components/MarketingHeadComplianceQuality';
import MarketingHeadProcurement from './features/marketing-head/components/MarketingHeadProcurement';
import AdmissionHeadAccountManagement from './features/admission-head/pages/AccountManagement';
import AdmissionHeadProcurement from './features/admission-head/components/AdmissionHeadProcurement';
import DirectorProcurement from './features/director/components/DirectorProcurement';
import MarketingHeadTickets from "./features/marketing-head/components/MarketingHeadTickets";
import AdmissionHeadLayout from "./features/admission-head/pages/AdmissionHeadLayout";
import TeamManagement from "./components/TeamManagement";
import AdminHeadLayout from "./features/admin-head/pages/AdminHeadLayout";
import AdminHeadDashboard from "./features/admin-head/pages/AdminHeadDashboard";
import ITHeadDashboard from "./components/ITHeadDashboard";
import HoDDashboard from "./components/HoDDashboard";
// University-specific roles removed for corporate ERP:
// SeniorProfessorDashboard, StudentDashboard, ParentDashboard, 
// ExamHeadDashboard, LibraryHeadDashboard, TransportHeadDashboard
import DirectorRiskManagement from './features/director/components/DirectorRiskManagement';

import JunoWorkspaceSettings from './features/settings/JunoWorkspaceSettings';
import Workspace from './features/hr-head/pages/Workspace';
import MarketingHeadWorkspace from './features/marketing-head/components/MarketingHeadWorkspace';
import RFPPage from './features/marketing-head/components/RFPPage';
import AdmissionHeadSupport from './features/admission-head/components/AdmissionHeadSupport';
import MarketingHeadSupport from './features/marketing-head/components/MarketingHeadSupport';
import AdmissionHeadDashboardComponent from "./features/admission-head/components/AdmissionHeadDashboard";
import AdmissionHeadLeadsApplicants from "./features/admission-head/components/AdmissionHeadLeadsApplicants";
import LeadsManagement from "./features/admission-head/pages/LeadsManagement";
import AdmissionHeadWorkspace from "./features/admission-head/components/AdmissionHeadWorkspace";
import Applications from './features/admission-head/pages/Applications';
import Schedule from './features/admission-head/pages/Schedule';
import Communication from './features/admission-head/pages/Communication';
import Payments from './features/admission-head/pages/Payments';
import Documents from './features/admission-head/pages/Documents';
import SearchFilters from './features/admission-head/pages/SearchFilters';
import ToolsUtilities from './features/admission-head/pages/ToolsUtilities';
import TrainingDevelopmentPage from './features/admission-head/pages/TrainingDevelopment';
import ComplianceQualityPage from './features/admission-head/pages/ComplianceQuality';
import PayrollOverview from "./features/hr-head/pages/PayrollOverview";
import BudgetManagement from "./features/hr-head/pages/BudgetManagement";
import ReportsAnalytics from "./features/hr-head/pages/ReportsAnalytics";
import AuditLogs from "./features/hr-head/pages/AuditLogs";
import SupportTickets from "./features/hr-head/pages/SupportTickets";
import AdminUserRoleManagement from "./features/admin-head/pages/AdminUserRoleManagement";
import AdminDepartmentsHierarchy from "./features/admin-head/pages/AdminDepartmentsHierarchy";
import AdminAcademicSetup from "./features/admin-head/pages/AdminAcademicSetup";
import AdminCommunication from "./features/admin-head/pages/AdminCommunication";
import AdminSettingsConfiguration from "./features/admin-head/pages/AdminSettingsConfiguration";
import AdminIntegrations from "./features/admin-head/pages/AdminIntegrations";
import AdminLogsAudit from "./features/admin-head/pages/AdminLogsAudit";
import AdminBackupSecurity from "./features/admin-head/pages/AdminBackupSecurity";
import AdminReportsAnalytics from "./features/admin-head/pages/AdminReportsAnalytics";
import AdminHelpSupport from "./features/admin-head/pages/AdminHelpSupport";
import AdminCommunicationHub from "./features/admin-head/pages/AdminCommunicationHub";
import AdminTrainingDevelopment from "./features/admin-head/pages/AdminTrainingDevelopment";
import AdminComplianceQuality from "./features/admin-head/pages/AdminComplianceQuality";
import AdminProcurement from "./features/admin-head/pages/AdminProcurement";
import AdminWorkspace from "./features/admin-head/pages/AdminWorkspace";
import AdminSupportTickets from "./features/admin-head/pages/AdminSupportTickets";
// Dean role removed - replaced with Department Head
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";
import DirectorLayout from './features/director/components/DirectorLayout';
import DirectorWorkspace from './features/director/components/DirectorWorkspace';
import DirectorSupport from './features/director/components/DirectorSupport';
import ProposalManagerLayout from './features/proposal-manager/components/ProposalManagerLayout';
import TechnicalSolutioningPage from './features/proposal-manager/components/TechnicalSolutioningPage';
import TopologyPage from './features/proposal-manager/components/TopologyPage';
import WinLossScoringPage from './features/proposal-manager/components/WinLossScoringPage';
import GoNoGoScoringPanel from './features/proposal-manager/components/GoNoGoScoringPanel';
import ColorTeamReviewsPage from './features/proposal-manager/components/ColorTeamReviewsPage';
import WinSlidePage from './features/proposal-manager/components/WinSlidePage';
import GrantsPage from './features/proposal-manager/components/GrantsPage';
import AwardManagementPage from './features/proposal-manager/components/AwardManagementPage';
import ProjectWorkspacePage from './features/proposal-manager/components/ProjectWorkspacePage';
import GrantPipelinePage from './features/proposal-manager/components/GrantPipelinePage';
import SourceDocsPage from './features/proposal-manager/components/SourceDocsPage';
import ProposalPricingPage from './features/proposal-manager/components/ProposalPricingPage';
import ProposalManagerWorkspace from './features/proposal-manager/components/ProposalManagerWorkspace';
import CompanyIntelligencePage from './features/proposal-manager/components/CompanyIntelligencePage';
import CompetitiveIntelligencePage from './features/proposal-manager/components/CompetitiveIntelligencePage';
import ProposalManagerContentHub from './features/proposal-manager/components/ProposalManagerContentHub';
import ProposalManagerCalendar from './features/proposal-manager/components/ProposalManagerCalendar';
import ProposalManagerHome from './features/proposal-manager/components/ProposalManagerHome';
import ProposalManagerHubPage from './features/proposal-manager/components/ProposalManagerHubPage';
import { proposalManagerLandingPath } from './features/proposal-manager/services/navModeStore.js';
import RfpCollaborationPmHub from "./features/rfp-collaboration/RfpCollaborationPmHub.jsx";
import RfpCollaborationPmWorkspace from "./features/rfp-collaboration/RfpCollaborationPmWorkspace.jsx";
import RfpAuditorShell from "./features/rfp-collaboration/RfpAuditorShell.jsx";
import RfpAuditorRbacLayout from "./features/rfp-collaboration/RfpAuditorRbacLayout.jsx";
import RfpAuditorHome from "./features/rfp-collaboration/RfpAuditorHome.jsx";
import RfpAuditorQuestion from "./features/rfp-collaboration/RfpAuditorQuestion.jsx";
import { LocalizationProvider } from './hooks/useLocalization.jsx';
import './utils/i18n'; // Initialize i18n
// Add this line with other imports (around line 100)
import TestAISearch from "./features/ai-enhanced/Tests/TestAISearch";
import DirectorEnhanced from './features/ai-enhanced/director/pages/DirectorEnhanced';
import AdmissionHeadEnhanced from './features/ai-enhanced/admission-head/pages/AdmissionHeadEnhanced';
// AI Chat Components
import DirectorAIChat from "./features/director/pages/DirectorAIChat";
import MarketingHeadAIChat from "./features/marketing-head/pages/MarketingHeadAIChat";
import AdmissionHeadAIChat from "./features/admission-head/pages/AdmissionHeadAIChat";
import SessionManagerGuard from "./components/SessionManagerGuard";

/** Old bookmarks: /rbac/proposal-manager/... → /app/... */
function LegacyProposalManagerRedirect() {
  const location = useLocation();
  const rest = location.pathname.replace(/^\/rbac\/proposal-manager\/?/i, "");
  const fallback = proposalManagerLandingPath().replace(/^\/app\/?/, "") || "home";
  const to = `/app/${rest || fallback}${location.search}${location.hash}`;
  return <Navigate to={to} replace />;
}

/** Brief /dashboard paths → /app/... */
function LegacyDashboardRedirect() {
  const location = useLocation();
  const rest = location.pathname.replace(/^\/dashboard\/?/i, "");
  const fallback = proposalManagerLandingPath().replace(/^\/app\/?/, "") || "home";
  const to = `/app/${rest || fallback}${location.search}${location.hash}`;
  return <Navigate to={to} replace />;
}

function AppIndexRedirect() {
  return <Navigate to={proposalManagerLandingPath().replace(/^\/app\/?/, "") || "home"} replace />;
}

export default function App() {
  return (
      // Router wraps LocalizationProvider so Arabic gating can follow /login vs /app.
      <Router basename="/">
    <LocalizationProvider>
      <SessionManagerGuard>
        <Routes>
        {/* <Route path="/" element={<LandingPage />} /> */}
        <Route path="/" element={<LoginPage />} />
        <Route path="/collaboration" element={<RfpAuditorShell />}>
          <Route index element={<RfpAuditorHome />} />
          <Route path="workspace/:workspaceId/question/:questionId" element={<RfpAuditorQuestion />} />
        </Route>
        <Route path="/rbac/rfp-auditor" element={<RfpAuditorRbacLayout />}>
          <Route index element={<RfpAuditorHome />} />
          <Route path="workspace/:workspaceId/question/:questionId" element={<RfpAuditorQuestion />} />
        </Route>
        <Route path="/cookie-policy" element={<CookiePolicy />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/subprocessors" element={<SubprocessorsPage />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/corporate-info" element={<CorporateInfo />} />
        <Route path="/rbac" element={<SuperAdminDashboard />} />
        <Route path="/rbac/users" element={<RBACUsers />} />
        <Route path="/rbac/teams" element={<RBACTeams />} />
        <Route path="/rbac/templates" element={<RBACTemplates />} />
        <Route path="/rbac/logs" element={<RBACLogs />} />
        <Route path="/rbac/system-health" element={<SystemHealthDashboard />} />
        <Route path="/rbac/settings" element={<JunoWorkspaceSettings />} />
        
        {/* Marketing Head Routes */}
        <Route path="/rbac/marketing-head" element={<MarketingHeadLayout />}>
          <Route index element={<MarketingHeadDashboard />} />
          <Route path="team" element={<MarketingHeadTeamManagement />} />
          <Route path="leads" element={<MarketingHeadLeadsManagement />} />
          <Route path="campaigns" element={<MarketingHeadCampaignManagement />} />
          <Route path="resources" element={<MarketingHeadResourceManagement />} />
          <Route path="analytics" element={<MarketingHeadReportingAnalytics />} />
          <Route path="communication" element={<MarketingHeadCommunicationHub />} />
          <Route path="training" element={<MarketingHeadTrainingDevelopment />} />
          <Route path="procurement" element={<MarketingHeadProcurement />} />
          <Route path="workspace" element={<MarketingHeadWorkspace />} />
          <Route path="support" element={<MarketingHeadSupport />} />
          <Route path="rfp" element={<RFPPage />} />
          <Route path="ai-chat" element={<MarketingHeadAIChat />} />
        </Route>
{/* ADD THE TEST ROUTE HERE */}
<Route path="/test-ai-search" element={<TestAISearch />} />
<Route path="/test-director-ai" element={<DirectorEnhanced />} />
<Route path="/test-admission-head-ai" element={<AdmissionHeadEnhanced />} />
{/* <Route path="/test-marketing-behavior" element={<MarketingHeadEnhanced />} /> */}

        <Route path="/rbac/marketing-manager" element={<MarketingManagerDashboard />} />
        <Route path="/rbac/admission-head" element={<AdmissionHeadLayout />}>
          <Route index element={<AdmissionHeadDashboardComponent />} />
          <Route path="leads" element={<AdmissionHeadLeadsApplicants />} />
          <Route path="team" element={<TeamManagement />} />
          <Route path="applications" element={<Applications />} />
          <Route path="schedule" element={<Schedule />} />
          <Route path="communication" element={<Communication />} />
          <Route path="payments" element={<Payments />} />
          <Route path="documents" element={<Documents />} />
          <Route path="search" element={<SearchFilters />} />
          <Route path="tools" element={<ToolsUtilities />} />
          <Route path="training" element={<TrainingDevelopmentPage />} />
          <Route path="compliance" element={<ComplianceQualityPage />} />
          <Route path="procurement" element={<AdmissionHeadProcurement />} />
          <Route path="workspace" element={<AdmissionHeadWorkspace />} />
          <Route path="tickets" element={<PlaceholderPage title='Tickets' />} />
          <Route path="account" element={<AdmissionHeadAccountManagement />} />
          <Route path="help" element={<AdmissionHeadSupport />} />
          <Route path="ai-chat" element={<AdmissionHeadAIChat />} />
        </Route>
        <Route path="/rbac/admission-spoc" element={<AdmissionSpocDashboard />} />
        <Route path="/rbac/hr-head" element={<HRHeadLayout />}>
          <Route index element={<HRHeadDashboard />} />
          <Route path="payroll" element={<PayrollOverview />} />
          <Route path="budget" element={<BudgetManagement />} />
          <Route path="reports" element={<ReportsAnalytics />} />
          <Route path="approvals" element={<DirectorApprovalCenter />} />
          <Route path="audit" element={<AuditLogs />} />
          <Route path="settings" element={<JunoWorkspaceSettings />} />
          <Route path="communication" element={<CommunicationHub />} />
          <Route path="training" element={<TrainingDevelopmentPage />} />
          <Route path="compliance" element={<MarketingHeadComplianceQuality />} />
          <Route path="workspace" element={<Workspace />} />
          <Route path="support" element={<SupportTickets />} />
        </Route>
        <Route path="/rbac/hr-manager" element={<HRManagerDashboard />} />
        <Route path="/rbac/director" element={<DirectorLayout />}>
          <Route index element={<DirectorDashboard />} />
          <Route path="analytics" element={<DirectorAnalyticsReports />} />
          <Route path="departments" element={<DirectorDepartments />} />
          <Route path="approvals" element={<DirectorApprovalCenter />} />
          <Route path="procurement" element={<DirectorProcurement />} />
          <Route path="strategic-planning" element={<DirectorStrategicPlanning />} />
          <Route path="communication" element={<DirectorCommunicationHub />} />
          <Route path="audit" element={<DirectorAuditCompliance />} />
          <Route path="calendar" element={<DirectorMeetingsCalendar />} />
          <Route path="users" element={<DirectorUserManagement />} />
          <Route path="settings" element={<JunoWorkspaceSettings />} />
          <Route path="workspace" element={<DirectorWorkspace />} />
          <Route path="support" element={<DirectorSupport />} />
          <Route path="ai-chat" element={<DirectorAIChat />} />
        </Route>
        {/* JUNO app shell — /app/dashboard, /app/source-docs, ... */}
        <Route path="/rbac/proposal-manager/*" element={<LegacyProposalManagerRedirect />} />
        <Route path="/dashboard/*" element={<LegacyDashboardRedirect />} />
        <Route path="/app" element={<ProposalManagerLayout />}>
          <Route index element={<AppIndexRedirect />} />
          <Route path="home" element={<ProposalManagerHome />} />
          <Route path="home/:hubId" element={<ProposalManagerHubPage />} />
          <Route path="dashboard" element={<DirectorDashboard basePath="/app" dashboardTitle="JUNO RFP Dashboard" welcomeMessage="Welcome to JUNO RFP - Audit-Ready. Submission-Ready. Win-Ready." />} />
          <Route path="source-docs" element={<SourceDocsPage />} />
          <Route path="company-intelligence" element={<CompanyIntelligencePage />} />
          <Route path="competitive-intelligence" element={<CompetitiveIntelligencePage />} />
          <Route path="team" element={<MarketingHeadTeamManagement />} />
          <Route path="bid-vault" element={<DirectorAnalyticsReports />} />
          <Route path="scoring" element={<WinLossScoringPage />} />
          <Route path="go-no-go" element={<GoNoGoScoringPanel />} />
          <Route path="color-reviews" element={<ColorTeamReviewsPage />} />
          <Route path="win-slide" element={<WinSlidePage />} />
          <Route path="grants" element={<GrantsPage />} />
          <Route path="award-management" element={<AwardManagementPage />} />
          <Route path="project-workspace" element={<ProjectWorkspacePage />} />
          <Route path="grant-pipeline" element={<GrantPipelinePage />} />
          <Route path="capture-strategy" element={<DirectorStrategicPlanning />} />
          <Route path="content-hub" element={<ProposalManagerContentHub />} />
          <Route path="pricing" element={<ProposalPricingPage />} />
          <Route path="communication" element={<MarketingHeadCommunicationHub />} />
          <Route path="compliance" element={<DirectorAuditCompliance />} />
          <Route path="meetings-calendar" element={<ProposalManagerCalendar />} />
          <Route path="user-management" element={<DirectorUserManagement />} />
          <Route path="rfp-collaboration" element={<RfpCollaborationPmHub />} />
          <Route path="rfp-collaboration/w/:workspaceId" element={<RfpCollaborationPmWorkspace />} />
          <Route path="technical-solutioning" element={<TechnicalSolutioningPage />} />
          <Route path="topology" element={<TopologyPage />} />
          <Route path="workspace" element={<ProposalManagerWorkspace />} />
          <Route path="help-support" element={<DirectorSupport />} />
          <Route path="settings" element={<JunoWorkspaceSettings />} />
          <Route path="ai-chat" element={<DirectorAIChat />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
        <Route path="/rbac/marketing-head/support" element={<MarketingHeadSupport />} />
        {/* Dean role removed - use Department Head instead */}
        <Route path="/rbac/admin-head" element={<AdminHeadLayout />}>
          <Route index element={<AdminHeadDashboard />} />
          <Route path="user-role-management" element={<AdminUserRoleManagement />} />
          <Route path="departments-hierarchy" element={<AdminDepartmentsHierarchy />} />
          <Route path="academic-setup" element={<AdminAcademicSetup />} />
          <Route path="communication" element={<AdminCommunication />} />
          <Route path="settings-configuration" element={<AdminSettingsConfiguration />} />
          <Route path="integrations" element={<AdminIntegrations />} />
          <Route path="logs-audit" element={<AdminLogsAudit />} />
          <Route path="backup-security" element={<AdminBackupSecurity />} />
          <Route path="reports-analytics" element={<AdminReportsAnalytics />} />
          <Route path="settings" element={<JunoWorkspaceSettings />} />
          <Route path="help-support" element={<AdminHelpSupport />} />
          <Route path="communication-hub" element={<AdminCommunicationHub />} />
          <Route path="training-development" element={<AdminTrainingDevelopment />} />
          <Route path="compliance-quality" element={<AdminComplianceQuality />} />
          <Route path="procurement" element={<AdminProcurement />} />
          <Route path="workspace" element={<AdminWorkspace />} />
          <Route path="support-tickets" element={<AdminSupportTickets />} />
        </Route>
        <Route path="/rbac/it-head" element={<ITHeadDashboard />} />
        <Route path="/rbac/hod" element={<HoDDashboard />} />
        {/* University-specific routes removed for corporate ERP */}
        <Route path="/unauthorized" element={<Unauthorized />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </SessionManagerGuard>
      <PrivacyConsentBanner />
    </LocalizationProvider>
      </Router>
  );
}

function PlaceholderPage({ title }) {
  return (
    <div className="flex flex-col items-center justify-center h-full min-h-[60vh] text-center">
      <h1 className="text-3xl font-bold mb-4">{title}</h1>
      <p className="text-lg text-gray-500 dark:text-gray-400">Content coming soon!</p>
    </div>
  );
}