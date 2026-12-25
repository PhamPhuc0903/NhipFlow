import { useState } from "react";
import { Alert, Button, Form, Input, Result, Typography } from "antd";
import { LockOutlined, MailOutlined, UserOutlined } from "@ant-design/icons";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Registration } from "@ticket/shared";
import { useAuth } from "./AuthContext";
import { authApi, errorMessage } from "./AuthApi";

const { Title, Paragraph, Text } = Typography;
const passwordRules = [
    { required: true, message: "Enter a password" },
    { min: 12, max: 128, message: "Use 12–128 characters" },
];
const emailRules = [
    { required: true, message: "Enter your email" },
    { type: "email" as const, message: "Enter a valid email" },
    { max: 255 },
];
const usernameRules = [
    { required: true, message: "Enter your username" },
    {
        pattern: /^[A-Za-z0-9_.-]{3,32}$/,
        message: "Use 3–32 letters, numbers, dots, hyphens or underscores",
    },
];

function Heading({ title, description }: { title: string; description: string }) {
    return (
        <div className="auth-heading">
            <Title level={2}>{title}</Title>
            <Paragraph type="secondary">{description}</Paragraph>
        </div>
    );
}

function useSubmission() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    async function submit(run: () => Promise<void>) {
        setBusy(true);
        setError(null);
        try {
            await run();
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setBusy(false);
        }
    }
    return { busy, error, submit };
}

export function LoginPage() {
    const { login } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const { busy, error, submit } = useSubmission();
    return (
        <>
            <Heading title="Welcome back" description="Sign in to your workspace." />
            {error && <Alert className="auth-alert" type="error" title={error} showIcon />}
            <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(values: { identifier: string; password: string }) =>
                    void submit(async () => {
                        await login(values.identifier, values.password);
                        const from = location.state?.from;
                        navigate(
                            typeof from === "string" && /^\/(?![/\\])/.test(from)
                                ? from
                                : "/schedule",
                            { replace: true },
                        );
                    })
                }
            >
                <Form.Item
                    label="Email or username"
                    name="identifier"
                    rules={[{ required: true, message: "Enter your email or username" }]}
                >
                    <Input
                        size="large"
                        prefix={<UserOutlined />}
                        autoComplete="username"
                        placeholder="Email or username"
                        maxLength={255}
                    />
                </Form.Item>
                <Form.Item
                    label="Password"
                    name="password"
                    rules={[{ required: true, message: "Enter your password" }]}
                >
                    <Input.Password
                        size="large"
                        prefix={<LockOutlined />}
                        autoComplete="current-password"
                        placeholder="Password"
                        maxLength={128}
                    />
                </Form.Item>
                <div className="auth-forgot">
                    <Link to="/forgot-password">Forgot password?</Link>
                </div>
                <Button type="primary" size="large" htmlType="submit" block loading={busy}>
                    Log in
                </Button>
            </Form>
            <div className="auth-footer">
                <Text type="secondary">Don't have an account?</Text>{" "}
                <Link to="/register">Register</Link>
            </div>
        </>
    );
}

function ConfirmPassword() {
    return (
        <Form.Item
            label="Confirm password"
            name="confirmPassword"
            dependencies={["password"]}
            rules={[
                { required: true, message: "Confirm your password" },
                ({ getFieldValue }) => ({
                    validator(_, value) {
                        return !value || getFieldValue("password") === value
                            ? Promise.resolve()
                            : Promise.reject(new Error("Passwords do not match"));
                    },
                }),
            ]}
        >
            <Input.Password
                size="large"
                autoComplete="new-password"
                maxLength={128}
                placeholder="Repeat password"
            />
        </Form.Item>
    );
}

