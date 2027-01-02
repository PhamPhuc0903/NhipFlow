import { useLocale } from "../../i18n/LocaleContext";
import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Select,
    Segmented,
    Skeleton,
    Space,
    Table,
    Typography,
} from "antd";
import { PlusOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { Link, useSearchParams } from "react-router-dom";
import {
    INVENTORY_STATES,
    INVENTORY_CRITICALITIES,
    type InventoryKind,
    type InventoryList,
    type InventorySummary,
    type CaseMember,
} from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { useAuth } from "../auth/AuthContext";
import { incidentApi } from "../incidents/IncidentApi";
import { ticketError } from "../tickets/TicketApi";
import { inventoryApi } from "./InventoryApi";
import { InventoryDetail } from "./InventoryDetail";
import { InventoryEditor, Criticality, InventoryStatus } from "./InventoryControls";
import { label } from "./InventoryLabels";
import "./Inventory.css";

function InventoryWorkspace({
    space,
    kind,
    id,
    manager,
    user,
    relatedType,
    relatedId,
    open,
    back,
}: {
    space: string;
    kind: InventoryKind;
    id: string | null;
    manager: boolean;
    user: string;
    relatedType: string | null;
    relatedId: string | null;
    open: (r: InventorySummary) => void;
    back: () => void;
}) {
    const [members, setMembers] = useState<CaseMember[]>([]),
        [memberError, setMemberError] = useState("");
    useEffect(() => {
        const c = new AbortController();
        incidentApi
            .members(space, c.signal)
            .then((r) => {
                if (!c.signal.aborted) {
                    setMembers(r);
                    setMemberError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setMemberError(ticketError(e));
            });
        return () => c.abort();
    }, [space]);
    return (
        <>
            {memberError && (
                <Alert type="warning" showIcon message={"Could not load members: " + memberError} />
            )}
            {id ? (
                <InventoryDetail
                    key={id}
                    space={space}
                    id={id}
                    manager={manager}
                    user={user}
                    members={members}
                    open={open}
                    back={back}
                />
            ) : (
                <InventoryListView
                    key={kind + relatedType + relatedId}
                    space={space}
                    kind={kind}
                    manager={manager}
                    user={user}
                    members={members}
                    relatedType={relatedType}
                    relatedId={relatedId}
                    open={open}
                />
            )}
        </>
    );
}
function InventoryListView({
    space,
    kind,
    manager,
    user,
    members,
    relatedType,
    relatedId,
    open,
}: {
    space: string;
    kind: InventoryKind;
    manager: boolean;
    user: string;
    members: CaseMember[];
    relatedType: string | null;
    relatedId: string | null;
    open: (r: InventorySummary) => void;
}) {
    const { t: tr } = useLocale();
    const [q, setQ] = useState(""),
        [status, setStatus] = useState("all"),
        [criticality, setCriticality] = useState("all"),
        [attention, setAttention] = useState("all"),
        [page, setPage] = useState(1),
        [tick, setTick] = useState(0);
    const [data, setData] = useState<InventoryList | null>(null),
        [error, setError] = useState(""),
        [loading, setLoading] = useState(true),
        [create, setCreate] = useState(false);
    useEffect(() => {
        const c = new AbortController();
        const timer = setTimeout(
            () => {
                setLoading(true);
                const p = new URLSearchParams({
                    kind,
                    page: String(page),
                    q,
                    status,
                    criticality,
                    attention,
                });
                if (relatedType && relatedId) {
                    p.set("relatedType", relatedType);
                    p.set("relatedId", relatedId);
                }
                inventoryApi
                    .list(space, p, c.signal)
                    .then((r) => {
                        if (!c.signal.aborted) {
                            setData(r);
                            setError("");
                        }
                    })
                    .catch((e) => {
                        if (!c.signal.aborted) {
                            setData(null);
                            setError(ticketError(e));
                        }
                    })
                    .finally(() => {
                        if (!c.signal.aborted) setLoading(false);
                    });
            },
            q ? 220 : 0,
        );
        return () => {
            clearTimeout(timer);
            c.abort();
        };
    }, [space, kind, page, q, status, criticality, attention, tick, relatedType, relatedId]);
    return (
        <section className="inv-list">
            {data && (
                <div className="inv-metrics">
                    {[
                        ["Active", data.metrics.active],
                        ["Critical", data.metrics.critical],
                        ["Maintenance due / overdue", data.metrics.maintenanceDue],
                        ...(kind === "asset"
                            ? [["Warranty due within 30d / expired", data.metrics.warrantyExpiring]]
                            : []),
                    ].map(([name, value]) => (
                        <Card size="small" key={name}>
                            <Typography.Text type="secondary">{name}</Typography.Text>
                            <strong>{value}</strong>
                        </Card>
                    ))}
                </div>
            )}
            <Card size="small">
                <div className="inv-toolbar inv-list-toolbar">
                    <Input
                        aria-label={tr("Search inventory")}
                        prefix={<SearchOutlined />}
                        placeholder={tr("Search by name or code…")}
                        value={q}
                        onChange={(e) => {
                            setQ(e.target.value);
                            setPage(1);
                        }}
                        allowClear
                        maxLength={120}
                    />
                    <Select
                        aria-label={tr("Filter status")}
                        value={status}
                        onChange={(v) => {
                            setStatus(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "all", label: tr("All statuses") },
                            ...INVENTORY_STATES.map((v) => ({ value: v, label: label(v) })),
                        ]}
                    />
                    <Select
                        aria-label={tr("Filter criticality")}
                        value={criticality}
                        onChange={(v) => {
                            setCriticality(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "all", label: tr("All criticalities") },
                            ...INVENTORY_CRITICALITIES.map((v) => ({ value: v, label: label(v) })),
                        ]}
                    />
                    <Select
                        aria-label={tr("Filter attention")}
                        value={attention}
                        onChange={(v) => {
                            setAttention(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "all", label: tr("All dates") },
                            { value: "maintenance", label: tr("Maintenance due") },
                            ...(kind === "asset"
                                ? [{ value: "warranty", label: tr("Warranty due / expired") }]
                                : []),
                        ]}
                    />
                    <Button icon={<ReloadOutlined />} onClick={() => setTick((n) => n + 1)}>
                        {tr("Refresh")}
                    </Button>
                    {data?.canCreate && !relatedType && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => setCreate(true)}
                        >
                            {tr("New")} {kind}
                        </Button>
                    )}
                </div>
                {error ? (
                    <Alert
                        type="error"
                        showIcon
                        message={error}
                        action={
                            <Button onClick={() => setTick((n) => n + 1)}>{tr("Retry")}</Button>
                        }
                    />
                ) : (
                    <Table<InventorySummary>
                        rowKey="id"
                        size="middle"
                        loading={loading}
                        dataSource={data?.items ?? []}
                        scroll={{ x: 820 }}
                        pagination={{
                            current: page,
                            pageSize: 25,
                            total: data?.total ?? 0,
                            showSizeChanger: false,
                            onChange: setPage,
                        }}
                        columns={[
                            {
                                title: kind === "asset" ? tr("Asset") : tr("Service"),
                                width: 255,
                                render: (_, r) => (
                                    <button className="inv-record" onClick={() => open(r)}>
                                        <strong>{r.name}</strong>
                                        <small>
                                            {r.code} · {label(r.category)}
                                        </small>
                                    </button>
                                ),
                            },
                            {
                                title: tr("Status"),
                                dataIndex: "status",
                                render: (v) => <InventoryStatus value={v} />,
                            },
                            {
                                title: tr("Criticality"),
                                dataIndex: "criticality",
                                render: (v) => <Criticality value={v} />,
                            },
                            {
                                title: tr("Owner"),
                                dataIndex: "ownerName",
                                render: (v) => v ?? "Unassigned",
                            },
                            {
                                title: tr("Maintenance"),
                                dataIndex: "maintenanceDue",
                                render: (v) => v ?? "—",
                            },
                            ...(kind === "asset"
                                ? [
                                      {
                                          title: tr("Warranty"),
                                          dataIndex: "warrantyUntil",
                                          render: (v: string | null) => v ?? "—",
                                      },
                                  ]
                                : []),
                        ]}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={"No " + kind + "s found"}
                                />
                            ),
                        }}
                    />
                )}
                <Typography.Text type="secondary">
                    Metrics cover the entire Space for this record type; dates use the database
                    calendar.
                </Typography.Text>
            </Card>
            {create && (
                <InventoryEditor
                    space={space}
                    kind={kind}
                    members={members}
                    manager={manager}
                    user={user}
                    close={() => setCreate(false)}
                    saved={(r) => {
                        setCreate(false);
                        open(r);
                    }}
                />
            )}
        </section>
    );
}
export default function InventoryPage() {
    const { t: tr } = useLocale();
    const { workspaces, error, reload } = useWorkspaces(),
        { account } = useAuth();
    const [params, setParams] = useSearchParams();
    const space =
            workspaces?.find((w) => w.id === params.get("space")) ??
            (!params.get("space") ? workspaces?.[0] : undefined),
        kind: InventoryKind = params.get("kind") === "service" ? "service" : "asset",
        id = params.get("item"),
        relatedType = params.get("relatedType"),
        relatedId = params.get("relatedId");
    function navigate(
        nextKind: InventoryKind,
        nextId: string | null,
        nextSpace = space?.id,
        keepFilter = true,
    ) {
        const p = new URLSearchParams({ kind: nextKind });
        if (nextSpace) p.set("space", nextSpace);
        if (nextId) p.set("item", nextId);
        if (keepFilter && relatedType && relatedId) {
            p.set("relatedType", relatedType);
            p.set("relatedId", relatedId);
        }
        setParams(p);
    }
    return (
        <main className="tm-feature-page inventory-page">
            <header className="tm-page-heading">
                <div>
                    <h1>{tr("Asset & service inventory")}</h1>
                    <p className="tm-page-subtitle">
                        {tr("Manage resources, ownership, maintenance and service dependencies.")}
                    </p>
                </div>
                <Select
                    aria-label={tr("Select Space")}
                    className="inv-space"
                    value={space?.id}
                    placeholder={tr("Select Space")}
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    loading={!workspaces}
                    onChange={(v) => navigate(kind, null, v, false)}
                />
            </header>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    message={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {!workspaces && !error ? (
                <Skeleton active />
            ) : space && account ? (
                <>
                    <Space wrap className="inv-navigation">
                        <Segmented<InventoryKind>
                            value={kind}
                            options={[
                                { value: "asset", label: tr("Assets") },
                                { value: "service", label: tr("Services") },
                            ]}
                            onChange={(v) => navigate(v, null)}
                        />
                        <Link to={"/incidents?space=" + space.id}>{tr("Incidents")}</Link>
                    </Space>
                    {relatedType && relatedId && (
                        <Alert
                            className="inv-notice"
                            type="info"
                            message={tr("Showing inventory linked to the selected work record.")}
                            action={
                                <Button onClick={() => navigate(kind, null, space.id, false)}>
                                    {tr("Show all")}
                                </Button>
                            }
                        />
                    )}
                    <InventoryWorkspace
                        key={space.id}
                        space={space.id}
                        kind={kind}
                        id={id}
                        relatedType={relatedType}
                        relatedId={relatedId}
                        manager={space.role === "owner" || space.role === "admin"}
                        user={account.id}
                        open={(r) => navigate(r.kind, r.id)}
                        back={() => navigate(kind, null)}
                    />
                </>
            ) : (
                <Card>
                    <Empty description={tr("Join or select a Space to manage inventory")}>
                        <Link to="/spaces">
                            <Button>{tr("Manage Spaces")}</Button>
                        </Link>
                    </Empty>
                </Card>
            )}
        </main>
    );
}
