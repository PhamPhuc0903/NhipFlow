import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, List, Modal, Space, Tag, Typography } from "antd";
import { LaptopOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { authApi, errorMessage, type ActiveSession } from "./AuthApi";

function browserLabel(ua: string | null) {
    if (!ua) return "Unknown client";
    const browser = /Edg\//.test(ua)
        ? "Edge"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Firefox\//.test(ua)
            ? "Firefox"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
    const os = /Windows/.test(ua)
        ? "Windows"
        : /Android/.test(ua)
          ? "Android"
          : /iPhone|iPad/.test(ua)
            ? "iOS"
            : /Mac OS/.test(ua)
              ? "macOS"
              : /Linux/.test(ua)
                ? "Linux"
                : "Unknown OS";
    return browser + " · " + os;
}

export function SessionPanel({ revision }: { revision: number }) {
    const { t: tr } = useLocale();
    const [sessions, setSessions] = useState<ActiveSession[]>();
    const [refresh, setRefresh] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [modal, holder] = Modal.useModal();
    useEffect(() => {
        let active = true;
        authApi
            .sessions()
            .then((result) => {
                if (active) {
                    setSessions(result.data);
                    setError("");
                }
            })
            .catch((e) => {
                if (active) setError(errorMessage(e));
            });
        return () => {
            active = false;
        };
    }, [revision, refresh]);
    async function revoke(id?: string) {
        setBusy(true);
        try {
            if (id) await authApi.revokeSession(id);
            else await authApi.revokeOtherSessions();
            setRefresh((n) => n + 1);
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <Card
            title={tr("Active sessions")}
            extra={
                <Button icon={<ReloadOutlined />} onClick={() => setRefresh((n) => n + 1)}>
                    {tr("Refresh")}
                </Button>
            }
        >
            {holder}
            <Typography.Paragraph type="secondary">
                {tr(
                    "Review active sessions and sign out devices you no longer use. Browser and OS names are approximate.",
                )}
            </Typography.Paragraph>
            {error && <Alert showIcon type="error" title={error} />}
            <List
                loading={!sessions && !error}
                dataSource={sessions ?? []}
                locale={{
                    emptyText: (
                        <Empty
                            description={tr("No active sessions found")}
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                        />
                    ),
                }}
                renderItem={(session) => (
                    <List.Item
                        actions={
                            session.isCurrent
                                ? []
                                : [
                                      <Button
                                          key="revoke"
                                          danger
                                          type="text"
                                          disabled={busy}
                                          onClick={() =>
                                              modal.confirm({
                                                  title: tr("Sign out this session?"),
                                                  okText: tr("Sign out"),
                                                  onOk: () => revoke(session.id),
                                              })
                                          }
                                      >
                                          {tr("Sign out")}
                                      </Button>,
                                  ]
                        }
                    >
                        <List.Item.Meta
                            avatar={
                                <LaptopOutlined
                                    style={{ fontSize: 22, color: "var(--tm-muted)" }}
                                />
                            }
                            title={
                                <Space wrap>
                                    {browserLabel(session.userAgent)}{" "}
                                    {session.isCurrent && (
                                        <Tag color="green">{tr("Current device")}</Tag>
                                    )}
                                </Space>
                            }
                            description={
                                "Signed in " +
                                dayjs(session.createdAt).format(
                                    dayjs.locale() === "vi"
                                        ? "DD/MM/YYYY HH:mm"
                                        : "MMM D, YYYY HH:mm",
                                ) +
                                " · expires " +
                                dayjs(session.expiresAt).format("MMM D, HH:mm") +
                                " · last API activity " +
                                dayjs(session.lastSeenAt).format("MMM D, HH:mm") +
                                (session.ipAddress ? " · IP " + session.ipAddress : "")
                            }
                        />
                    </List.Item>
                )}
            />
            <Button
                danger
                disabled={busy || !sessions?.some((s) => !s.isCurrent)}
                onClick={() =>
                    modal.confirm({
                        title: tr("Sign out all other sessions?"),
                        content: tr("This device will remain signed in."),
                        okText: tr("Sign out others"),
                        onOk: () => revoke(),
                    })
                }
            >
                {tr("Sign out other sessions")}
            </Button>
        </Card>
    );
}
