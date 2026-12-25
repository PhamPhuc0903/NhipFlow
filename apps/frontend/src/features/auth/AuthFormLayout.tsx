import { Button, ConfigProvider, Tooltip, Typography } from "antd";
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
        <ConfigProvider
            theme={{
                token: {
                    colorPrimary: "#2c2c2c",
                    colorLink: "#0b68cb",
                    colorText: "#1e1e1e",
                    colorBorder: "#d9d9d9",
                    borderRadius: 8,
                    controlHeight: 40,
                    fontSize: 16,
                },
            }}
        >
            <main className="login-shell">
                <section className="login-section" aria-labelledby={headingId}>
                    <header className="login-heading">
                        <Typography.Title id={headingId} level={1}>
                            {title}
                        </Typography.Title>
                        <p>{subtitle}</p>
                    </header>
                    {children}
                </section>
            </main>
        </ConfigProvider>
    );
}

export function GoogleSignInButton() {
    const statusId = useId();
    return (
        <>
            <Tooltip title="Google sign-in is not configured yet">
                <span className="login-google">
                    <Button htmlType="button" block disabled aria-describedby={statusId}>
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
