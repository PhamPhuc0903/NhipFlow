import { useState } from "react";
import {
    Alert,
    Avatar,
    Button,
    Card,
    DatePicker,
    Form,
    Input,
    Radio,
    Space,
    Typography,
} from "antd";
import { UserOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import type { ProfileUpdate } from "@ticket/shared";
import { useAuth } from "./AuthContext";
import { authApi, AuthError, errorMessage } from "./AuthApi";
import { NotificationPreferencesPanel } from "../personal/NotificationPreferencesPanel";
import { AccountSecurityPanel } from "./AccountSecurityPanel";
import { SessionPanel } from "./SessionPanel";
import { useAppearance, type Appearance } from "../../contexts/AppearanceContext";
import { ProfileStats } from "./ProfileStats";
import "./Auth.css";

type ProfileForm = Omit<ProfileUpdate, "dob"> & { dob: Dayjs | null };

export default function ProfilePage() {
    const { account, updateProfile, forgetSession } = useAuth();
    const { appearance, setAppearance } = useAppearance();
    const [sessionRevision, setSessionRevision] = useState(0);
    const [profileBusy, setProfileBusy] = useState(false);
    const [passwordBusy, setPasswordBusy] = useState(false);
    const [profileNotice, setProfileNotice] = useState<{
        type: "success" | "error";
        text: string;
    } | null>(null);
    const [passwordNotice, setPasswordNotice] = useState<{
        type: "success" | "error";
        text: string;
    } | null>(null);
    const [passwordForm] = Form.useForm();
    if (!account) return null;
    return (
        <div className="profile-page">
            <Typography.Title level={2}>Account settings</Typography.Title>
            <Card title="Profile">
                <Space className="profile-identity" size="middle">
                    <Avatar
                        size={64}
                        src={account.avatarUrl || undefined}
                        icon={<UserOutlined />}
                    />
                    <div>
                        <Typography.Title level={4}>{account.fullName}</Typography.Title>
                        <Typography.Text type="secondary">@{account.username}</Typography.Text>
                    </div>
                </Space>
                {profileNotice && (
                    <Alert
                        className="auth-alert"
                        showIcon
                        type={profileNotice.type}
                        title={profileNotice.text}
                    />
                )}
                <Form<ProfileForm>
                    layout="vertical"
                    requiredMark={false}
                    initialValues={{ ...account, dob: account.dob ? dayjs(account.dob) : null }}
                    onFinish={async (values) => {
                        setProfileBusy(true);
                        setProfileNotice(null);
                        try {
                            await updateProfile({
                                username: values.username,
                                fullName: values.fullName,
                                dob: values.dob?.format("YYYY-MM-DD") ?? null,
                                nation: values.nation?.trim() || null,
                            });
                            setProfileNotice({ type: "success", text: "Profile updated." });
                        } catch (error) {
                            if (error instanceof AuthError && error.status === 401) forgetSession();
                            else setProfileNotice({ type: "error", text: errorMessage(error) });
                        } finally {
                            setProfileBusy(false);
                        }
                    }}
                >
                    <div className="profile-grid">
                        <Form.Item
                            label="Full name"
                            name="fullName"
                            rules={[{ required: true, whitespace: true }, { max: 255 }]}
                        >
                            <Input maxLength={255} />
                        </Form.Item>
                        <Form.Item
                            label="Username"
                            name="username"
                            rules={[
                                { required: true },
                                {
                                    pattern: /^[A-Za-z0-9_.-]{3,32}$/,
                                    message:
                                        "Use 3–32 letters, numbers, dots, hyphens or underscores",
                                },
                            ]}
                        >
                            <Input maxLength={32} />
                        </Form.Item>
                        <Form.Item label="Email" extra="Email changes are not available yet.">
                            <Input value={account.email} readOnly />
                        </Form.Item>
                        <Form.Item label="Date of birth" name="dob">
                            <DatePicker
                                className="profile-date"
                                format="YYYY-MM-DD"
                                disabledDate={(date) => !date.isBefore(dayjs(), "day")}
                            />
                        </Form.Item>
                        <Form.Item label="Nation" name="nation">
                            <Input maxLength={100} placeholder="Country or region" />
                        </Form.Item>
                    </div>
                    <Button type="primary" htmlType="submit" loading={profileBusy}>
                        Save changes
                    </Button>
                </Form>
            </Card>
            <ProfileStats />
            <Card title="Appearance">
                <Typography.Paragraph type="secondary">
                    Choose the theme on this browser.
                </Typography.Paragraph>
                <Radio.Group
                    optionType="button"
                    value={appearance}
                    options={[
                        { label: "Light", value: "light" },
                        { label: "Dark", value: "dark" },
                        { label: "System", value: "system" },
                    ]}
                    onChange={(e) => setAppearance(e.target.value as Appearance)}
                />
            </Card>
            <NotificationPreferencesPanel />
            <AccountSecurityPanel
                hasPassword={account.hasPassword}
                revision={sessionRevision}
                onChanged={() => setSessionRevision((n) => n + 1)}
            />
            <SessionPanel revision={sessionRevision} />
            <Card title="Change password">
                {passwordNotice && (
                    <Alert
                        className="auth-alert"
                        showIcon
                        type={passwordNotice.type}
                        title={passwordNotice.text}
                    />
                )}
                {!account.hasPassword ? (
                    <Alert
                        type="info"
                        title="This account does not have a local password."
                        showIcon
                    />
                ) : (
                    <Form
                        form={passwordForm}
                        layout="vertical"
                        requiredMark={false}
                        onFinish={async (values: { currentPassword: string; password: string }) => {
                            setPasswordBusy(true);
                            setPasswordNotice(null);
                            try {
                                await authApi.changePassword(
                                    values.currentPassword,
                                    values.password,
                                );
                                passwordForm.resetFields();
                                setSessionRevision((n) => n + 1);
                                setPasswordNotice({
                                    type: "success",
                                    text: "Password changed. Other sessions have been signed out.",
                                });
                            } catch (error) {
                                if (error instanceof AuthError && error.status === 401)
                                    forgetSession();
                                else
                                    setPasswordNotice({ type: "error", text: errorMessage(error) });
                            } finally {
                                setPasswordBusy(false);
                            }
                        }}
                    >
                        <Form.Item
                            label="Current password"
                            name="currentPassword"
                            rules={[{ required: true }]}
                        >
                            <Input.Password autoComplete="current-password" maxLength={128} />
                        </Form.Item>
                        <Form.Item
                            label="New password"
                            name="password"
                            rules={[
                                { required: true },
                                { min: 12, max: 128, message: "Use 12–128 characters" },
                            ]}
                        >
                            <Input.Password autoComplete="new-password" maxLength={128} />
                        </Form.Item>
                        <Form.Item
                            label="Confirm password"
                            name="confirmPassword"
                            dependencies={["password"]}
                            rules={[
                                { required: true },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        return !value || value === getFieldValue("password")
                                            ? Promise.resolve()
                                            : Promise.reject(new Error("Passwords do not match"));
                                    },
                                }),
                            ]}
                        >
                            <Input.Password autoComplete="new-password" maxLength={128} />
                        </Form.Item>
                        <Button type="primary" htmlType="submit" loading={passwordBusy}>
                            Change password
                        </Button>
                    </Form>
                )}
            </Card>
        </div>
    );
}
