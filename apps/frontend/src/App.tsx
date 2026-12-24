import { lazy, Suspense } from "react";
import { Button, Empty, Result, Spin } from "antd";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import "./App.css";
import { MainLayout } from "./layouts/MainLayout/MainLayout";

const NotificationsPage = lazy(() => import("./features/notifications/NotificationsPage"));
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
        <Routes>
            <Route element={<MainLayout />}>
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
                <Route path="/tasks" element={<ComingSoon name="Tasks" />} />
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
        </Routes>
    );
}

export default App;
