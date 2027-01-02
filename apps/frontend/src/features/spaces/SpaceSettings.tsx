import { useLocale } from "../../i18n/LocaleContext";
import { DeleteOutlined, SettingOutlined, TeamOutlined } from "@ant-design/icons";
import {
    Alert,
    Avatar,
    Button,
    Card,
    Input,
    Modal,
    Select,
    Space,
    Spin,
    Tag,
    Typography,
} from "antd";
import type { ManagedMember, TaskWorkspace, WorkspaceRole } from "@ticket/shared";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ticketError } from "../tickets/TicketApi";
import { spaceApi } from "./SpaceApi";
import { useWorkspaces } from "./WorkspaceContext";

type Role = Exclude<WorkspaceRole, "owner">;
const options = [
    { label: "Member", value: "member" },
    { label: "Viewer", value: "viewer" },
    { label: "Admin", value: "admin" },
];
export function SpaceSettings({
    space,
    label = "Members",
    onClose,
}: {
    space: TaskWorkspace;
    label?: string;
    onClose?: () => void;
}) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button aria-label={label} icon={<TeamOutlined />} onClick={() => setOpen(true)}>
                {label}
            </Button>
            {open && (
                <SettingsModal
                    space={space}
                    onClose={() => {
                        setOpen(false);
                        onClose?.();
                    }}
                />
            )}
        </>
    );
}
function SettingsModal({ space, onClose }: { space: TaskWorkspace; onClose: () => void }) {
    const { t: tr } = useLocale();
    const { account } = useAuth(),
        { reload } = useWorkspaces(),
        navigate = useNavigate();
    const manage = space.role === "owner" || space.role === "admin";
    const [rows, setRows] = useState<ManagedMember[] | null>(null),
        [name, setName] = useState(space.name);
    const [handle, setHandle] = useState(""),
        [role, setRole] = useState<Role>("member"),
        [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const [modal, holder] = Modal.useModal();
    useEffect(() => {
        const c = new AbortController();
        spaceApi
            .members(space.id, c.signal)
            .then(setRows)
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space.id]);
    async function run(action: () => Promise<unknown>) {
        setBusy(true);
        setError("");
        try {
            await action();
            reload();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const roles = options
        .filter((o) => space.role === "owner" || o.value !== "admin")
        .map((o) => ({ ...o, label: tr(o.label) }));
    return (
        <Modal
            open
            title={
                <Space>
                    <SettingOutlined /> {space.name} {tr("members")}
                </Space>
            }
            onCancel={onClose}
            footer={<Button onClick={onClose}>{tr("Close")}</Button>}
            width={650}
        >
            {holder}
            {error && <Alert type="error" showIcon title={error} />}
            {manage && (
                <Card size="small" style={{ marginBottom: 16 }} title={tr("Space settings")}>
                    <Space.Compact style={{ width: "100%" }}>
                        <Input
                            aria-label={tr("Space name")}
                            value={name}
                            maxLength={255}
                            onChange={(e) => setName(e.target.value)}
                        />
                        <Button
                            disabled={busy || !name.trim() || name === space.name}
                            onClick={() => void run(() => spaceApi.rename(space.id, name))}
                        >
                            {tr("Rename")}
                        </Button>
                    </Space.Compact>
                    {space.role === "owner" && (
                        <Button
                            danger
                            type="text"
                            style={{ marginTop: 8 }}
                            onClick={() =>
                                modal.confirm({
                                    title: tr("Delete this Space?"),
                                    content: tr(
                                        "Its tickets, notes and memberships will be soft deleted.",
                                    ),
                                    okText: tr("Delete Space"),
                                    okButtonProps: { danger: true },
                                    onOk: () =>
                                        run(async () => {
                                            await spaceApi.remove(space.id);
                                            onClose();
                                            navigate("/spaces");
                                        }),
                                })
                            }
                        >
                            {tr("Delete Space")}
                        </Button>
                    )}
                </Card>
            )}
            {manage && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        void run(async () => {
                            setRows(await spaceApi.add(space.id, handle, role));
                            setHandle("");
                        });
                    }}
                >
                    <Typography.Text strong>{tr("Add registered member")}</Typography.Text>
                    <Space.Compact
                        style={{ display: "flex", margin: "8px 0 16px", flexWrap: "wrap" }}
                    >
                        <Input
                            aria-label={tr("Member username or email")}
                            placeholder={tr("Username or email")}
                            value={handle}
                            onChange={(e) => setHandle(e.target.value)}
                            maxLength={255}
                            style={{ flex: 1, minWidth: 130 }}
                        />
                        <Select<Role>
                            aria-label={tr("Member role")}
                            value={role}
                            options={roles}
                            onChange={setRole}
                            style={{ width: 110 }}
                        />
                        <Button type="primary" htmlType="submit" disabled={busy || !handle.trim()}>
                            {tr("Add member")}
                        </Button>
                    </Space.Compact>
                </form>
            )}
            {!rows && !error && <Spin />}
            {rows?.map((m) => {
                const editable =
                    manage &&
                    m.role !== "owner" &&
                    m.id !== account?.id &&
                    (space.role === "owner" || m.role !== "admin");
                return (
                    <div key={m.id} className="tm-member-row">
                        <Avatar src={m.avatarUrl || undefined}>{m.fullName.charAt(0)}</Avatar>
                        <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                            <strong>{m.fullName}</strong>
                            <div style={{ color: "#64748b", fontSize: 12 }}>@{m.username}</div>
                        </div>
                        {editable ? (
                            <>
                                <Select<Role>
                                    aria-label={"Role of " + m.fullName}
                                    value={m.role as Role}
                                    options={roles}
                                    disabled={busy}
                                    onChange={(value) =>
                                        void run(async () =>
                                            setRows(await spaceApi.role(space.id, m.id, value)),
                                        )
                                    }
                                />
                                <Button
                                    danger
                                    icon={<DeleteOutlined />}
                                    aria-label={"Remove " + m.fullName}
                                    disabled={busy}
                                    onClick={() =>
                                        modal.confirm({
                                            title: "Remove " + m.fullName + "?",
                                            content: tr(
                                                "Their assignments and shares in this Space will be revoked.",
                                            ),
                                            okButtonProps: { danger: true },
                                            onOk: () =>
                                                run(async () =>
                                                    setRows(await spaceApi.kick(space.id, m.id)),
                                                ),
                                        })
                                    }
                                />
                            </>
                        ) : (
                            <Tag>{m.role}</Tag>
                        )}
                    </div>
                );
            })}
        </Modal>
    );
}
