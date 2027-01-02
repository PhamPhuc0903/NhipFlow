import { useLocale } from "../../i18n/LocaleContext";
import { FolderOutlined, RightOutlined, TeamOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Modal, Select, Spin, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NewSpaceButton } from "./NewSpaceButton";
import { useWorkspaces } from "./WorkspaceContext";
import { organizationApi, type Organization } from "./OrganizationApi";
import { OrganizationSettings } from "./OrganizationSettings";
import { useLiveRevision } from "../realtime/LiveStore";
import { ticketError } from "../tickets/TicketApi";
import { EmptyState } from "../../components/EmptyState";
import "./Spaces.css";

export default function SpacesPage() {
    const { t: tr } = useLocale();
    const { workspaces, error, reload } = useWorkspaces();
    const navigate = useNavigate();
    const live = useLiveRevision();
    const [organizations, setOrganizations] = useState<Organization[]>([]);
    const [orgError, setOrgError] = useState("");
    const [orgRevision, setOrgRevision] = useState(0);
    const [selection, setSelection] = useState("all");
    const [showSettings, setShowSettings] = useState(false);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [saving, setSaving] = useState(false);
    const [createError, setCreateError] = useState("");
    useEffect(() => {
        const ctl = new AbortController();
        organizationApi
            .list(ctl.signal)
            .then((rows) => {
                if (!ctl.signal.aborted) {
                    setOrganizations(rows);
                    setSelection((current) =>
                        current === "all" ||
                        current === "independent" ||
                        rows.some((o) => o.id === current)
                            ? current
                            : "all",
                    );
                    setOrgError("");
                }
            })
            .catch((e) => {
                if (!ctl.signal.aborted) setOrgError(ticketError(e));
            });
        return () => ctl.abort();
    }, [orgRevision, live]);
    const organization = organizations.find((o) => o.id === selection);
    const visible = workspaces?.filter(
        (s) =>
            selection === "all" ||
            (selection === "independent" ? !s.organizationId : s.organizationId === selection),
    );
    const independent = workspaces?.filter((s) => !s.organizationId) ?? [];
    const canCreate =
        selection === "all" ||
        selection === "independent" ||
        Boolean(organization && organization.role !== "member");
    async function createOrganization() {
        if (!name.trim() || saving) return;
        setSaving(true);
        setCreateError("");
        try {
            const org = await organizationApi.create(name.trim());
            setOrganizations((old) => [...old, org]);
            setSelection(org.id);
            setShowSettings(true);
            setOpen(false);
            setName("");
        } catch (e) {
            setCreateError(ticketError(e));
        } finally {
            setSaving(false);
        }
    }
    return (
        <section className="spaces-page">
            <div className="spaces-heading">
                <div>
                    <h1>{tr("Spaces")}</h1>
                    <Typography.Text type="secondary">
                        {tr("Organize your projects and manage team access.")}
                    </Typography.Text>
                </div>
                {workspaces && canCreate && (
                    <NewSpaceButton
                        organizationId={organization?.id}
                        organizationName={organization?.name}
                        onCreated={(space) => navigate("/spaces/" + space.id)}
                    />
                )}
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {orgError && (
                <Alert
                    type="error"
                    showIcon
                    message={orgError}
                    action={
                        <Button onClick={() => setOrgRevision((n) => n + 1)}>{tr("Retry")}</Button>
                    }
                />
            )}
            <div className="organization-toolbar">
                <div className="organization-picker">
                    <TeamOutlined aria-hidden />
                    <Select
                        aria-label={tr("Filter Spaces by organization")}
                        value={selection}
                        options={[
                            { label: tr("All my Spaces"), value: "all" },
                            { label: tr("Independent Spaces"), value: "independent" },
                            ...organizations.map((o) => ({ value: o.id, label: o.name })),
                        ]}
                        onChange={(value) => {
                            setSelection(value);
                            setShowSettings(false);
                        }}
                    />
                </div>
                {organization && <Tag>{organization.role}</Tag>}
                {organization && (
                    <Button onClick={() => setShowSettings((v) => !v)}>
                        {showSettings ? tr("Hide settings") : tr("Organization settings")}
                    </Button>
                )}
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => {
                        setCreateError("");
                        setOpen(true);
                    }}
                >
                    {tr("New organization")}
                </Button>
            </div>
            {organization && showSettings && (
                <OrganizationSettings
                    key={organization.id}
                    organization={organization}
                    independent={independent}
                    onChanged={(org) =>
                        setOrganizations((old) => old.map((o) => (o.id === org.id ? org : o)))
                    }
                    onRemoved={() => {
                        setOrganizations((old) => old.filter((o) => o.id !== organization.id));
                        setSelection("all");
                        setShowSettings(false);
                    }}
                    onAdopted={reload}
                />
            )}
            {!workspaces ? (
                !error && <Spin />
            ) : visible?.length ? (
                <div className="spaces-grid">
                    {visible.map((space) => (
                        <Link className="space-card" key={space.id} to={"/spaces/" + space.id}>
                            <FolderOutlined className="space-card-icon" aria-hidden />
                            <div className="space-card-info">
                                <strong>{space.name}</strong>
                                <span>
                                    {space.role} ·{" "}
                                    {organizations.find((o) => o.id === space.organizationId)
                                        ?.name ??
                                        (space.organizationId
                                            ? tr("Organization")
                                            : tr("Independent"))}
                                </span>
                            </div>
                            <RightOutlined aria-hidden />
                        </Link>
                    ))}
                </div>
            ) : (
                !error &&
                !orgError && (
                    <EmptyState
                        icon={<FolderOutlined />}
                        title={
                            workspaces.length === 0 && canCreate
                                ? tr("Create your first Space")
                                : tr("No spaces in this view")
                        }
                        description={
                            canCreate
                                ? tr("A Space brings related tickets, notes and people together.")
                                : tr(
                                      "Ask an organization administrator for access, or switch to another organization.",
                                  )
                        }
                        actions={
                            canCreate ? (
                                <NewSpaceButton
                                    type="primary"
                                    label={tr("Create a space")}
                                    organizationId={organization?.id}
                                    organizationName={organization?.name}
                                    onCreated={(space) => navigate("/spaces/" + space.id)}
                                />
                            ) : selection !== "all" ? (
                                <Button onClick={() => setSelection("all")}>
                                    {tr("Show all spaces")}
                                </Button>
                            ) : undefined
                        }
                    />
                )
            )}
            <Modal
                title={tr("Create an organization")}
                open={open}
                onCancel={() => {
                    if (!saving) setOpen(false);
                }}
                onOk={() => void createOrganization()}
                okText={tr("Create")}
                confirmLoading={saving}
                okButtonProps={{ disabled: !name.trim() }}
                cancelButtonProps={{ disabled: saving }}
            >
                {createError && (
                    <Alert type="error" message={createError} className="organization-alert" />
                )}
                <Typography.Paragraph type="secondary">
                    {tr(
                        "Create a team for related Spaces. Organization members need explicit access to each Space.",
                    )}
                </Typography.Paragraph>
                <Input
                    aria-label={tr("New organization name")}
                    placeholder={tr("e.g. Engineering")}
                    value={name}
                    maxLength={120}
                    disabled={saving}
                    onChange={(e) => setName(e.target.value)}
                    onPressEnter={() => void createOrganization()}
                />
            </Modal>
        </section>
    );
}
