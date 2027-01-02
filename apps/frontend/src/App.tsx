import { useLocale } from "./i18n/LocaleContext";
import { lazy, Suspense } from "react";
import { Button, Result, Spin } from "antd";
import { Navigate, Route, Routes } from "react-router-dom";
import "./App.css";
import "./features/resources/Seminar.css";
import { AuthProvider } from "./features/auth/AuthProvider";
import { AuthLayout, GuestOnly, RequireAuth } from "./features/auth/AuthLayout";
import { ForgotPasswordPage, ResetPasswordPage } from "./features/auth/AuthPages";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import ProfilePage from "./features/auth/ProfilePage";
import { MainLayout } from "./layouts/MainLayout/MainLayout";

const CustomerPortal = lazy(() => import("./features/portal/CustomerPortal"));
const KnowledgePage = lazy(() => import("./features/knowledge/KnowledgePage"));
const PortfolioPage = lazy(() => import("./features/portfolio/PortfolioPage"));
const ChangesPage = lazy(() => import("./features/changes/ChangesPage"));
const InventoryPage = lazy(() => import("./features/inventory/InventoryPage"));
const IncidentsPage = lazy(() => import("./features/incidents/IncidentsPage"));
const ServiceDeskPage = lazy(() => import("./features/portal/ServiceDeskPage"));
const RequestsPage = lazy(() => import("./features/requests/RequestsPage"));
const IntegrationsPage = lazy(() => import("./features/integrations/IntegrationsPage"));
const MyWorkPage = lazy(() => import("./features/personal/MyWorkPage"));
const SpaceChatPage = lazy(() => import("./features/personal/SpaceChatPage"));
const DataPage = lazy(() => import("./features/data/DataPage"));
const WorkloadPage = lazy(() => import("./features/workload/WorkloadPage"));
const AnalyticsPage = lazy(() => import("./features/analytics/AnalyticsPage"));
const AgilePlanPage = lazy(() => import("./features/agile/AgilePlanPage"));
const FieldsPage = lazy(() => import("./features/fields/FieldsPage"));
const TimelinePage = lazy(() => import("./features/timeline/TimelinePage"));
const WorkflowsPage = lazy(() => import("./features/workflows/WorkflowsPage"));
const ReportsPage = lazy(() => import("./features/reports/ReportsPage"));
const DashboardPage = lazy(() => import("./features/dashboard/DashboardPage"));
const NotificationsPage = lazy(() => import("./features/notifications/NotificationsPage"));
const TasksPage = lazy(() => import("./features/tasks/TasksPage"));
const TicketDetailPage = lazy(() => import("./features/tickets/TicketDetailPage"));
const SchedulePage = lazy(() => import("./features/schedule/SchedulePage"));

const PagesPage = lazy(() => import("./features/pages/PagesPage"));
const PageDetail = lazy(() => import("./features/pages/PageDetail"));
const RecentsPage = lazy(() => import("./features/recents/RecentsPage"));

const SpacesPage = lazy(() => import("./features/spaces/SpacesPage"));

function App() {
    const { t: tr } = useLocale();
    return (
        <AuthProvider>
            <Routes>
                <Route element={<GuestOnly />}>
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/register" element={<RegisterPage />} />
                </Route>
                <Route element={<AuthLayout />}>
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />
                </Route>
                <Route element={<RequireAuth />}>
                    <Route
                        path="/portal"
                        element={
                            <Suspense fallback={<Spin />}>
                                <CustomerPortal />
                            </Suspense>
                        }
                    />
                    <Route element={<MainLayout />}>
                        <Route
                            path="/knowledge"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <KnowledgePage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/portfolio"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <PortfolioPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/changes"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <ChangesPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/inventory"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <InventoryPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/incidents"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <IncidentsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/service-desk"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <ServiceDeskPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/requests"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <RequestsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/integrations"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <IntegrationsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/my-work"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <MyWorkPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/chat"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <SpaceChatPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/pages"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <PagesPage key="all" />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/pages/:id"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <PageDetail />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces/:spaceId/pages"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <PagesPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/recents"
                            element={
                                <Suspense fallback={<Spin />}>
                                    <RecentsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/data"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <DataPage />
                                </Suspense>
                            }
                        />
                        <Route path="/profile" element={<ProfilePage />} />
                        <Route path="/" element={<Navigate to="/dashboard" replace />} />
                        <Route
                            path="/dashboard"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <DashboardPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/workload"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <WorkloadPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/fields"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <FieldsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/timeline"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TimelinePage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/workflows"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <WorkflowsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/reports"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <ReportsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/schedule"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <SchedulePage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/schedule/tickets/:id"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TicketDetailPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/notifications"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <NotificationsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/tasks"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TasksPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/tasks/tickets/:id"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TicketDetailPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <SpacesPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces/:spaceId"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TasksPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces/:spaceId/analytics"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <AnalyticsPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces/:spaceId/plan"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <AgilePlanPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="/spaces/:spaceId/tickets/:id"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <TicketDetailPage />
                                </Suspense>
                            }
                        />
                        <Route
                            path="*"
                            element={
                                <Result
                                    status="404"
                                    title="404"
                                    subTitle={tr(
                                        "This page does not exist or is no longer available.",
                                    )}
                                    extra={
                                        <Button type="primary" href="/dashboard">
                                            {tr("Back to overview")}
                                        </Button>
                                    }
                                />
                            }
                        />
                    </Route>
                </Route>
            </Routes>
        </AuthProvider>
    );
}

export default App;
