import { useState } from "react";
import { Alert, Button, ConfigProvider, Form, Input, Tooltip, Typography } from "antd";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "./AuthApi";
import { useAuth } from "./AuthContext";
import "./LoginPage.css";

interface LoginValues {
    identifier: string;
    password: string;
}

export function LoginPage() {
    const { login } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function signIn(values: LoginValues) {
        setBusy(true);
        setError(null);
        try {
            await login(values.identifier, values.password);
            const from = location.state?.from;
            navigate(typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/schedule", {
                replace: true,
            });
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setBusy(false);
        }
    }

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
                <section className="login-section" aria-labelledby="login-heading">
                    <header className="login-heading">
                        <Typography.Title id="login-heading" level={1}>
                            Welcome Back!
                        </Typography.Title>
                        <p>
                            Don't have an account? <Link to="/register">Register</Link>
                        </p>
                    </header>

                    <Form<LoginValues>
                        className="login-form"
                        name="login"
                        aria-label="Sign in"
                        layout="vertical"
                        requiredMark={false}
                        onFinish={signIn}
                    >
                        {error && <Alert type="error" title={error} showIcon />}
                        <Form.Item
                            label="Email or username"
                            name="identifier"
                            rules={[
                                {
                                    required: true,
                                    whitespace: true,
                                    message: "Enter your email or username",
                                },
                            ]}
                        >
                            <Input
                                autoComplete="username"
                                placeholder="Enter your email or username"
                                maxLength={255}
                            />
                        </Form.Item>
                        <Form.Item
                            label="Password"
                            name="password"
                            rules={[{ required: true, message: "Enter your password" }]}
                        >
                            <Input.Password
                                autoComplete="current-password"
                                placeholder="Enter your password"
                                maxLength={128}
                            />
                        </Form.Item>

                        <Button type="primary" htmlType="submit" block loading={busy}>
                            Sign In
                        </Button>
                        <Tooltip title="Google sign-in is not configured yet">
                            <span className="login-google">
                                <Button
                                    htmlType="button"
                                    block
                                    disabled
                                    aria-describedby="login-google-status"
                                >
                                    Continue with Google
                                </Button>
                            </span>
                        </Tooltip>
                        <span id="login-google-status" className="login-sr-only">
                            Google sign-in is not configured yet.
                        </span>

                        <Link className="login-forgot" to="/forgot-password">
                            Forgot password?
                        </Link>
                    </Form>
                </section>
            </main>
        </ConfigProvider>
    );
}
