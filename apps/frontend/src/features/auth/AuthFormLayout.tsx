import { LanguagePicker } from "../../i18n/LanguagePicker";
import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Tooltip, Typography } from "antd";
import { CheckSquareFilled, GoogleOutlined } from "@ant-design/icons";
import { useId, useState, type ReactNode } from "react";
import "./LoginPage.css";
import { useLocation, useSearchParams } from "react-router-dom";
import { openGoogle, useGoogleEnabled } from "../google/GoogleApi";

interface AuthFormLayoutProps {
    title: string;
    subtitle: ReactNode;
    children: ReactNode;
}

export function AuthFormLayout({ title, subtitle, children }: AuthFormLayoutProps) {
    const { t: tr } = useLocale();
    const headingId = useId();
    const [params] = useSearchParams();
    const google = params.get("google");
    const from = useLocation().state?.from;
    const invitation = typeof from === "string" && from.startsWith("/portal#invite=");

    return (
        <main className="login-shell">
            <section className="login-section" aria-labelledby={headingId}>
                <div className="login-language">
                    <LanguagePicker compact />
                </div>
                <div className="login-brand">
                    <span className="workspace-image">
                        <CheckSquareFilled />
                    </span>{" "}
                    NhipFlow
                </div>
                <header className="login-heading">
                    <Typography.Title id={headingId} level={1}>
                        {title}
                    </Typography.Title>
                    <p>{subtitle}</p>
                </header>
                {invitation && (
                    <Alert
                        type="info"
                        showIcon
                        title={tr(
                            "Sign in with the email address that received the invitation. If you use Google, reopen the invitation link after sign-in.",
                        )}
                    />
                )}
                {google && (
                    <Alert
                        showIcon
                        type={google === "cancelled" ? "info" : "warning"}
                        title={
                            google === "conflict"
                                ? tr(
                                      "An account already uses this email. Sign in with your password.",
                                  )
                                : google === "cancelled"
                                  ? tr("Google sign-in was cancelled.")
                                  : tr(
                                        "Google sign-in could not be completed. Try again or use your password.",
                                    )
                        }
                    />
                )}
                {children}
            </section>
        </main>
    );
}

export function GoogleSignInButton() {
    const { t: tr } = useLocale();
    const enabled = useGoogleEnabled();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function start() {
        setBusy(true);
        setError("");
        try {
            await openGoogle("login");
        } catch (e) {
            setError(e instanceof Error ? e.message : "Unable to connect to Google.");
            setBusy(false);
        }
    }
    return (
        <>
            {error && <Alert type="error" showIcon title={error} />}
            <Tooltip
                title={enabled === false ? tr("Google sign-in is not configured yet") : undefined}
            >
                <span className="login-google">
                    <Button
                        icon={<GoogleOutlined />}
                        htmlType="button"
                        block
                        disabled={!enabled}
                        loading={busy || enabled === null}
                        onClick={() => void start()}
                    >
                        {tr("Continue with Google")}
                    </Button>
                </span>
            </Tooltip>
        </>
    );
}
