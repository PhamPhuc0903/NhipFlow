import { AppstoreOutlined, BarsOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { Alert, Button, Empty, Input, Modal, Segmented, Select, Spin, theme } from "antd";
import type {
    CreateTicketInput,
    Status,
    TaskWorkspace,
    Ticket,
    UpdateTicketInput,
    WorkspaceMember,
} from "@ticket/shared";
import { useEffect, useState, useRef } from "react";
import { useAuth } from "../auth/AuthContext";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { TicketCard } from "../tickets/TicketCard";
import { boardStatuses } from "../tickets/TicketStatuses";
import { CreateTicketCard } from "./CreateTicketCard";
import "./Tasks.css";

type Scope = "all" | "assigned" | "created";

function Board({
    workspace,
    accountId,
    setLocked,
}: {
    workspace: TaskWorkspace;
    accountId: string;
    setLocked: (value: boolean) => void;
}) {
    const [data, setData] = useState<{ tickets: Ticket[]; members: WorkspaceMember[] } | null>(
        null,
    );
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const [scope, setScope] = useState<Scope>("all");
    const [view, setView] = useState<"board" | "list">("board");
    const [query, setQuery] = useState("");
    const [creating, setCreating] = useState<Status | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const [over, setOver] = useState<Status | null>(null);
    const writable = workspace.role !== "viewer";
    useEffect(() => {
        const controller = new AbortController();
        Promise.all([
            ticketApi.list(workspace.id, controller.signal),
            ticketApi.members(workspace.id, controller.signal),
        ])
            .then(([tickets, members]) => {
                if (!controller.signal.aborted) {
                    setData({ tickets, members });
                    setError("");
                }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [workspace.id, reload]);

    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setLocked(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(ticketError(err));
        } finally {
            pending.current = false;
            setBusy(false);
            setLocked(false);
        }
    }

    function update(ticket: Ticket, patch: UpdateTicketInput) {
        if (patch.status === ticket.status) return;
        void run(async () => {
            const saved = await ticketApi.update(ticket.id, patch);
            setData(
                (current) =>
                    current && {
                        ...current,
                        tickets: current.tickets.map((t) => (t.id === saved.id ? saved : t)),
                    },
            );
        });
    }

    async function create(input: CreateTicketInput) {
        await run(async () => {
            const saved = await ticketApi.create(input);
            setData((current) => current && { ...current, tickets: [saved, ...current.tickets] });
            setCreating(null);
            setScope("all");
            setQuery("");
        });
    }

    const tickets = (data?.tickets ?? []).filter(
        (ticket) =>
            (scope === "assigned"
                ? ticket.assignees.includes(accountId)
                : scope === "created"
                  ? ticket.createdBy === accountId
                  : ticket.createdBy === accountId || ticket.assignees.includes(accountId)) &&
            (ticket.title + " " + (ticket.description ?? ""))
                .toLowerCase()
                .includes(query.toLowerCase().trim()),
    );
    const renderCard = (t: Ticket) => (
        <TicketCard
            key={t.id}
            ticket={t}
            members={data?.members ?? []}
            busy={busy}
            onUpdate={update}
            onDrag={(id) => {
                setDragging(id);
                if (!id) setOver(null);
            }}
        />
    );
    const renderCreate = (status: Status) =>
        creating === status && (
            <CreateTicketCard
                status={status}
                workspaceId={workspace.id}
                members={data?.members ?? []}
                busy={busy}
                onCreate={create}
                onCancel={() => setCreating(null)}
            />
        );
    return (
        <>
            <div className="tasks-toolbar">
                <Select<Scope>
                    aria-label="Task scope"
                    value={scope}
                    onChange={setScope}
                    options={[
                        { value: "all", label: "All my tasks" },
                        { value: "assigned", label: "Assigned to me" },
                        { value: "created", label: "Created by me" },
                    ]}
                />
                <Input
                    allowClear
                    prefix={<SearchOutlined />}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search tickets"
                    aria-label="Search tickets"
                />
                <div className="tasks-toolbar-end">
                    <Segmented<"board" | "list">
                        aria-label="View mode"
                        value={view}
                        onChange={setView}
                        options={[
                            { value: "board", label: "Board", icon: <AppstoreOutlined /> },
                            { value: "list", label: "List", icon: <BarsOutlined /> },
                        ]}
                    />
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        disabled={!writable || !data || busy}
                        onClick={() => setCreating("open")}
                    >
                        New ticket
                    </Button>
                </div>
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button
                            size="small"
                            disabled={busy}
                            onClick={() => setReload((n) => n + 1)}
                        >
                            Retry
                        </Button>
                    }
                />
            )}
            {!data ? (
                error ? null : (
                    <Spin className="tasks-loading" />
                )
            ) : view === "board" ? (
                <div className="kanban-board" aria-label="Task board">
                    {boardStatuses.map(({ value, label, color }) => {
                        const list = tickets.filter((t) => t.status === value);
                        return (
                            <section
                                key={value}
                                aria-label={label}
                                className={`kanban-column ${dragging && over === value ? "is-drop-target" : ""}`}
                                onDragOver={(event) => {
                                    if (dragging && !busy) {
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = "move";
                                        setOver(value);
                                    }
                                }}
                                onDragLeave={(event) => {
                                    if (
                                        !event.currentTarget.contains(
                                            event.relatedTarget as Node | null,
                                        )
                                    )
                                        setOver(null);
                                }}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    const id =
                                        event.dataTransfer.getData("application/x-tm-ticket");
                                    const ticket = tickets.find((t) => t.id === id);
                                    setDragging(null);
                                    setOver(null);
                                    if (ticket?.canMove && !busy) update(ticket, { status: value });
                                }}
                            >
                                <div className="kanban-heading">
                                    <span
                                        className="ticket-status-dot"
                                        style={{ background: color }}
                                    />
                                    <strong>{label}</strong>
                                    <span className="ticket-muted">{list.length}</span>
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<PlusOutlined />}
                                        aria-label={`Add ticket in ${label}`}
                                        disabled={!writable || busy}
                                        onClick={() => setCreating(value)}
                                    />
                                </div>
                                {renderCreate(value)}
                                {list.map(renderCard)}
                                {!list.length && creating !== value && (
                                    <div className="kanban-empty">No tickets</div>
                                )}
                            </section>
                        );
                    })}
                </div>
            ) : (
                <div className="tasks-list">
                    {creating && renderCreate(creating)}
                    {!tickets.length && !creating ? (
                        <Empty description="No tickets match this view" />
                    ) : (
                        tickets.map(renderCard)
                    )}
                </div>
            )}
        </>
    );
}

