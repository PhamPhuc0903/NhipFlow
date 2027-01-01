import { useState } from "react";
import { Alert, Button, Checkbox, Form, Input } from "antd";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Registration } from "@ticket/shared";
import { AuthFormLayout, GoogleSignInButton } from "./AuthFormLayout";
import { errorMessage } from "./AuthApi";
import { useAuth } from "./AuthContext";

interface RegisterValues extends Registration {
    confirmPassword: string;
    rememberMe: boolean;
}

export function RegisterPage() {
    const { register } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(values: RegisterValues) {
        setBusy(true);
        setError(null);
        try {
            const { email, username, fullName, password, rememberMe } = values;
            await register({ email, username, fullName, password, rememberMe });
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
            title="Create your account"
            subtitle={
                <>
                    Already have an account?{" "}
                    <Link to="/login" state={location.state}>
                        Sign in
                    </Link>
                </>
            }
        >
            <Form<RegisterValues>
                className="login-form register-form"
                name="register"
                aria-label="Register"
                layout="vertical"
                requiredMark={false}
                initialValues={{ rememberMe: true }}
                onFinish={submit}
            >
                {error && <Alert type="error" title={error} showIcon />}
                <Form.Item
                    label="Full Name"
                    name="fullName"
                    rules={[
                        { required: true, whitespace: true, message: "Enter your full name" },
                        { max: 255 },
                    ]}
                >
                    <Input autoComplete="name" placeholder="Enter your full name" maxLength={255} />
                </Form.Item>
                <Form.Item
                    label="Username"
                    name="username"
                    rules={[
                        { required: true, message: "Enter your username" },
                        {
                            pattern: /^[A-Za-z0-9_.-]{3,32}$/,
                            message: "Use 3–32 letters, numbers, dots, hyphens or underscores",
                        },
                    ]}
                >
                    <Input autoComplete="username" placeholder="Choose a username" maxLength={32} />
                </Form.Item>
                <Form.Item
                    label="Email"
                    name="email"
                    rules={[
                        { required: true, message: "Enter your email" },
                        { type: "email", message: "Enter a valid email" },
                        { max: 255 },
                    ]}
                >
                    <Input
                        type="email"
                        autoComplete="email"
                        placeholder="Enter your email"
                        maxLength={255}
                    />
                </Form.Item>
                <Form.Item
                    label="Password"
                    name="password"
                    rules={[
                        { required: true, message: "Enter a password" },
                        { min: 12, max: 128, message: "Use 12–128 characters" },
                    ]}
                >
                    <Input.Password
                        autoComplete="new-password"
                        placeholder="At least 12 characters"
                        maxLength={128}
                    />
                </Form.Item>
                <Form.Item
                    label="Confirm password"
                    name="confirmPassword"
                    dependencies={["password"]}
                    rules={[
                        { required: true, message: "Confirm your password" },
                        ({ getFieldValue }) => ({
                            validator(_, value) {
                                return !value || value === getFieldValue("password")
                                    ? Promise.resolve()
                                    : Promise.reject(new Error("Passwords do not match"));
                            },
                        }),
                    ]}
                >
                    <Input.Password
                        autoComplete="new-password"
                        placeholder="Repeat password"
                        maxLength={128}
                    />
                </Form.Item>

                <Form.Item name="rememberMe" valuePropName="checked" className="register-remember">
                    <Checkbox>Remember me</Checkbox>
                </Form.Item>
                <Button type="primary" htmlType="submit" block loading={busy}>
                    Register
                </Button>
                <GoogleSignInButton />
            </Form>
        </AuthFormLayout>
    );
}
