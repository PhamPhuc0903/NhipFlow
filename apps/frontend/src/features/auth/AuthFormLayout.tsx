import { Button, Tooltip, Typography } from "antd";
import { CheckSquareFilled, GoogleOutlined } from "@ant-design/icons";
import { useId, type ReactNode } from "react";
import "./LoginPage.css";

interface AuthFormLayoutProps {
    title: string;
    subtitle: ReactNode;
    children: ReactNode;
}

export function AuthFormLayout({ title, subtitle, children }: AuthFormLayoutProps) {
    const headingId = useId();

    return (
        <main className="login-shell">
            <section className="login-section" aria-labelledby={headingId}>
                <div className="login-brand">
                    <span className="workspace-image">
                        <CheckSquareFilled />
                    </span>{" "}
                    Ticket Management
                </div>
                <header className="login-heading">
                    <Typography.Title id={headingId} level={1}>
                        {title}
                    </Typography.Title>
                    <p>{subtitle}</p>
                </header>
                {children}
            </section>
        </main>
    );
}

export function GoogleSignInButton() {
    const statusId = useId();
    return (
        <>
            <Tooltip title="Google sign-in is not configured yet">
                <span className="login-google">
                    <Button
                        icon={<GoogleOutlined />}
                        htmlType="button"
                        block
                        disabled
                        aria-describedby={statusId}
                    >
                        Continue with Google
                    </Button>
                </span>
            </Tooltip>
            <span id={statusId} className="login-sr-only">
                Google sign-in is not configured yet.
            </span>
        </>
    );
}