export function RegisterPage() {
    const { register } = useAuth();
    const navigate = useNavigate();
    const { busy, error, submit } = useSubmission();
    return (
        <>
            <Heading
                title="Create an account"
                description="Start organizing your tickets and tasks."
            />
            {error && <Alert className="auth-alert" type="error" title={error} showIcon />}
            <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(values: Registration) =>
                    void submit(async () => {
                        const { email, username, fullName, password } = values;
                        await register({ email, username, fullName, password });
                        navigate("/schedule", { replace: true });
                    })
                }
            >
                <Form.Item
                    label="Full name"
                    name="fullName"
                    rules={[{ required: true, whitespace: true }, { max: 255 }]}
                >
                    <Input
                        size="large"
                        autoComplete="name"
                        placeholder="Full name"
                        maxLength={255}
                    />
                </Form.Item>
                <Form.Item label="Username" name="username" rules={usernameRules}>
                    <Input
                        size="large"
                        autoComplete="username"
                        placeholder="Username"
                        maxLength={32}
                    />
                </Form.Item>
                <Form.Item label="Email" name="email" rules={emailRules}>
                    <Input
                        size="large"
                        type="email"
                        autoComplete="email"
                        prefix={<MailOutlined />}
                        placeholder="you@example.com"
                        maxLength={255}
                    />
                </Form.Item>
                <Form.Item
                    label="Password"
                    name="password"
                    rules={passwordRules}
                    extra="Use at least 12 characters."
                >
                    <Input.Password
                        size="large"
                        autoComplete="new-password"
                        maxLength={128}
                        placeholder="Create password"
                    />
                </Form.Item>
                <ConfirmPassword />
                <Button type="primary" size="large" htmlType="submit" block loading={busy}>
                    Register
                </Button>
            </Form>
            <div className="auth-footer">
                <Text type="secondary">Already have an account?</Text>{" "}
                <Link to="/login">Log in</Link>
            </div>
        </>
    );
}

export function ForgotPasswordPage() {
    const { busy, error, submit } = useSubmission();
    const [sent, setSent] = useState(false);
    if (sent)
        return (
            <Result
                status="success"
                title="Check your email"
                subTitle="If an account exists, we will send a password reset link. The link expires in 30 minutes."
                extra={
                    <Link to="/login">
                        <Button type="primary">Back to login</Button>
                    </Link>
                }
            />
        );
    return (
        <>
            <Heading
                title="Forgot password?"
                description="Enter your email to receive a password reset link."
            />
            {error && <Alert className="auth-alert" type="error" title={error} showIcon />}
            <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(values: { email: string }) =>
                    void submit(async () => {
                        await authApi.forgot(values.email);
                        setSent(true);
                    })
                }
            >
                <Form.Item label="Email" name="email" rules={emailRules}>
                    <Input
                        size="large"
                        type="email"
                        autoComplete="email"
                        prefix={<MailOutlined />}
                        placeholder="you@example.com"
                        maxLength={255}
                    />
                </Form.Item>
                <Button type="primary" size="large" htmlType="submit" block loading={busy}>
                    Send reset link
                </Button>
            </Form>
            <div className="auth-footer">
                <Link to="/login">Back to login</Link>
            </div>
        </>
    );
}

export function ResetPasswordPage() {
    const { forgetSession } = useAuth();
    const { hash } = useLocation();
    const navigate = useNavigate();
    const [token] = useState(() => new URLSearchParams(hash.slice(1)).get("token") ?? "");
    const [done, setDone] = useState(false);
    const { busy, error, submit } = useSubmission();
    if (done)
        return (
            <Result
                status="success"
                title="Password updated"
                subTitle="Sign in again using your new password."
                extra={
                    <Link to="/login" replace>
                        <Button type="primary">Log in</Button>
                    </Link>
                }
            />
        );
    if (!/^[a-f0-9]{64}$/.test(token))
        return (
            <Result
                status="warning"
                title="Invalid reset link"
                extra={
                    <Link to="/forgot-password" replace>
                        <Button type="primary">Request a new link</Button>
                    </Link>
                }
            />
        );
    return (
        <>
            <Heading
                title="Get new password"
                description="Choose a new password for your account."
            />
            {error && <Alert className="auth-alert" type="error" title={error} showIcon />}
            <Form
                layout="vertical"
                requiredMark={false}
                onFinish={(values: { password: string }) =>
                    void submit(async () => {
                        await authApi.reset(token, values.password);
                        forgetSession();
                        setDone(true);
                        navigate("/reset-password", { replace: true });
                    })
                }
            >
                <Form.Item label="New password" name="password" rules={passwordRules}>
                    <Input.Password
                        size="large"
                        autoComplete="new-password"
                        maxLength={128}
                        placeholder="New password"
                    />
                </Form.Item>
                <ConfirmPassword />
                <Button type="primary" size="large" htmlType="submit" block loading={busy}>
                    Reset password
                </Button>
            </Form>
            <div className="auth-footer">
                <Link to="/forgot-password" replace>
                    Request a new link
                </Link>
            </div>
        </>
    );
}
