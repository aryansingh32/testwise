import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import './index.css';
import { ApiError, getSession, onSessionChange } from './lib/api';
























const PetStudioPage = lazy(() => import('./pages/PetStudio').then(module => ({default:module.PetStudioPage})));
const AdminsPage = lazy(() => import('./pages/Admins').then((module) => ({ default: module.AdminsPage })));
const DuelsPage = lazy(() => import('./pages/Duels').then((module) => ({ default: module.DuelsPage })));
const CompeteAdminPage = lazy(() => import('./pages/CompeteAdmin').then((module) => ({ default: module.CompeteAdminPage })));
const NotificationsPage = lazy(() => import('./pages/Notifications').then((module) => ({ default: module.NotificationsPage })));
const FinancePage = lazy(() => import('./pages/Finance').then((module) => ({ default: module.FinancePage })));
const OrderDetailPage = lazy(() => import('./pages/Finance').then((module) => ({ default: module.OrderDetailPage })));
const ResultsPage = lazy(() => import('./pages/Results').then((module) => ({ default: module.ResultsPage })));
const SeriesEditorPage = lazy(() => import('./pages/Store').then((module) => ({ default: module.SeriesEditorPage })));
const StorePage = lazy(() => import('./pages/Store').then((module) => ({ default: module.StorePage })));
const SupportPage = lazy(() => import('./pages/Support').then((module) => ({ default: module.SupportPage })));
const TicketPage = lazy(() => import('./pages/Support').then((module) => ({ default: module.TicketPage })));
const TestEditorPage = lazy(() => import('./pages/TestEditor').then((module) => ({ default: module.TestEditorPage })));
const TestsPage = lazy(() => import('./pages/Tests').then((module) => ({ default: module.TestsPage })));
const AuditPage = lazy(() => import('./pages/Audit').then((module) => ({ default: module.AuditPage })));
const CmsPage = lazy(() => import('./pages/Cms').then((module) => ({ default: module.CmsPage })));
const DashboardPage = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.DashboardPage })));
const ImportPage = lazy(() => import('./pages/Import').then((module) => ({ default: module.ImportPage })));
const LoginPage = lazy(() => import('./pages/Login').then((module) => ({ default: module.LoginPage })));
const QuestionEditorPage = lazy(() => import('./pages/QuestionEditor').then((module) => ({ default: module.QuestionEditorPage })));
const QuestionQueuesPage = lazy(() => import('./pages/QuestionQueues').then((module) => ({ default: module.QuestionQueuesPage })));
const QuestionEnrichmentPage = lazy(() => import('./pages/QuestionEnrichment').then((module) => ({ default: module.QuestionEnrichmentPage })));
const QuestionAnalyticsPage = lazy(() => import('./pages/QuestionAnalytics').then((module) => ({ default: module.QuestionAnalyticsPage })));
const QuestionsPage = lazy(() => import('./pages/Questions').then((module) => ({ default: module.QuestionsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((module) => ({ default: module.SettingsPage })));
const TaxonomyPage = lazy(() => import('./pages/Taxonomy').then((module) => ({ default: module.TaxonomyPage })));
const TournamentEditorPage = lazy(() => import('./pages/TournamentEditor').then((module) => ({ default: module.TournamentEditorPage })));
const TournamentsPage = lazy(() => import('./pages/Tournaments').then((module) => ({ default: module.TournamentsPage })));
const UsersPage = lazy(() => import('./pages/Users').then((module) => ({ default: module.UsersPage })));
const ProctoringPage = lazy(() => import('./pages/Proctoring').then((module) => ({ default: module.ProctoringPage })));
const WalletPage = lazy(() => import('./pages/Wallet').then((module) => ({ default: module.WalletPage })));

// Enterprise pages
const SecurityDashboardPage = lazy(() => import('./pages/SecurityDashboard').then((module) => ({ default: module.SecurityDashboard })));
const UserIntelligencePage = lazy(() => import('./pages/UserIntelligence').then((module) => ({ default: module.UserIntelligence })));
const IncidentResponsePage = lazy(() => import('./pages/IncidentResponse').then((module) => ({ default: module.IncidentResponse })));
const ApiMonitoringPage = lazy(() => import('./pages/ApiMonitoring').then((module) => ({ default: module.ApiMonitoring })));
const BusinessIntelligencePage = lazy(() => import('./pages/BusinessIntelligence').then((module) => ({ default: module.BusinessIntelligence })));
const DataExportPage = lazy(() => import('./pages/DataExport').then((module) => ({ default: module.DataExport })));
const PaymentOperationsPage = lazy(() => import('./pages/PaymentOperations').then((module) => ({ default: module.PaymentOperations })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry only what can succeed on a retry (network, 429, 502-504). A 403/404/400 is the answer, not a glitch.
      retry: (failures, error) => failures < 2 && error instanceof ApiError && error.transient,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      gcTime: 10 * 60_000,
    },
  },
});

function AdminPageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="space-y-4 p-6">
      <div className="tw-shimmer h-7 w-56 rounded-lg" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="tw-shimmer h-24 rounded-xl" />
        <div className="tw-shimmer h-24 rounded-xl" />
        <div className="tw-shimmer h-24 rounded-xl" />
      </div>
      <div className="tw-shimmer h-64 rounded-xl" />
    </div>
  );
}

