import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Avatar,
    Button,
    Card,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Tag,
    Typography,
} from "antd";
import { TeamOutlined, UserAddOutlined } from "@ant-design/icons";
import type { TaskWorkspace } from "@ticket/shared";
import { ticketError } from "../tickets/TicketApi";
import { GovernancePanel } from "./GovernancePanel";
import { organizationApi, type Organization, type OrganizationMember } from "./OrganizationApi";

export function OrganizationSettings({
    organization,
    independent,
    onChanged,
    onRemoved,
    onAdopted,
}: {
    organization: Organization;
    independent: TaskWorkspace[];
    onChanged: (org: Organization) => void;
    onRemoved: () => void;
    onAdopted: () => void;
}) {
    const { t: tr } = useLocale();
    const [members, setMembers] = useState<OrganizationMember[]>([]);
    const [loadError, setLoadError] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [handle, setHandle] = useState("");
    const [role, setRole] = useState<"member" | "admin">("member");
    const [rename, setRename] = useState(organization.name);
    const [adoptId, setAdoptId] = useState<string>();
    const [refresh, setRefresh] = useState(0);
    const manager = organization.role !== "member";
    const owner = organization.role === "owner";
    const base = organization.id;
    useEffect(() => {
        const ctl = new AbortController();
        organizationApi
            .members(base, ctl.signal)
            .then((data) => {
                if (!ctl.signal.aborted) {
                    setMembers(data);
                    setLoadError("");
                }
            })
            .catch((e) => {
                if (!ctl.signal.aborted) setLoadError(ticketError(e));
            })
            .finally(() => {
                if (!ctl.signal.aborted) setLoading(false);
            });
        return () => ctl.abort();
    }, [base, refresh]);
    async function run(action: () => Promise<void>) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    const roleOptions = [
        { label: tr("Member"), value: "member" as const },
        ...(owner ? [{ label: tr("Admin"), value: "admin" as const }] : []),
    ];
    return (
        <Card
            title={
                <Space>
                    <TeamOutlined /> {tr("Organization settings")}
                </Space>
            }
            className="organization-settings"
        >
            {error && (
                <Alert type="error" showIcon message={error} className="organization-alert" />
            )}
            {manager && (
                <div className="organization-form">
                    <div>
                        <Typography.Text strong>{tr("Organization name")}</Typography.Text>
                        <div className="organization-inline">
                            <Input
                                value={rename}
                                onChange={(e) => setRename(e.target.value)}
                                maxLength={120}
                                aria-label={tr("Organization name")}
                                disabled={busy}
                            />
                            <Button
                                disabled={
                                    busy || !rename.trim() || rename.trim() === organization.name
                                }
                                onClick={() =>
                                    void run(async () =>
                                        onChanged(
                                            await organizationApi.rename(base, rename.trim()),
                                        ),
                                    )
                                }
                            >
                                {tr("Save")}
                            </Button>
                        </div>
                    </div>
                    <div>
                        <Typography.Text strong>{tr("Add registered member")}</Typography.Text>
                        <div className="organization-inline organization-member-form">
                            <Input
                                placeholder={tr("Username or email")}
                                value={handle}
                                onChange={(e) => setHandle(e.target.value)}
                                aria-label={tr("Organization member account")}
                                maxLength={255}
                                disabled={busy}
                            />
                            <Select
                                aria-label={tr("Organization member role")}
                                value={role}
                                options={roleOptions}
                                onChange={setRole}
                                disabled={busy}
                            />
                            <Button
                                type="primary"
                                icon={<UserAddOutlined />}
                                disabled={busy || !handle.trim()}
                                onClick={() =>
                                    void run(async () => {
                                        setMembers(
                                            await organizationApi.add(base, handle.trim(), role),
                                        );
                                        setHandle("");
                                    })
                                }
                            >
                                {tr("Add")}
                            </Button>
                        </div>
                        <Typography.Text type="secondary">
                            {tr(
                                "Members do not automatically gain access to Spaces. Add them in each Space's settings.",
                            )}
                        </Typography.Text>
                    </div>
                </div>
            )}
            <div className="organization-list-title">
                <Typography.Text strong>{tr("Members")}</Typography.Text>
                <Button
                    size="small"
                    disabled={busy}
                    onClick={() => {
                        setLoading(true);
                        setRefresh((n) => n + 1);
                    }}
                >
                    {tr("Refresh")}
                </Button>
            </div>
            {loading ? (
                <Typography.Text type="secondary">{tr("Loading members…")}</Typography.Text>
            ) : loadError ? (
                <Alert type="error" message={loadError} />
            ) : (
                members.map((member) => {
                    const editable =
                        manager && member.role !== "owner" && (owner || member.role !== "admin");
                    return (
                        <div key={member.id} className="organization-member">
                            <Avatar src={member.avatarUrl}>
                                {member.fullName.slice(0, 1).toUpperCase()}
                            </Avatar>
                            <div className="organization-member-name">
                                <Typography.Text strong>{member.fullName}</Typography.Text>
                                <Typography.Text type="secondary">
                                    @{member.username}
                                </Typography.Text>
                            </div>
                            {editable && owner ? (
                                <Select
                                    aria-label={"Role of " + member.username}
                                    size="small"
                                    disabled={busy}
                                    value={member.role}
                                    options={roleOptions}
                                    onChange={(next) =>
                                        void run(async () =>
                                            setMembers(
                                                await organizationApi.role(
                                                    base,
                                                    member.id,
                                                    next === "admin" ? "admin" : "member",
                                                ),
                                            ),
                                        )
                                    }
                                />
                            ) : (
                                <Tag>{member.role}</Tag>
                            )}
                            {editable && (
                                <Popconfirm
                                    title={tr("Remove organization member?")}
                                    description={tr("Remove their Space memberships first.")}
                                    onConfirm={() =>
                                        run(async () =>
                                            setMembers(await organizationApi.kick(base, member.id)),
                                        )
                                    }
                                >
                                    <Button danger size="small" disabled={busy}>
                                        {tr("Remove")}
                                    </Button>
                                </Popconfirm>
                            )}
                        </div>
                    );
                })
            )}
            {manager && (
                <div className="organization-adopt">
                    <Typography.Text strong>
                        {tr("Adopt an existing independent Space")}
                    </Typography.Text>
                    <Typography.Paragraph type="secondary">
                        {tr(
                            "Only a Space owner can adopt it. Add every existing member to this organization first. Adoption is permanent; former members lose access to managed resources.",
                        )}
                    </Typography.Paragraph>
                    <div className="organization-inline">
                        <Select
                            showSearch
                            optionFilterProp="label"
                            aria-label={tr("Independent Space to adopt")}
                            placeholder={tr("Choose a Space")}
                            value={adoptId}
                            options={independent
                                .filter((s) => s.role === "owner")
                                .map((s) => ({ value: s.id, label: s.name }))}
                            onChange={setAdoptId}
                            disabled={busy}
                        />
                        <Button
                            disabled={busy || !adoptId}
                            onClick={() =>
                                Modal.confirm({
                                    title: tr("Adopt this Space?"),
                                    content: tr(
                                        "This permanently attaches the Space to the organization without moving or duplicating its data. Former Space members will no longer see its managed resources.",
                                    ),
                                    okText: tr("Adopt Space"),
                                    onOk: () =>
                                        run(async () => {
                                            if (adoptId) {
                                                await organizationApi.adopt(base, adoptId);
                                                setAdoptId(undefined);
                                                onAdopted();
                                            }
                                        }),
                                })
                            }
                        >
                            {tr("Adopt")}
                        </Button>
                    </div>
                </div>
            )}
            {manager && <GovernancePanel key={base} organizationId={base} />}
            {owner && (
                <div className="organization-adopt">
                    <Popconfirm
                        title={tr("Delete this organization?")}
                        description={tr(
                            "Only organizations with no Spaces, including deleted Spaces, can be deleted.",
                        )}
                        onConfirm={() =>
                            run(async () => {
                                await organizationApi.remove(base);
                                onRemoved();
                            })
                        }
                    >
                        <Button danger disabled={busy}>
                            {tr("Delete empty organization")}
                        </Button>
                    </Popconfirm>
                </div>
            )}
        </Card>
    );
}
