import { useState } from "react";
import { Alert, Button, Form, Input } from "antd";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "./AuthApi";
import { useAuth } from "./AuthContext";
import { AuthFormLayout, GoogleSignInButton } from "./AuthFormLayout";

interface LoginValues {
    identifier: string;
    password: string;
}

export function LoginPage() {
    const { login, verifyMfa } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [mfa, setMfa] = useState(() => new URLSearchParams(location.search).get("mfa") === "1");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function signIn(values: LoginValues) {
        setBusy(true);
        setError(null);
        try {
            if (!(await login(values.identifier, values.password))) {
                setMfa(true);
                navigate("/login?mfa=1", { replace: true, state: location.state });
                return;
            }
            const from = location.state?.from;
            navigate(typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/dashboard", {
                replace: true,
            });
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setBusy(false);
        }
    }

    if (mfa)
        return (
            <AuthFormLayout
                title="Verify your sign-in"
                subtitle="Enter a code from your authenticator or an unused recovery code."
            >
                <Form
                    name="mfa-login"
                    layout="vertical"
                    onFinish={async ({ code }: { code: string }) => {
                        setBusy(true);
                        setError(null);
                        try {
                            await verifyMfa(code.trim());
                            const from = location.state?.from;
                            navigate(
                                typeof from === "string" && /^\/(?![/\\])/.test(from)
                                    ? from
                                    : "/dashboard",
                                { replace: true },
                            );
                        } catch (e) {
                            setError(errorMessage(e));
                        } finally {
                            setBusy(false);
                        }
                    }}
                >
                    {error && <Alert title={error} type="error" showIcon />}
                    <Form.Item label="Verification code" name="code" rules={[{ required: true }]}>
                        <Input
                            autoComplete="one-time-code"
                            maxLength={32}
                            autoFocus
                            placeholder="6-digit code or recovery code"
                        />
                    </Form.Item>
                    <Button block type="primary" htmlType="submit" loading={busy}>
                        Verify and sign in
                    </Button>
                    <Button
                        block
                        type="link"
                        disabled={busy}
                        onClick={() => {
                            setMfa(false);
                            setError(null);
                            navigate("/login", { replace: true, state: location.state });
                        }}
                    >
                        Back to sign in
                    </Button>
                </Form>
            </AuthFormLayout>
        );

    return (
        <AuthFormLayout
            title="Welcome Back!"
            subtitle={
                <>
                    Don't have an account?{" "}
                    <Link to="/register" state={location.state}>
                        Register
                    </Link>
                </>
            }
        >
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
                <GoogleSignInButton />
                <Link className="login-forgot" to="/forgot-password">
                    Forgot password?
                </Link>
            </Form>
        </AuthFormLayout>
    );
}
