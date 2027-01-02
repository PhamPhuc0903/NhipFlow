import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Form,
    Input,
    List,
    Modal,
    Space,
    Tag,
    Typography,
    QRCode,
} from "antd";
import { SafetyCertificateOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { authApi, errorMessage, type AccountSecurity, type SecurityEvent } from "./AuthApi";
import { useAuth } from "./AuthContext";
import "./Security.css";

const labels: Record<string, string> = {
    registered: "Account registered",
    session_created: "Session created",
    password_login: "Password sign-in",
    google_login: "Google sign-in",
    password_mfa_challenge: "Password accepted; verification required",
    google_mfa_challenge: "Google accepted; verification required",
    password_mfa: "Password + two-step sign-in",
    google_mfa: "Google + two-step sign-in",
    password_login_failed: "Failed password sign-in",
    mfa_failed: "Failed verification",
    mfa_enabled: "Two-step verification enabled",
    mfa_disabled: "Two-step verification disabled",
    recovery_code_used: "Recovery code used",
    recovery_codes_rotated: "Recovery codes replaced",
    password_reset: "Password reset",
    password_changed: "Password changed",
    logout: "Signed out",
    session_revoked: "Session revoked",
    other_sessions_revoked: "Other sessions signed out",
};
export function AccountSecurityPanel({
    hasPassword,
    revision,
    onChanged,
}: {
    hasPassword: boolean;
    revision: number;
    onChanged: () => void;
}) {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const [data, setData] = useState<AccountSecurity>();
    const [error, setError] = useState("");
    const [modalError, setModalError] = useState("");
    const [mode, setMode] = useState<"setup" | "disable" | "rotate-recovery" | null>(null);
    const [secret, setSecret] = useState("");
    const [codes, setCodes] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [form] = Form.useForm();
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        let live = true;
        authApi
            .security()
            .then((r) => {
                if (live) {
                    setData(r);
                    setError("");
                }
            })
            .catch((e) => {
                if (live) setError(errorMessage(e));
            });
        return () => {
            live = false;
        };
    }, [revision, refresh]);
    function close() {
        if (busy) return;
        setMode(null);
        setSecret("");
        setModalError("");
        form.resetFields();
    }
    function open(next: typeof mode) {
        setModalError("");
        setSecret("");
        form.resetFields();
        setMode(next);
    }
    async function submit(values: { password?: string; code?: string }) {
        setBusy(true);
        setModalError("");
        try {
            if (mode === "setup" && !secret) {
                const result = await authApi.startMfa(values.password ?? "");
                setSecret(result.secret);
                form.resetFields();
                return;
            }
            if (!mode) return;
            const result =
                mode === "setup"
                    ? await authApi.enableMfa(values.code ?? "")
                    : await authApi.changeMfa(mode, values.password ?? "", values.code ?? "");
            setCodes(result.codes);
            setMode(null);
            setSecret("");
            form.resetFields();
            onChanged();
            setRefresh((n) => n + 1);
        } catch (e) {
            setModalError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }
    const uri = secret
        ? "otpauth://totp/" +
          encodeURIComponent("NhipFlow:" + (account?.email ?? "account")) +
          "?secret=" +
          secret +
          "&issuer=NhipFlow&algorithm=SHA1&digits=6&period=30"
        : "";
    return (
        <Card
            title={
                <Space>
                    <SafetyCertificateOutlined /> {tr("Account security")}
                </Space>
            }
            extra={<Button onClick={() => setRefresh((n) => n + 1)}>{tr("Refresh")}</Button>}
        >
            {error && <Alert type="error" title={error} showIcon />}
            <div className="security-section">
                <div className="security-summary">
                    <div>
                        <Typography.Text strong>{tr("Two-step verification")}</Typography.Text>
                        <Typography.Paragraph type="secondary">
                            {tr(
                                "Protect new sign-ins with an authenticator app. Save your recovery codes offline.",
                            )}
                        </Typography.Paragraph>
                    </div>
                    {data && (
                        <Tag color={data.enabled ? "green" : "default"}>
                            {data.enabled ? tr("Enabled") : tr("Not enabled")}
                        </Tag>
                    )}
                </div>
                {!hasPassword && (
                    <Alert
                        type="info"
                        title={tr(
                            "Authenticator setup currently requires a local password. Google-only accounts use Google account security.",
                        )}
                        showIcon
                    />
                )}
                {data && !data.configured && (
                    <Alert
                        type="warning"
                        title={tr(
                            "The server security encryption key is not configured. Contact the administrator.",
                        )}
                        showIcon
                    />
                )}
                {data && (
                    <Space wrap>
                        {!data.enabled && (
                            <Button
                                type="primary"
                                disabled={!hasPassword || !data.configured}
                                onClick={() => open("setup")}
                            >
                                {tr("Set up authenticator")}
                            </Button>
                        )}
                        {data.enabled && (
                            <>
                                <Typography.Text>
                                    {data.recoveryRemaining} {tr("recovery codes left")}
                                </Typography.Text>
                                <Button
                                    disabled={!hasPassword}
                                    onClick={() => open("rotate-recovery")}
                                >
                                    {tr("Replace recovery codes")}
                                </Button>
                                <Button
                                    danger
                                    disabled={!hasPassword}
                                    onClick={() => open("disable")}
                                >
                                    {tr("Disable")}
                                </Button>
                            </>
                        )}
                    </Space>
                )}
            </div>
            <Typography.Title level={5}>{tr("Recent security activity")}</Typography.Title>
            <List<SecurityEvent>
                dataSource={data?.events ?? []}
                loading={!data && !error}
                pagination={{ pageSize: 5, hideOnSinglePage: true, size: "small" }}
                locale={{ emptyText: "No recorded activity yet" }}
                renderItem={(event) => (
                    <List.Item>
                        <List.Item.Meta
                            title={
                                <Space wrap>
                                    {labels[event.action] ?? event.action}
                                    {event.action.endsWith("failed") && (
                                        <Tag color="warning">{tr("Failed")}</Tag>
                                    )}
                                </Space>
                            }
                            description={
                                dayjs(event.createdAt).format("MMM D, YYYY HH:mm:ss") +
                                (event.ipAddress ? " · IP " + event.ipAddress : "")
                            }
                        />
                    </List.Item>
                )}
            />
            <Modal
                open={mode !== null}
                title={
                    mode === "setup"
                        ? tr("Set up authenticator")
                        : mode === "disable"
                          ? tr("Disable two-step verification")
                          : tr("Replace recovery codes")
                }
                footer={null}
                onCancel={close}
                destroyOnHidden
                maskClosable={false}
                closable={!busy}
            >
                {modalError && <Alert type="error" title={modalError} showIcon />}
                {mode === "setup" && secret && (
                    <div className="security-qr">
                        <Typography.Paragraph>
                            {tr(
                                "Scan with Google Authenticator, Microsoft Authenticator or another compatible app.",
                            )}
                        </Typography.Paragraph>
                        <QRCode value={uri} size={174} bgColor="white" color="#15202b" />
                        <Typography.Text type="secondary">
                            {tr("Or enter this setup key manually:")}
                        </Typography.Text>
                        <Typography.Text code copyable>
                            {secret}
                        </Typography.Text>
                    </div>
                )}
                {mode === "disable" && (
                    <Alert
                        type="warning"
                        title={tr(
                            "This removes the additional sign-in check and invalidates all recovery codes.",
                        )}
                        showIcon
                    />
                )}
                {mode === "rotate-recovery" && (
                    <Alert
                        type="info"
                        title={tr("All previous recovery codes will stop working.")}
                        showIcon
                    />
                )}
                <Form
                    name="account-security-factor"
                    form={form}
                    layout="vertical"
                    onFinish={submit}
                    preserve={false}
                    className="security-form"
                >
                    {(!secret || mode !== "setup") && (
                        <Form.Item
                            name="password"
                            label={tr("Current password")}
                            rules={[{ required: true }]}
                        >
                            <Input.Password autoComplete="current-password" maxLength={128} />
                        </Form.Item>
                    )}
                    {(secret || mode !== "setup") && (
                        <Form.Item
                            name="code"
                            label={
                                mode === "setup"
                                    ? tr("Authenticator code")
                                    : tr("Authenticator or recovery code")
                            }
                            rules={[{ required: true }]}
                        >
                            <Input maxLength={32} autoComplete="one-time-code" />
                        </Form.Item>
                    )}
                    <Button
                        type="primary"
                        danger={mode === "disable"}
                        htmlType="submit"
                        loading={busy}
                        block
                    >
                        {mode === "setup" && !secret
                            ? tr("Continue")
                            : mode === "disable"
                              ? tr("Disable verification")
                              : tr("Confirm")}
                    </Button>
                </Form>
            </Modal>
            <Modal
                open={codes.length > 0}
                title={tr("Save your recovery codes")}
                closable={false}
                maskClosable={false}
                footer={
                    <Button type="primary" onClick={() => setCodes([])}>
                        {tr("I have saved my codes")}
                    </Button>
                }
            >
                <Alert
                    type="warning"
                    showIcon
                    title={tr(
                        "These codes are shown only once. Each can be used for one sign-in. Keep them in a secure place.",
                    )}
                />
                <div className="security-codes">
                    {codes.map((code) => (
                        <Typography.Text key={code} code copyable>
                            {code}
                        </Typography.Text>
                    ))}
                </div>
            </Modal>
        </Card>
    );
}
