import {
    AppstoreOutlined,
    BarsOutlined,
    PlusOutlined,
    SearchOutlined,
    FilterOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import { Alert, Button, Empty, Input, Segmented, Select, Spin } from "antd";
import type {
    CreateTicketInput,
    Status,
    Priority,
    TaskWorkspace,
    Ticket,
    UpdateTicketInput,
    WorkspaceMember,
} from "@ticket/shared";
import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { agileApi } from "../agile/AgileApi";
import { NewSpaceButton } from "../spaces/NewSpaceButton";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { TicketCard } from "../tickets/TicketCard";
import { boardStatuses } from "../tickets/TicketStatuses";
import { CreateTicketCard } from "./CreateTicketCard";
import "./Tasks.css";

type Scope = "all" | "assigned" | "created";

export function TicketBoard({
    workspaces,
    workspaceId,
    accountId,
}: {
    workspaces: TaskWorkspace[];
    workspaceId?: string;
    accountId: string;
}) {
    const [snapshot, setData] = useState<{
        tickets: Ticket[];
        members: Record<string, WorkspaceMember[]>;
        workspaces: TaskWorkspace[];
        revision: number;
    } | null>(null);
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    const data =
        snapshot?.workspaces === workspaces && snapshot.revision === reload ? snapshot : null;
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const [view, setView] = useState<"board" | "list">("board");
    const [params, setParams] = useSearchParams();
    const query = params.get("q") ?? "";
    const rawScope = params.get("scope");
    const scope: Scope = rawScope === "assigned" || rawScope === "created" ? rawScope : "all";
    const rawPriority = params.get("priority");
    const priority: Priority | "all" =
        rawPriority === "low" ||
        rawPriority === "normal" ||
        rawPriority === "high" ||
        rawPriority === "urgent"
            ? rawPriority
            : "all";
    const rawSpace = params.get("space");
    const sprintFilter = params.get("sprint") ?? "all";
    const spaceFilter =
        !workspaceId && workspaces.some((space) => space.id === rawSpace) ? rawSpace! : "all";
    const setFilter = (key: string, value: string, fallback: string) =>
        setParams(
            (old) => {
                const next = new URLSearchParams(old);
                if (value && value !== fallback) next.set(key, value);
                else next.delete(key);
                return next;
            },
            { replace: true },
        );
    const setQuery = (value: string) => setFilter("q", value, "");
    const setScope = (value: Scope) => setFilter("scope", value, "all");
    const setPriority = (value: Priority | "all") => setFilter("priority", value, "all");
    const setSpaceFilter = (value: string) => setFilter("space", value, "all");
    const clearFilters = () => setParams(new URLSearchParams(), { replace: true });
    const [creating, setCreating] = useState<Status | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const [over, setOver] = useState<Status | null>(null);
    const writableSpaces = workspaces.filter(
        (space) => space.role !== "viewer" && (!workspaceId || workspaceId === space.id),
    );
    const writable = writableSpaces.length > 0;
    useEffect(() => {
        const controller = new AbortController();
        Promise.all([
            ticketApi.list(workspaceId, controller.signal),
            Promise.all(
                workspaces
                    .filter((space) => !workspaceId || space.id === workspaceId)
                    .map(
                        async (space) =>
                            [
                                space.id,
                                await ticketApi.members(space.id, controller.signal),
                            ] as const,
                    ),
            ),
        ])
            .then(([tickets, members]) => {
                if (!controller.signal.aborted) {
                    setData({
                        tickets,
                        members: Object.fromEntries(members),
                        workspaces,
                        revision: reload,
                    });
                    setError("");
                }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [workspaceId, workspaces, reload]);

    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(ticketError(err));
        } finally {
            pending.current = false;
            setBusy(false);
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
            // The change can also unblock dependent tickets elsewhere on this board.
            const refreshed = await ticketApi.list(workspaceId);
            setData((current) => current && { ...current, tickets: refreshed });
        });
    }

    async function create(input: CreateTicketInput) {
        await run(async () => {
            const saved = await ticketApi.create(input);
            setData((current) => current && { ...current, tickets: [saved, ...current.tickets] });
            setCreating(null);
            if (workspaceId && sprintFilter !== "all" && sprintFilter !== "backlog") {
                // Create first so a closed sprint or network error never discards the new ticket.
                try {
                    const result = await agileApi.move(workspaceId, saved.id, sprintFilter);
                    setData((current) => current && { ...current, tickets: result.tickets });
                    setParams(new URLSearchParams({ sprint: sprintFilter }), { replace: true });
                } catch (err) {
                    clearFilters();
                    throw new Error(
                        "Ticket was created. Could not assign it to the sprint: " +
                            ticketError(err),
                        { cause: err },
                    );
                }
            } else {
                clearFilters();
            }
        });
    }

    const sprintOptions = [
        ...new Map(
            (data?.tickets ?? [])
                .filter((t) => t.sprintId)
                .map((t) => [t.sprintId!, t.sprintName ?? "Sprint"]),
        ).entries(),
    ].map(([value, label]) => ({ value, label }));
    if (
        sprintFilter !== "all" &&
        sprintFilter !== "backlog" &&
        !sprintOptions.some((s) => s.value === sprintFilter)
    )
        sprintOptions.push({ value: sprintFilter, label: "Selected sprint" });
    const tickets = (data?.tickets ?? []).filter(
        (ticket) =>
            (priority === "all" || ticket.priority === priority) &&
            (sprintFilter === "all" ||
                (sprintFilter === "backlog"
                    ? !ticket.sprintId && ticket.status !== "completed"
                    : ticket.sprintId === sprintFilter)) &&
            (spaceFilter === "all" || ticket.workspaceId === spaceFilter) &&
            (scope === "assigned"
                ? ticket.assignees.includes(accountId)
                : scope === "created"
                  ? ticket.createdBy === accountId
                  : true) &&
            (
                ticket.title +
                " " +
                (ticket.description ?? "") +
                " " +
                ticket.workspaceName +
                " " +
                ticket.tags.join(" ")
            )
                .toLowerCase()
                .includes(query.toLowerCase().trim()),
    );
    const filtered =
        scope !== "all" ||
        priority !== "all" ||
        spaceFilter !== "all" ||
        sprintFilter !== "all" ||
        !!query.trim();
    const renderCard = (t: Ticket) => (
        <TicketCard
            key={t.id}
            ticket={t}
            members={data?.members[t.workspaceId] ?? t.assigneeMembers}
            showSpace={!workspaceId}
            detailPath={
                workspaceId ? `/spaces/${workspaceId}/tickets/${t.id}` : `/tasks/tickets/${t.id}`
            }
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
                workspaces={writableSpaces}
                workspaceId={workspaceId}
                membersBySpace={data?.members ?? {}}
                busy={busy}
                onCreate={create}
                onCancel={() => setCreating(null)}
            />
        );
    return (
        <>
            <div className="tasks-controls">
                <div className="tasks-viewbar">
                    <Segmented<"board" | "list">
                        aria-label="View mode"
                        value={view}
                        onChange={setView}
                        options={[
                            { value: "board", label: "Board", icon: <AppstoreOutlined /> },
                            { value: "list", label: "List", icon: <BarsOutlined /> },
                        ]}
                    />
                    <span className="tasks-result-count" role="status">
                        {data
                            ? `${tickets.length} ${tickets.length === 1 ? "ticket" : "tickets"}${filtered ? ` of ${data.tickets.length}` : ""}`
                            : ""}
                    </span>
                    <div className="tasks-toolbar-end">
                        {!workspaceId && (
                            <NewSpaceButton
                                disabled={busy || Boolean(creating)}
                                label={workspaces.length ? "New space" : "Create space"}
                            />
                        )}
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
                <div className="tasks-toolbar">
                    <Input
                        allowClear
                        prefix={<SearchOutlined />}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search tickets"
                        aria-label="Search tickets"
                    />
                    <Select<Scope>
                        aria-label="Task scope"
                        value={scope}
                        onChange={setScope}
                        options={[
                            { value: "all", label: "All tickets" },
                            { value: "assigned", label: "Assigned to me" },
                            { value: "created", label: "Created by me" },
                        ]}
                    />
                    <Select<Priority | "all">
                        virtual={false}
                        aria-label="Filter priority"
                        value={priority}
                        onChange={setPriority}
                        options={[
                            { value: "all", label: "All priorities" },
                            { value: "urgent", label: "Urgent" },
                            { value: "high", label: "High" },
                            { value: "normal", label: "Normal" },
                            { value: "low", label: "Low" },
                        ]}
                    />
                    <Select
                        aria-label="Filter sprint"
                        value={sprintFilter}
                        onChange={(value) => setFilter("sprint", value, "all")}
                        options={[
                            { value: "all", label: "All sprints" },
                            { value: "backlog", label: "Backlog" },
                            ...sprintOptions,
                        ]}
                    />
                    {!workspaceId && (
                        <Select
                            virtual={false}
                            aria-label="Filter space"
                            value={spaceFilter}
                            onChange={setSpaceFilter}
                            options={[
                                { value: "all", label: "All spaces" },
                                ...workspaces.map((space) => ({
                                    value: space.id,
                                    label: space.name,
                                })),
                            ]}
                        />
                    )}
                    {filtered && (
                        <Button type="text" icon={<FilterOutlined />} onClick={clearFilters}>
                            Clear filters
                        </Button>
                    )}
                    <Button
                        type="text"
                        title="Refresh tickets"
                        aria-label="Refresh tickets"
                        icon={<ReloadOutlined />}
                        disabled={busy}
                        onClick={() => setReload((n) => n + 1)}
                    />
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
            {data && !workspaceId && !workspaces.length && !tickets.length ? (
                <Empty
                    className="tasks-empty"
                    description="Create a space to organize your tickets"
                />
            ) : !data ? (
                error ? null : (
                    <Spin className="tasks-loading" />
                )
            ) : view === "board" ? (
                <div
                    className="kanban-board"
                    aria-label={workspaceId ? "Space board" : "Task board"}
                >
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
                                    <span className="kanban-count">{list.length}</span>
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
                                    <div className="kanban-empty">
                                        {filtered ? "No matching tickets" : "No tickets"}
                                    </div>
                                )}
                            </section>
                        );
                    })}
                </div>
            ) : (
                <div className="tasks-list">
                    {!!tickets.length && (
                        <div className="tasks-list-heading" aria-hidden="true">
                            <span>Ticket</span>
                            <span>Description</span>
                            <span>Tags</span>
                            <span>Assignees &amp; details</span>
                            <span>Status</span>
                        </div>
                    )}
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
