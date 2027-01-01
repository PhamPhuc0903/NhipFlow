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
            navigate(typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/dashboard", {
                replace: true,
            });
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setBusy(false);
        }
    }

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
