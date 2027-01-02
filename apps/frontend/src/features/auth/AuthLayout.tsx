import { LanguagePicker } from "../../i18n/LanguagePicker";
import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Card, Spin, Typography } from "antd";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";
import "./Auth.css";

export function AuthLayout() {
    return (
        <div className="auth-shell">
            <div className="auth-brand">
                <img src="/favicon.png" alt="" />
                <Typography.Title level={4}>NhipFlow</Typography.Title>
            </div>
            <Card className="auth-card" variant="borderless">
                <div className="login-language">
                    <LanguagePicker compact />
                </div>
                <Outlet />
            </Card>
        </div>
    );
}

export function RequireAuth() {
    const { t: tr } = useLocale();
    const { account, loading, error, refresh } = useAuth();
    const location = useLocation();
    if (loading)
        return (
            <div className="auth-wait">
                <Spin size="large" />
            </div>
        );
    if (error)
        return (
            <div className="auth-wait">
                <Alert type="error" showIcon title={error} />
                <Button onClick={() => void refresh()}>{tr("Retry")}</Button>
                <Link to="/login">{tr("Sign in")}</Link>
            </div>
        );
    if (!account)
        return (
            <Navigate
                to="/login"
                state={{ from: location.pathname + location.search + location.hash }}
                replace
            />
        );
    return <Outlet />;
}

export function GuestOnly() {
    const { account, loading } = useAuth();
    const { state } = useLocation();
    const from = state?.from;
    const destination = typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/dashboard";
    if (loading)
        return (
            <div className="auth-loading">
                <Spin />
            </div>
        );
    return account ? <Navigate to={destination} replace /> : <Outlet />;
}
