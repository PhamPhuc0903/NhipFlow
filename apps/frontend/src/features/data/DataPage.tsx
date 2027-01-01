import { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Card,
    Empty,
    Modal,
    Select,
    Space,
    Spin,
    Table,
    Tabs,
    Tag,
    Typography,
} from "antd";
import { DownloadOutlined, UploadOutlined, ReloadOutlined, UndoOutlined } from "@ant-design/icons";
import type { TaskWorkspace } from "@ticket/shared";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { request, ticketError } from "../tickets/TicketApi";
import "./DataPage.css";

const template =
    'title,description,status,priority,estimateHours,startDate,dueDate,tags\r\nPrepare release,Review requirements,open,normal,2,2027-01-04,2027-01-05,"[""release""]"\r\n';
type Preview = {
    total: number;
    entries: { row: number; title: string; status: string; priority: string }[];
    errors: { row: number; message: string }[];
};
type TrashRow = { id: string; title: string; deletedAt: string };
type AuditRow = {
    id: string;
    action: string;
    actor: string | null;
    target: string | null;
    createdAt: string;
    details: Record<string, string | number>;
};
type Page<T> = { rows: T[]; hasMore: boolean };

function download(name: string, csv: string) {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Transfer({ space }: { space: TaskWorkspace }) {
    const base = "/data/" + space.id;
    const [file, setFile] = useState<{ name: string; csv: string; requestId: string }>();
    const [preview, setPreview] = useState<Preview>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [modal, holder] = Modal.useModal();
    async function choose(selected?: File) {
        setError("");
        setNotice("");
        setPreview(undefined);
        setFile(undefined);
        if (!selected) return;
        if (selected.size > 32768) {
            setError("CSV files must be at most 32 KiB.");
            return;
        }
        setBusy(true);
        try {
            const csv = new TextDecoder("utf-8", { fatal: true }).decode(
                await selected.arrayBuffer(),
            );
            const next = { name: selected.name, csv, requestId: crypto.randomUUID() };
            const result = await request<{ data: Preview }>(base + "/preview", "POST", { csv });
            setFile(next);
            setPreview(result.data);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function exportTickets() {
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const { data } = await request<{ data: { csv: string; count: number } }>(
                base + "/export",
            );
            download("tickets-" + dayjs().format("YYYY-MM-DD") + ".csv", data.csv);
            setNotice("Exported " + data.count + " visible tickets.");
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function commit() {
        if (!file || !preview || preview.errors.length) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const { data } = await request<{ data: { count: number; replayed: boolean } }>(
                base + "/import",
                "POST",
                { csv: file.csv, requestId: file.requestId },
            );
            setNotice(
                data.replayed
                    ? "This batch was already imported."
                    : "Imported " + data.count + " tickets.",
            );
            setPreview(undefined);
            setFile(undefined);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="data-stack">
            {holder}
            {error && <Alert type="error" showIcon title={error} />}
            {notice && (
                <Alert
                    type="success"
                    showIcon
                    title={notice}
                    action={<Link to={"/spaces/" + space.id}>View board</Link>}
                />
            )}
            <div className="data-transfer-grid">
                <Card title="Export tickets">
                    <p>
                        Download the tickets you can view in this Space, including dates, status,
                        priority and tags.
                    </p>
                    <Button icon={<DownloadOutlined />} loading={busy} onClick={exportTickets}>
                        Export CSV
                    </Button>
                </Card>
                <Card title="Import tickets">
                    <p>
                        Use the template to create up to 100 tickets in one batch (32 KiB). Existing
                        tickets are not overwritten.
                    </p>
                    <Space wrap>
                        <Button
                            icon={<DownloadOutlined />}
                            onClick={() => download("ticket-import-template.csv", template)}
                        >
                            Get template
                        </Button>
                        {space.role !== "viewer" && (
                            <label className="data-file-label">
                                <UploadOutlined /> Choose CSV
                                <input
                                    type="file"
                                    aria-label="Choose CSV file"
                                    accept=".csv,text/csv"
                                    disabled={busy}
                                    onChange={(e) => {
                                        void choose(e.currentTarget.files?.[0]);
                                        e.currentTarget.value = "";
                                    }}
                                />
                            </label>
                        )}
                    </Space>
                    {space.role === "viewer" && (
                        <Typography.Text type="secondary">
                            {" "}
                            Viewers cannot import tickets.
                        </Typography.Text>
                    )}
                </Card>
            </div>
            {busy && <Spin />}
            {preview && file && (
                <Card
                    title={file.name}
                    extra={
                        <Tag color={preview.errors.length ? "red" : "green"}>
                            {preview.entries.length}/{preview.total} valid
                        </Tag>
                    }
                >
                    {preview.errors.length > 0 && (
                        <Alert
                            type="warning"
                            showIcon
                            title="Fix these rows and upload again"
                            description={
                                <ul className="data-error-list">
                                    {preview.errors.map((e) => (
                                        <li key={e.row}>
                                            Record {e.row}: {e.message}
                                        </li>
                                    ))}
                                </ul>
                            }
                        />
                    )}
                    <Table
                        rowKey="row"
                        size="small"
                        dataSource={preview.entries}
                        pagination={{ pageSize: 8 }}
                        scroll={{ x: 440 }}
                        columns={[
                            { title: "Record", dataIndex: "row", width: 80 },
                            { title: "Title", dataIndex: "title" },
                            { title: "Status", dataIndex: "status" },
                            { title: "Priority", dataIndex: "priority" },
                        ]}
                    />
                    <Button
                        type="primary"
                        disabled={busy || !!preview.errors.length}
                        onClick={() =>
                            modal.confirm({
                                title: "Import " + preview.total + " tickets?",
                                content: "New tickets will be created in " + space.name + ".",
                                okText: "Import tickets",
                                onOk: commit,
                            })
                        }
                    >
                        Import {preview.total} tickets
                    </Button>
                </Card>
            )}
            <Typography.Text type="secondary">
                CSV is for ticket fields, not a complete database backup. Comments, memberships,
                files, custom fields and permissions are not transferred. Formula-like values are
                escaped for spreadsheet safety.
            </Typography.Text>
        </div>
    );
}

const actionLabels: Record<string, string> = {
    space_created: "Space created",
    space_renamed: "Space renamed",
    space_deleted: "Space deleted",
    member_added: "Member added",
    role_changed: "Role changed",
    member_removed: "Member removed",
    capacity_changed: "Capacity changed",
    organization_adopted: "Space added to organization",
    workflow_published: "Workflow published",
    request_form_created: "Request form created",
    request_form_updated: "Request form updated",
    portal_customer_access: "Customer portal access changed",
    portal_form_publication: "Service publication changed",
    knowledge_published: "Knowledge article published",
    knowledge_archived: "Knowledge article archived",
    portal_article_created: "Help article created",
    portal_article_updated: "Help article updated",
};

function Records({ space, kind }: { space: TaskWorkspace; kind: "trash" | "audit" }) {
    const base = "/data/" + space.id + "/" + kind;
    const isTrash = kind === "trash";
    const allowed = isTrash
        ? space.role !== "viewer"
        : space.role === "owner" || space.role === "admin";
    const [page, setPage] = useState(1);
    const [revision, setRevision] = useState(0);
    const [result, setResult] = useState<Page<TrashRow | AuditRow>>();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [modal, holder] = Modal.useModal();
    useEffect(() => {
        if (!allowed) return;
        const controller = new AbortController();
        request<{ data: Page<TrashRow | AuditRow> }>(
            base + "?page=" + page,
            "GET",
            undefined,
            controller.signal,
        )
            .then((r) => {
                if (!controller.signal.aborted) {
                    setResult(r.data);
                    setError("");
                }
            })
            .catch((e) => {
                if (!controller.signal.aborted) setError(ticketError(e));
            });
        return () => controller.abort();
    }, [allowed, base, page, revision]);
    function refresh() {
        setResult(undefined);
        setRevision((n) => n + 1);
    }
    async function restore(row: TrashRow) {
        setBusy(true);
        try {
            await request(base + "/" + row.id + "/restore", "POST");
            setPage(1);
            refresh();
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    if (!allowed)
        return (
            <Alert
                type="info"
                showIcon
                title={
                    isTrash
                        ? "Only members with write access can recover their tickets."
                        : "Only Space owners and admins can view the management audit log."
                }
            />
        );
    return (
        <Card
            title={isTrash ? "Deleted by you" : "Workspace management history"}
            extra={
                <Button icon={<ReloadOutlined />} onClick={refresh}>
                    Refresh
                </Button>
            }
        >
            {holder}
            <p className="data-caption">
                {isTrash
                    ? "Restore tickets you created. Removed members and old notifications will not regain access or reappear."
                    : "Records Space settings, member changes and capacity changes from this upgrade onward. Private ticket content is not included."}
            </p>
            {error && <Alert type="error" showIcon title={error} />}
            {!result && !error ? (
                <Spin />
            ) : isTrash ? (
                <Table<TrashRow>
                    rowKey="id"
                    size="middle"
                    dataSource={(result?.rows ?? []) as TrashRow[]}
                    scroll={{ x: 480 }}
                    pagination={false}
                    locale={{
                        emptyText: (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="No tickets in your Trash"
                            />
                        ),
                    }}
                    columns={[
                        { title: "Ticket", dataIndex: "title" },
                        {
                            title: "Deleted",
                            dataIndex: "deletedAt",
                            render: (v) => dayjs(v).format("MMM D, YYYY HH:mm"),
                        },
                        {
                            title: "",
                            key: "action",
                            width: 120,
                            render: (_, row) => (
                                <Button
                                    icon={<UndoOutlined />}
                                    disabled={busy}
                                    onClick={() =>
                                        modal.confirm({
                                            title: "Restore this ticket?",
                                            content: row.title,
                                            okText: "Restore",
                                            onOk: () => restore(row),
                                        })
                                    }
                                >
                                    Restore
                                </Button>
                            ),
                        },
                    ]}
                />
            ) : (
                <Table<AuditRow>
                    rowKey="id"
                    dataSource={(result?.rows ?? []) as AuditRow[]}
                    pagination={false}
                    scroll={{ x: 660 }}
                    size="middle"
                    columns={[
                        {
                            title: "When",
                            dataIndex: "createdAt",
                            render: (v) => dayjs(v).format("MMM D, YYYY HH:mm"),
                        },
                        {
                            title: "Action",
                            dataIndex: "action",
                            render: (v) => actionLabels[v] ?? v,
                        },
                        {
                            title: "Actor",
                            dataIndex: "actor",
                            render: (v) => v ?? "Deleted account",
                        },
                        { title: "Member", dataIndex: "target", render: (v) => v ?? "—" },
                        {
                            title: "Details",
                            dataIndex: "details",
                            render: (v: AuditRow["details"]) =>
                                Object.entries(v)
                                    .map(([k, val]) => k + ": " + val)
                                    .join(" · ") || "—",
                        },
                    ]}
                />
            )}
            <div className="data-pagination">
                <Button
                    disabled={page === 1}
                    onClick={() => {
                        setResult(undefined);
                        setPage((n) => n - 1);
                    }}
                >
                    Previous
                </Button>
                <Typography.Text>Page {page}</Typography.Text>
                <Button
                    disabled={!result?.hasMore}
                    onClick={() => {
                        setResult(undefined);
                        setPage((n) => n + 1);
                    }}
                >
                    Next
                </Button>
            </div>
        </Card>
    );
}

export default function DataPage() {
    const { workspaces, error } = useWorkspaces();
    const [spaceId, setSpace] = useState("");
    const [tab, setTab] = useState("transfer");
    const space = workspaces?.find((w) => w.id === spaceId) ?? workspaces?.[0];
    return (
        <section className="data-page">
            <div className="tm-page-heading">
                <div>
                    <h1>Data management</h1>
                    <p className="tm-page-subtitle">
                        Move ticket data, recover deleted work and review changes.
                    </p>
                </div>
                <Select
                    aria-label="Select Space"
                    className="data-space-select"
                    value={space?.id}
                    placeholder="Select Space"
                    options={workspaces?.map((w) => ({ value: w.id, label: w.name }))}
                    onChange={setSpace}
                />
            </div>
            {error && <Alert type="error" showIcon title={error} />}
            {!workspaces && !error ? (
                <Spin />
            ) : !space ? (
                <Empty description="Create or join a Space first">
                    <Link to="/spaces">Go to Spaces</Link>
                </Empty>
            ) : (
                <>
                    <Tabs
                        activeKey={tab}
                        onChange={setTab}
                        items={[
                            { key: "transfer", label: "Import & export" },
                            { key: "trash", label: "Trash" },
                            { key: "audit", label: "Audit log" },
                        ]}
                    />
                    {tab === "transfer" ? (
                        <Transfer key={space.id} space={space} />
                    ) : (
                        <Records
                            key={space.id + tab}
                            space={space}
                            kind={tab === "trash" ? "trash" : "audit"}
                        />
                    )}
                </>
            )}
        </section>
    );
}