function App() {
  const [session, setSession] = useState(getSession());
  useEffect(
    () =>
      onSessionChange((s) => {
        setSession(s);
        if (!s) queryClient.clear();
      }),
    [],
  );
  if (!session) return <Suspense fallback={<div role="status" className="p-8"><div className="tw-shimmer mx-auto h-72 max-w-sm rounded-2xl" /></div>}><LoginPage /></Suspense>;
  return (
    <Suspense fallback={<AdminPageSkeleton />}>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="questions" element={<QuestionsPage />} />
        <Route path="questions/new" element={<QuestionEditorPage />} />
        <Route path="questions/import" element={<ImportPage />} />
        <Route path="questions/queues" element={<QuestionQueuesPage />} />
        <Route path="questions/enrichment" element={<QuestionEnrichmentPage />} />
        <Route path="questions/analytics" element={<QuestionAnalyticsPage />} />
        <Route path="questions/:id" element={<QuestionEditorPage />} />
        <Route path="taxonomy" element={<TaxonomyPage />} />
        <Route path="tournaments" element={<TournamentsPage />} />
        <Route path="tournaments/new" element={<TournamentEditorPage />} />
        <Route path="tournaments/:id" element={<TournamentEditorPage />} />
        <Route path="tournaments/:id/results" element={<ResultsPage />} />
        <Route path="tests" element={<TestsPage />} />
        <Route path="tests/new" element={<TestEditorPage />} />
        <Route path="tests/:id" element={<TestEditorPage />} />
        <Route path="store" element={<StorePage />} />
        <Route path="store/series/new" element={<SeriesEditorPage />} />
        <Route path="store/series/:id" element={<SeriesEditorPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="proctoring" element={<ProctoringPage />} />
        <Route path="finance/orders/:id" element={<OrderDetailPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="support/tickets/:id" element={<TicketPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="announcements" element={<NotificationsPage />} />
        <Route path="duels" element={<DuelsPage />} />
        <Route path="compete" element={<CompeteAdminPage />} />
        <Route path="cms" element={<CmsPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="pet-studio" element={<PetStudioPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="admins" element={<AdminsPage />} />
        <Route path="audit" element={<AuditPage />} />
        {/* Enterprise routes */}
        <Route path="security" element={<SecurityDashboardPage />} />
        <Route path="users/intelligence" element={<UserIntelligencePage />} />
        <Route path="monitoring" element={<ApiMonitoringPage />} />
        <Route path="business" element={<BusinessIntelligencePage />} />
        <Route path="incidents" element={<IncidentResponsePage />} />
        <Route path="runbooks" element={<IncidentResponsePage />} />
        <Route path="maintenance" element={<IncidentResponsePage />} />
        <Route path="alerts" element={<IncidentResponsePage />} />
        <Route path="exports" element={<DataExportPage />} />
        <Route path="gdpr" element={<DataExportPage />} />
        <Route path="payments" element={<PaymentOperationsPage />} />
        <Route path="login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<div role="status"><h1 className="text-xl font-bold">Page not found</h1><p className="mt-2 text-gray-600">Check the address or choose a page from the menu.</p></div>} />
      </Route>
    </Routes>
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