export default function TasksPage() {
    const { account } = useAuth();
    const { token } = theme.useToken();
    const [workspaces, setWorkspaces] = useState<TaskWorkspace[] | null>(null);
    const storageKey = "tm.tasks.workspace." + (account?.id ?? "");
    const [workspaceId, setWorkspaceId] = useState(() => {
        try {
            return sessionStorage.getItem(storageKey) ?? "";
        } catch {
            return "";
        }
    });
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [saving, setSaving] = useState(false);
    const [locked, setLocked] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        ticketApi
            .workspaces(controller.signal)
            .then((rows) => {
                if (controller.signal.aborted) return;
                setWorkspaces(rows);
                setWorkspaceId((current) =>
                    rows.some((w) => w.id === current) ? current : (rows[0]?.id ?? ""),
                );
                setError("");
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [reload]);
    const workspace = workspaces?.find((w) => w.id === workspaceId);
    useEffect(() => {
        if (!workspace) return;
        try {
            sessionStorage.setItem(storageKey, workspace.id);
        } catch {
            /* Storage is optional. */
        }
    }, [storageKey, workspace]);

    async function createSpace() {
        if (!name.trim() || saving) return;
        setSaving(true);
        setError("");
        try {
            const saved = await ticketApi.createWorkspace(name.trim());
            setWorkspaces((current) => [...(current ?? []), saved]);
            setWorkspaceId(saved.id);
            setOpen(false);
            setName("");
        } catch (err) {
            setError(ticketError(err));
        } finally {
            setSaving(false);
        }
    }
    return (
        <section
            className="tasks-page"
            style={{ background: token.colorBgContainer, color: token.colorText }}
        >
            <div className="tasks-header">
                <h1>My Tasks</h1>
                <div className="tasks-space">
                    <Select
                        aria-label="Space"
                        placeholder="Select a space"
                        value={workspaceId || undefined}
                        options={(workspaces ?? []).map((w) => ({ value: w.id, label: w.name }))}
                        onChange={setWorkspaceId}
                        disabled={locked || !workspaces?.length}
                    />
                    <Button
                        icon={<PlusOutlined />}
                        disabled={locked || !workspaces}
                        onClick={() => setOpen(true)}
                    >
                        New space
                    </Button>
                </div>
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={() => setReload((n) => n + 1)}>
                            Retry
                        </Button>
                    }
                />
            )}
            {!workspaces ? (
                error ? null : (
                    <Spin className="tasks-loading" />
                )
            ) : workspace && account ? (
                <Board
                    key={workspace.id}
                    workspace={workspace}
                    accountId={account.id}
                    setLocked={setLocked}
                />
            ) : (
                <Empty
                    className="tasks-empty"
                    description="Create a space to organize your tickets"
                >
                    <Button type="primary" onClick={() => setOpen(true)}>
                        Create space
                    </Button>
                </Empty>
            )}
            <Modal
                title="Create a space"
                open={open}
                onCancel={() => {
                    if (!saving) setOpen(false);
                }}
                onOk={() => void createSpace()}
                okText="Create"
                confirmLoading={saving}
                okButtonProps={{ disabled: !name.trim() }}
            >
                {error && <Alert type="error" title={error} />}
                <Input
                    aria-label="Space name"
                    placeholder="Space name"
                    maxLength={255}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onPressEnter={() => void createSpace()}
                />
            </Modal>
        </section>
    );
}
