import { useLocale } from "../../i18n/LocaleContext";
import { useState } from "react";
import { Alert, Button, Form, Input, Result, Typography } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { authApi, errorMessage } from "./AuthApi";

const { Title, Paragraph } = Typography;
const passwordRules = [
    { required: true, message: "Enter a password" },
    { min: 12, max: 128, message: "Use 12–128 characters" },
];
const emailRules = [
    { required: true, message: "Enter your email" },
    { type: "email" as const, message: "Enter a valid email" },
    { max: 255 },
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

function ConfirmPassword() {
    const { t: tr } = useLocale();
    return (
        <Form.Item
            label={tr("Confirm password")}
            name="confirmPassword"
            dependencies={["password"]}
            rules={[
                { required: true, message: tr("Confirm your password") },
                ({ getFieldValue }) => ({
                    validator(_, value) {
                        return !value || getFieldValue("password") === value
                            ? Promise.resolve()
                            : Promise.reject(new Error(tr("Passwords do not match")));
                    },
                }),
            ]}
        >
            <Input.Password
                size="large"
                autoComplete="new-password"
                maxLength={128}
                placeholder={tr("Repeat password")}
            />
        </Form.Item>
    );
}

export function ForgotPasswordPage() {
    const { t: tr } = useLocale();
    const { busy, error, submit } = useSubmission();
    const [sent, setSent] = useState(false);
    if (sent)
        return (
            <Result
                status="success"
                title={tr("Check your email")}
                subTitle={tr(
                    "If an account exists, we will send a password reset link. The link expires in 30 minutes.",
                )}
                extra={
                    <Link to="/login">
                        <Button type="primary">{tr("Back to login")}</Button>
                    </Link>
                }
            />
        );
    return (
        <>
            <Heading
                title={tr("Forgot password?")}
                description={tr("Enter your email to receive a password reset link.")}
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
                <Form.Item
                    label="Email"
                    name="email"
                    rules={emailRules.map((rule) => ({
                        ...rule,
                        message: rule.message ? tr(rule.message) : undefined,
                    }))}
                >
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
                    {tr("Send reset link")}
                </Button>
            </Form>
            <div className="auth-footer">
                <Link to="/login">{tr("Back to login")}</Link>
            </div>
        </>
    );
}

export function ResetPasswordPage() {
    const { t: tr } = useLocale();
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
                title={tr("Password updated")}
                subTitle="Sign in again using your new password."
                extra={
                    <Link to="/login" replace>
                        <Button type="primary">{tr("Log in")}</Button>
                    </Link>
                }
            />
        );
    if (!/^[a-f0-9]{64}$/.test(token))
        return (
            <Result
                status="warning"
                title={tr("Invalid reset link")}
                extra={
                    <Link to="/forgot-password" replace>
                        <Button type="primary">{tr("Request a new link")}</Button>
                    </Link>
                }
            />
        );
    return (
        <>
            <Heading
                title={tr("Get new password")}
                description={tr("Choose a new password for your account.")}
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
                <Form.Item
                    label={tr("New password")}
                    name="password"
                    rules={passwordRules.map((rule) => ({ ...rule, message: tr(rule.message) }))}
                >
                    <Input.Password
                        size="large"
                        autoComplete="new-password"
                        maxLength={128}
                        placeholder={tr("New password")}
                    />
                </Form.Item>
                <ConfirmPassword />
                <Button type="primary" size="large" htmlType="submit" block loading={busy}>
                    {tr("Reset password")}
                </Button>
            </Form>
            <div className="auth-footer">
                <Link to="/forgot-password" replace>
                    {tr("Request a new link")}
                </Link>
            </div>
        </>
    );
}
