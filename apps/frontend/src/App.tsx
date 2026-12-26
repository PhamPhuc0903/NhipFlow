import { lazy, Suspense } from "react";
import { Button, Empty, Result, Spin } from "antd";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import "./App.css";
import { AuthProvider } from "./features/auth/AuthProvider";
import { AuthLayout, GuestOnly, RequireAuth } from "./features/auth/AuthLayout";
import { ForgotPasswordPage, ResetPasswordPage } from "./features/auth/AuthPages";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import ProfilePage from "./features/auth/ProfilePage";
import { MainLayout } from "./layouts/MainLayout/MainLayout";

const NotificationsPage = lazy(() => import("./features/notifications/NotificationsPage"));
const TasksPage = lazy(() => import("./features/tasks/TasksPage"));
const TicketDetailPage = lazy(() => import("./features/tickets/TicketDetailPage"));
const SchedulePage = lazy(() => import("./features/schedule/SchedulePage"));

function ComingSoon({ name }: { name: string }) {
    return (
        <div className="page-empty">
            <h1>{name}</h1>
            <Empty description="Tính năng này đang được phát triển." />
            <Link to="/schedule">Quay lại lịch</Link>
        </div>
    );
}

function App() {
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
                    <Route element={<MainLayout />}>
                        <Route path="/profile" element={<ProfilePage />} />
                        <Route path="/" element={<Navigate to="/schedule" replace />} />
                        <Route
                            path="/schedule"
                            element={
                                <Suspense fallback={<Spin className="page-empty" />}>
                                    <SchedulePage />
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
                        <Route path="/spaces" element={<ComingSoon name="Spaces" />} />
                        <Route
                            path="*"
                            element={
                                <Result
                                    status="404"
                                    title="404"
                                    subTitle="Trang này không tồn tại."
                                    extra={
                                        <Button type="primary" href="/schedule">
                                            Quay lại lịch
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
