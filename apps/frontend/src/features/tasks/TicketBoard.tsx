import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { CustomFieldFilter, type MatchResult } from "../fields/CustomFieldFilter";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    AppstoreOutlined,
    FolderOutlined,
    BarsOutlined,
    PlusOutlined,
    SearchOutlined,
    FilterOutlined,
    ReloadOutlined,
    CheckSquareOutlined,
    SlidersOutlined,
    CloseOutlined,
} from "@ant-design/icons";
import { Alert, Button, Input, Segmented, Select, Spin } from "antd";
import type {
    BulkTicketResult,
    CreateTicketInput,
    Priority,
    TaskWorkspace,
    Ticket,
    UpdateTicketInput,
    WorkspaceMember,
    SpaceWorkflow,
    WorkflowStage,
} from "@ticket/shared";
import {
    DEFAULT_SPACE_WORKFLOW,
    allowsMove,
    filterTicketView,
    normalizeViewQuery,
} from "@ticket/shared";
import dayjs from "dayjs";
import { SavedViews } from "./SavedViews";
import { BulkToolbar } from "./BulkToolbar";
import { useEffect, useState, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { agileApi } from "../agile/AgileApi";
import { NewSpaceButton } from "../spaces/NewSpaceButton";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { TicketCard } from "../tickets/TicketCard";
import { boardStatuses, getStatusColor } from "../tickets/TicketStatuses";
import { spaceWorkflowApi } from "../spaceWorkflows/SpaceWorkflowApi";
import { TicketTable, type TicketSelection } from "./TicketTable";
import { activeViewFilters, boardDropStage } from "./WorkspaceView";
import { CreateTicketCard } from "./CreateTicketCard";
import { EmptyState } from "../../components/EmptyState";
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
    const { t: tr } = useLocale();
    const [snapshot, setData] = useState<{
        tickets: Ticket[];
        members: Record<string, WorkspaceMember[]>;
        workflows: Record<string, SpaceWorkflow>;
        workspaces: TaskWorkspace[];
        revision: number;
    } | null>(null);
    const [error, setError] = useState("");
    const [reload, setReload] = useState(0);
    const data =
        snapshot?.workspaces === workspaces && snapshot.revision === reload ? snapshot : null;
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const [rawParams, setParams] = useSearchParams();
    const params = new URLSearchParams(normalizeViewQuery(rawParams.toString()));
    // Keep the text draft local so a router navigation cannot drop fast keystrokes.
    // Commit it to the shareable URL on Enter or blur.
    const urlQuery = (rawParams.get("q") ?? "").slice(0, 200);
    const [searchDraft, setSearchDraft] = useState({ source: urlQuery, value: urlQuery });
    if (searchDraft.source !== urlQuery) setSearchDraft({ source: urlQuery, value: urlQuery });
    const query = searchDraft.source === urlQuery ? searchDraft.value : urlQuery;
    if (query.trim()) params.set("q", query);
    else params.delete("q");
    const view = params.get("view") === "list" ? "list" : "board";
    const [advanced, setAdvanced] = useState<boolean | null>(null);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const [selecting, setSelecting] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    const [bulkResult, setBulkResult] = useState<BulkTicketResult | null>(null);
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
    const spaceFilter = !workspaceId ? (rawSpace ?? "all") : "all";
    const statusFilter = params.get("status") ?? "all";
    const [stageFilter, setStageFilter] = useState("all");
    const dueFilter = params.get("due") ?? "all";
    const assigneeFilter = params.get("assignee") ?? "all";
    const blockedFilter = params.get("blocked") ?? "all";
    const sort = params.get("sort") ?? "newest";
    const advancedCount =
        [assigneeFilter, blockedFilter].filter((v) => v !== "all").length +
        Number(sort !== "newest");
    const showAdvanced = advanced ?? advancedCount > 0;
    const setFilter = (key: string, value: string, fallback: string) => {
        setSelected([]);
        setBulkResult(null);
        setParams(
            (old) => {
                const next = new URLSearchParams(old);
                if (query) next.set("q", query);
                else next.delete("q");
                if (value && value !== fallback) next.set(key, value);
                else next.delete(key);
                return next;
            },
            { replace: true },
        );
    };
    const setQuery = (value: string) => {
        setSearchDraft({ source: urlQuery, value });
        setSelected([]);
        setBulkResult(null);
    };
    const commitQuery = () => {
        if (query !== urlQuery) setFilter("q", query, "");
    };
    const setScope = (value: Scope) => setFilter("scope", value, "all");
    const setPriority = (value: Priority | "all") => setFilter("priority", value, "all");
    const setSpaceFilter = (value: string) => {
        setFieldMatches(null);
        setFilter("space", value, "all");
    };
    const [fieldMatches, setFieldMatches] = useState<MatchResult | null>(null);
    const [fieldReset, setFieldReset] = useState(0);
    const fieldSpace = workspaceId ?? (spaceFilter === "all" ? undefined : spaceFilter);
    if (fieldMatches && fieldMatches.space !== fieldSpace) setFieldMatches(null);
    const clearFilters = (keepSpace?: string) => {
        setFieldMatches(null);
        setStageFilter("all");
        setFieldReset((n) => n + 1);
        setSearchDraft({ source: urlQuery, value: "" });
        setSelected([]);
        setBulkResult(null);
        setParams(
            new URLSearchParams({
                ...(view === "list" ? { view: "list" } : {}),
                ...(!workspaceId && keepSpace ? { space: keepSpace } : {}),
            }),
            { replace: true },
        );
    };
    const [creating, setCreating] = useState<string | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const [over, setOver] = useState<string | null>(null);
    const writableSpaces = workspaces.filter(
        (space) => space.role !== "viewer" && (!workspaceId || workspaceId === space.id),
    );
    const writable = writableSpaces.length > 0;
    const live = useLiveRevision();
    useEffect(() => {
        if (busy) return;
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
                                await spaceWorkflowApi.get(space.id, controller.signal),
                            ] as const,
                    ),
            ),
        ])
            .then(([tickets, members]) => {
                if (!controller.signal.aborted) {
                    setData({
                        tickets,
                        members: Object.fromEntries(members.map(([id, rows]) => [id, rows])),
                        workflows: Object.fromEntries(
                            members.map(([id, , workflow]) => [id, workflow]),
                        ),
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
    }, [workspaceId, workspaces, reload, live, busy]);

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
        if (
            (patch.status && patch.status === ticket.status) ||
            (patch.stageId && patch.stageId === ticket.stageId)
        )
            return;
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
                    setSearchDraft({ source: urlQuery, value: "" });
                    setParams(
                        new URLSearchParams({
                            sprint: sprintFilter,
                            ...(view === "list" ? { view: "list" } : {}),
                        }),
                        { replace: true },
                    );
                } catch (err) {
                    clearFilters();
                    throw new Error(
                        "Ticket was created. Could not assign it to the sprint: " +
                            ticketError(err),
                        { cause: err },
                    );
                }
            } else {
                clearFilters(saved.workspaceId === spaceFilter ? spaceFilter : undefined);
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
    const tickets = filterTicketView(
        (data?.tickets ?? []).filter(
            (t) =>
                (stageFilter === "all" || t.stageId === stageFilter) &&
                (!fieldMatches ||
                    fieldMatches.space !== fieldSpace ||
                    fieldMatches.ids.includes(t.id)),
        ),
        params.toString(),
        accountId,
        dayjs().format("YYYY-MM-DD"),
        workspaceId,
    );
    const filtered =
        stageFilter !== "all" ||
        (fieldMatches?.space === fieldSpace && !!fieldMatches) ||
        [...params.keys()].some((key) => key !== "view" && key !== "sort");
    const assigneeOptions = [
        ...new Map(
            Object.values(data?.members ?? {})
                .flat()
                .map((m) => [m.id, { label: m.fullName, value: m.id }]),
        ).values(),
    ].sort((a, b) => a.label.localeCompare(b.label));
    if (
        assigneeFilter !== "all" &&
        assigneeFilter !== "unassigned" &&
        !assigneeOptions.some((o) => o.value === assigneeFilter)
    )
        assigneeOptions.push({ value: assigneeFilter, label: "Unavailable member" });
    const spaceOptions = workspaces.map((space) => ({ value: space.id, label: space.name }));
    if (spaceFilter !== "all" && !spaceOptions.some((o) => o.value === spaceFilter))
        spaceOptions.push({ value: spaceFilter, label: "Unavailable space" });
    async function applyBulk(ids: string[], patch: UpdateTicketInput) {
        await run(async () => {
            const result = await ticketApi.bulk(ids, patch);
            setBulkResult(result);
            const successful = new Map(result.succeeded.map((t) => [t.id, t]));
            setData(
                (current) =>
                    current && {
                        ...current,
                        tickets: current.tickets.map((t) => successful.get(t.id) ?? t),
                    },
            );
            setSelected(result.failed.map((f) => f.id));
            const refreshed = await ticketApi.list(workspaceId);
            setData((current) => current && { ...current, tickets: refreshed });
        });
    }
    const workflow = workspaceId ? data?.workflows[workspaceId] : undefined;
    // A global board remains grouped by category across heterogeneous Space workflows.
    const boardStages = workflow?.stages ?? DEFAULT_SPACE_WORKFLOW.stages;
    const stageKey = (stage: WorkflowStage) => (workflow ? stage.id : stage.category);
    const columnRefs = useRef<Record<string, HTMLElement | null>>({});
    const detailPath = (t: Ticket) =>
        workspaceId ? `/spaces/${workspaceId}/tickets/${t.id}` : `/tasks/tickets/${t.id}`;
    const selectionFor = (t: Ticket): TicketSelection | undefined =>
        selecting
            ? {
                  checked: selected.includes(t.id),
                  disabled:
                      (!t.canMove && !t.canEdit) ||
                      (!selected.includes(t.id) && selected.length >= 100),
                  toggle: (checked) =>
                      setSelected((ids) =>
                          checked
                              ? [...new Set([...ids, t.id])].slice(0, 100)
                              : ids.filter((id) => id !== t.id),
                      ),
              }
            : undefined;
    const chips = activeViewFilters(params, {
        q: { name: tr("Search") },
        scope: {
            name: tr("Scope"),
            values: [
                { value: "assigned", label: tr("Assigned to me") },
                { value: "created", label: tr("Created by me") },
            ],
        },
        priority: {
            name: tr("Priority"),
            values: [
                { value: "low", label: tr("Low") },
                { value: "normal", label: tr("Normal") },
                { value: "high", label: tr("High") },
                { value: "urgent", label: tr("Urgent") },
            ],
        },
        status: {
            name: tr("Status"),
            values: [
                { value: "active", label: tr("Active") },
                ...boardStatuses.map((s) => ({ value: s.value, label: tr(s.label) })),
            ],
        },
        due: {
            name: tr("Deadline"),
            values: [
                { value: "overdue", label: tr("Overdue") },
                { value: "today", label: tr("Today") },
                { value: "next7", label: tr("Next 7 days") },
                { value: "none", label: tr("No due date") },
            ],
        },
        sprint: {
            name: tr("Sprint"),
            values: [{ value: "backlog", label: tr("Backlog") }, ...sprintOptions],
        },
        ...(!workspaceId ? { space: { name: tr("Space"), values: spaceOptions } } : {}),
        assignee: {
            name: tr("Assignee"),
            values: [{ value: "unassigned", label: tr("Unassigned") }, ...assigneeOptions],
        },
        blocked: {
            name: tr("Dependency"),
            values: [
                { value: "yes", label: tr("Blocked") },
                { value: "no", label: tr("Not blocked") },
            ],
        },
        sort: {
            name: tr("Sort"),
            values: [
                { value: "oldest", label: tr("Oldest first") },
                { value: "due", label: tr("Deadline first") },
                { value: "priority", label: tr("Priority first") },
                { value: "title", label: tr("Title A–Z") },
            ],
        },
    });
    const renderCard = (t: Ticket) => (
        <TicketCard
            key={t.id}
            ticket={t}
            workflow={data?.workflows[t.workspaceId]}
            members={data?.members[t.workspaceId] ?? t.assigneeMembers}
            showSpace={!workspaceId}
            detailPath={detailPath(t)}
            busy={busy}
            selection={selectionFor(t)}
            onUpdate={update}
            onDrag={(id) => {
                setDragging(id);
                if (!id) setOver(null);
            }}
        />
    );
    const renderCreate = (stage: WorkflowStage) =>
        creating === stageKey(stage) && (
            <CreateTicketCard
                status={stage.category}
                stage={workflow ? stage : undefined}
                workspaces={writableSpaces}
                workspaceId={workspaceId}
                preferredSpaceId={spaceFilter}
                membersBySpace={data?.members ?? {}}
                busy={busy}
                onCreate={create}
                onCancel={() => setCreating(null)}
            />
        );
    if (data && !error && !workspaceId && !workspaces.length && !data.tickets.length) {
        return (
            <EmptyState
                icon={<FolderOutlined />}
                title={tr("Create a Space to start tracking work")}
                description={tr(
                    "Organize tickets by project, manage members and track progress in your first Space.",
                )}
                actions={<NewSpaceButton type="primary" label={tr("Create a space")} />}
            />
        );
    }
    return (
        <>
            <div
                className={"tasks-controls" + (mobileFiltersOpen ? "" : " tasks-filters-collapsed")}
            >
                <div className="tasks-viewbar">
                    <Segmented<"board" | "list">
                        aria-label={tr("View mode")}
                        value={view}
                        onChange={(v) => setFilter("view", v, "board")}
                        options={[
                            { value: "board", label: tr("Board"), icon: <AppstoreOutlined /> },
                            { value: "list", label: tr("List"), icon: <BarsOutlined /> },
                        ]}
                    />
                    <span className="tasks-result-count" role="status">
                        {data
                            ? tr(
                                  filtered
                                      ? tickets.length === 1
                                          ? "{count} ticket of {total}"
                                          : "{count} tickets of {total}"
                                      : tickets.length === 1
                                        ? "{count} ticket"
                                        : "{count} tickets",
                                  { count: tickets.length, total: data.tickets.length },
                              )
                            : ""}
                    </span>
                    <div className="tasks-toolbar-end">
                        {!workspaceId && (
                            <NewSpaceButton
                                disabled={busy || Boolean(creating)}
                                label={workspaces.length ? tr("New space") : tr("Create space")}
                            />
                        )}
                        <Button
                            icon={<CheckSquareOutlined />}
                            type={selecting ? "primary" : "default"}
                            disabled={!data || busy}
                            onClick={() => {
                                setSelecting((v) => !v);
                                setSelected([]);
                                setBulkResult(null);
                            }}
                        >
                            {selecting ? tr("Exit selection") : tr("Select tickets")}
                        </Button>
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            disabled={!writable || !data || busy}
                            onClick={() => {
                                const stage = boardStages.find((s) => s.category === "open");
                                if (stage) setCreating(stageKey(stage));
                            }}
                        >
                            {tr("New ticket")}
                        </Button>
                    </div>
                </div>
                <div className="tasks-toolbar">
                    <Input
                        allowClear
                        prefix={<SearchOutlined />}
                        value={query}
                        maxLength={200}
                        onChange={(event) => setQuery(event.target.value)}
                        onBlur={commitQuery}
                        onPressEnter={commitQuery}
                        placeholder={tr("Search tickets")}
                        aria-label={tr("Search tickets")}
                    />
                    <Button
                        className="tasks-mobile-filter-toggle"
                        icon={<SlidersOutlined />}
                        aria-expanded={mobileFiltersOpen}
                        aria-controls="tasks-filter-options tasks-custom-filter tasks-advanced-options tasks-saved-views"
                        onClick={() => setMobileFiltersOpen((open) => !open)}
                    >
                        {tr("Filters")}
                        {chips.length +
                            Number(stageFilter !== "all") +
                            Number(Boolean(fieldMatches)) >
                        0
                            ? " (" +
                              (chips.length +
                                  Number(stageFilter !== "all") +
                                  Number(Boolean(fieldMatches))) +
                              ")"
                            : ""}
                    </Button>
                    <div id="tasks-filter-options" className="tasks-filter-options">
                        <Select<Scope>
                            aria-label={tr("Task scope")}
                            value={scope}
                            onChange={setScope}
                            options={[
                                { value: "all", label: tr("All tickets") },
                                { value: "assigned", label: tr("Assigned to me") },
                                { value: "created", label: tr("Created by me") },
                            ]}
                        />
                        <Select<Priority | "all">
                            virtual={false}
                            aria-label={tr("Filter priority")}
                            value={priority}
                            onChange={setPriority}
                            options={[
                                { value: "all", label: tr("All priorities") },
                                { value: "urgent", label: tr("Urgent") },
                                { value: "high", label: tr("High") },
                                { value: "normal", label: tr("Normal") },
                                { value: "low", label: tr("Low") },
                            ]}
                        />
                        <Select
                            aria-label={tr("Filter status")}
                            value={statusFilter}
                            onChange={(v) => setFilter("status", v, "all")}
                            options={[
                                { value: "all", label: tr("All status categories") },
                                { value: "active", label: tr("Not completed") },
                                ...boardStatuses.map((s) => ({
                                    value: s.value,
                                    label: tr(s.label),
                                })),
                            ]}
                        />
                        {workflow && workflow.revision > 0 && (
                            <Select
                                aria-label={tr("Filter workflow stage")}
                                value={stageFilter}
                                onChange={(v) => {
                                    setStageFilter(v);
                                    setSelected([]);
                                    setBulkResult(null);
                                }}
                                options={[
                                    { value: "all", label: tr("All stages") },
                                    ...workflow.stages.map((s) => ({
                                        value: s.id,
                                        label: displayStage(s, tr),
                                    })),
                                    ...(stageFilter !== "all" &&
                                    !workflow.stages.some((s) => s.id === stageFilter)
                                        ? [{ value: stageFilter, label: tr("Removed stage") }]
                                        : []),
                                ]}
                            />
                        )}
                        <Select
                            aria-label={tr("Filter deadline")}
                            value={dueFilter}
                            onChange={(v) => setFilter("due", v, "all")}
                            options={[
                                { value: "all", label: tr("All deadlines") },
                                { value: "overdue", label: tr("Overdue") },
                                { value: "today", label: tr("Due today") },
                                { value: "next7", label: tr("Due within 7 days") },
                                { value: "none", label: tr("No due date") },
                            ]}
                        />
                        <Select
                            aria-label={tr("Filter sprint")}
                            value={sprintFilter}
                            onChange={(value) => setFilter("sprint", value, "all")}
                            options={[
                                { value: "all", label: tr("All sprints") },
                                { value: "backlog", label: tr("Backlog") },
                                ...sprintOptions,
                            ]}
                        />
                        {!workspaceId && (
                            <Select
                                virtual={false}
                                aria-label={tr("Filter space")}
                                value={spaceFilter}
                                onChange={setSpaceFilter}
                                options={[
                                    { value: "all", label: tr("All spaces") },
                                    ...spaceOptions,
                                ]}
                            />
                        )}
                        <Button
                            icon={<SlidersOutlined />}
                            type={showAdvanced || advancedCount ? "primary" : "default"}
                            aria-expanded={showAdvanced}
                            aria-controls="tasks-advanced-options"
                            onClick={() => setAdvanced(!showAdvanced)}
                        >
                            {tr("More filters")}
                            {advancedCount ? " (" + advancedCount + ")" : ""}
                        </Button>
                        {(filtered || sort !== "newest") && (
                            <Button
                                type="text"
                                icon={<FilterOutlined />}
                                onClick={() => clearFilters()}
                            >
                                {tr("Clear filters")}
                            </Button>
                        )}
                    </div>
                    <Button
                        type="text"
                        title={tr("Refresh tickets")}
                        aria-label={tr("Refresh tickets")}
                        icon={<ReloadOutlined />}
                        disabled={busy}
                        onClick={() => setReload((n) => n + 1)}
                    />
                </div>
                <div id="tasks-advanced-options" className="tasks-advanced-options">
                    {showAdvanced && (
                        <div className="tasks-toolbar tasks-advanced">
                            <Select
                                aria-label={tr("Filter assignee")}
                                showSearch
                                optionFilterProp="label"
                                value={assigneeFilter}
                                onChange={(v) => setFilter("assignee", v, "all")}
                                options={[
                                    { value: "all", label: tr("All assignees") },
                                    { value: "unassigned", label: tr("Unassigned") },
                                    ...assigneeOptions,
                                ]}
                            />
                            <Select
                                aria-label={tr("Filter blocked")}
                                value={blockedFilter}
                                onChange={(v) => setFilter("blocked", v, "all")}
                                options={[
                                    { value: "all", label: tr("All dependencies") },
                                    { value: "yes", label: tr("Blocked") },
                                    { value: "no", label: tr("Not blocked") },
                                ]}
                            />
                            <Select
                                aria-label={tr("Sort tickets")}
                                value={sort}
                                onChange={(v) => setFilter("sort", v, "newest")}
                                options={[
                                    { value: "newest", label: tr("Newest first") },
                                    { value: "oldest", label: tr("Oldest first") },
                                    { value: "due", label: tr("Deadline first") },
                                    { value: "priority", label: tr("Priority first") },
                                    { value: "title", label: tr("Title A–Z") },
                                ]}
                            />
                        </div>
                    )}
                </div>
                <div id="tasks-custom-filter" className="tasks-custom-filter">
                    {fieldSpace && workspaces.some((s) => s.id === fieldSpace) && (
                        <CustomFieldFilter
                            key={fieldSpace + "/" + fieldReset}
                            space={fieldSpace}
                            onMatches={setFieldMatches}
                        />
                    )}
                </div>
                {(chips.length > 0 || stageFilter !== "all" || fieldMatches) && (
                    <div className="tasks-active-filters" aria-label={tr("Applied filters")}>
                        {chips.map(({ key, label }) => (
                            <Button
                                key={key}
                                size="small"
                                className="task-filter-chip"
                                icon={<CloseOutlined />}
                                iconPosition="end"
                                aria-label={tr("Remove {name}", { name: label })}
                                title={label}
                                onClick={() => {
                                    if (key === "q") {
                                        setQuery("");
                                        setFilter("q", "", "");
                                    } else if (key === "space") setSpaceFilter("all");
                                    else
                                        setFilter(
                                            key,
                                            key === "sort" ? "newest" : "all",
                                            key === "sort" ? "newest" : "all",
                                        );
                                }}
                            >
                                {label}
                            </Button>
                        ))}
                        {stageFilter !== "all" && (
                            <Button
                                size="small"
                                className="task-filter-chip"
                                icon={<CloseOutlined />}
                                iconPosition="end"
                                aria-label={tr("Remove stage filter")}
                                onClick={() => {
                                    setStageFilter("all");
                                    setSelected([]);
                                    setBulkResult(null);
                                }}
                            >
                                {tr("Stage:")}{" "}
                                {workflow?.stages.find((s) => s.id === stageFilter)
                                    ? displayStage(
                                          workflow.stages.find((s) => s.id === stageFilter),
                                          tr,
                                      )
                                    : tr("Unavailable")}
                            </Button>
                        )}
                        {fieldMatches && (
                            <Button
                                size="small"
                                className="task-filter-chip"
                                icon={<CloseOutlined />}
                                iconPosition="end"
                                onClick={() => {
                                    setFieldMatches(null);
                                    setFieldReset((n) => n + 1);
                                    setSelected([]);
                                    setBulkResult(null);
                                }}
                            >
                                {tr("Custom fields")}
                            </Button>
                        )}
                    </div>
                )}
                <div id="tasks-saved-views" className="tasks-saved-views">
                    <SavedViews
                        key={workspaceId ?? "global"}
                        workspaceId={workspaceId}
                        query={params.toString()}
                        disabled={busy}
                        onApply={(query) => {
                            setSearchDraft({
                                source: urlQuery,
                                value: new URLSearchParams(query).get("q") ?? "",
                            });
                            setParams(new URLSearchParams(query), { replace: true });
                            setAdvanced(null);
                            setStageFilter("all");
                            setFieldMatches(null);
                            setFieldReset((n) => n + 1);
                            setSelected([]);
                            setBulkResult(null);
                        }}
                    />
                </div>
            </div>
            {selecting && data && (
                <BulkToolbar
                    tickets={tickets}
                    selected={selected}
                    setSelected={(ids) => {
                        setSelected(ids);
                        setBulkResult(null);
                    }}
                    busy={busy}
                    onApply={applyBulk}
                    result={bulkResult}
                    stages={workflow?.stages}
                    onClose={() => {
                        setSelecting(false);
                        setSelected([]);
                        setBulkResult(null);
                    }}
                />
            )}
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
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {data && !error && workspaces.length > 0 && !tickets.length && !creating && (
                <EmptyState
                    icon={filtered ? <SearchOutlined /> : <CheckSquareOutlined />}
                    title={filtered ? tr("No tickets match this view") : tr("No tickets yet")}
                    description={
                        filtered
                            ? tr("Try clearing filters to see more work.")
                            : writable
                              ? tr("Create a ticket to track an actionable piece of work.")
                              : tr("You can view tickets here once a Space member adds them.")
                    }
                    actions={
                        filtered ? (
                            <Button onClick={() => clearFilters()}>{tr("Clear filters")}</Button>
                        ) : writable ? (
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                disabled={busy}
                                onClick={() => {
                                    const stage = boardStages.find((s) => s.category === "open");
                                    if (stage) setCreating(stageKey(stage));
                                }}
                            >
                                {tr("Create a ticket")}
                            </Button>
                        ) : (
                            <Link to="/spaces">{tr("View spaces")}</Link>
                        )
                    }
                />
            )}
            {!data ? (
                error ? null : (
                    <Spin className="tasks-loading" />
                )
            ) : view === "board" ? (
                <>
                    <div className="kanban-view-tools">
                        <span className="kanban-mobile-hint">
                            {tr("Swipe to see stages, or jump to one.")}
                        </span>
                        <Select<string>
                            aria-label={tr("Jump to stage")}
                            placeholder={tr("Jump to stage")}
                            value={undefined}
                            options={boardStages.map((stage) => ({
                                value: stageKey(stage),
                                label: displayStage(stage, tr),
                            }))}
                            onChange={(value) => {
                                if (!value) return;
                                const column = columnRefs.current[value];
                                column?.scrollIntoView({
                                    block: "nearest",
                                    inline: "start",
                                    behavior: "auto",
                                });
                                column?.focus({ preventScroll: true });
                            }}
                        />
                    </div>
                    <div
                        style={{ "--kanban-columns": boardStages.length } as React.CSSProperties}
                        className="kanban-board"
                        role="region"
                        tabIndex={0}
                        aria-label={workspaceId ? tr("Space board") : tr("Task board")}
                    >
                        {boardStages.map((stage) => {
                            const label = displayStage(stage, tr);
                            const color = getStatusColor(stage.category, stage);
                            const value = stageKey(stage);
                            const list = tickets.filter((t) =>
                                workflow ? t.stageId === stage.id : t.status === stage.category,
                            );
                            const visibleCount = data.tickets.filter((t) =>
                                workflow ? t.stageId === stage.id : t.status === stage.category,
                            ).length;
                            const dragged = tickets.find((t) => t.id === dragging);
                            const targetFor = (t: Ticket) =>
                                boardDropStage(
                                    t,
                                    data.workflows[t.workspaceId],
                                    stage.category,
                                    workflow ? stage.id : undefined,
                                    allowsMove,
                                );
                            const dropAllowed = !!dragged && !!targetFor(dragged);
                            return (
                                <section
                                    key={value}
                                    aria-label={label}
                                    tabIndex={-1}
                                    ref={(element) => {
                                        columnRefs.current[value] = element;
                                    }}
                                    className={`kanban-column ${dragging && over === value && dropAllowed ? "is-drop-target" : ""}${dragging && !dropAllowed ? " is-drop-unavailable" : ""}`}
                                    onDragOver={(event) => {
                                        if (dragging && !busy && dropAllowed) {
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
                                        const target = ticket && targetFor(ticket);
                                        if (ticket && target && !busy && id === dragging)
                                            update(ticket, { stageId: target.id });
                                    }}
                                >
                                    <div className="kanban-heading">
                                        <span
                                            className="ticket-status-dot"
                                            style={{ background: color }}
                                        />
                                        <strong title={label}>{label}</strong>
                                        <span className="kanban-count">{list.length}</span>
                                        {stage.wipLimit !== null && (
                                            <span
                                                className={
                                                    visibleCount > stage.wipLimit
                                                        ? "kanban-wip over-limit"
                                                        : "kanban-wip"
                                                }
                                                title={tr("Visible tickets / WIP limit")}
                                            >
                                                {visibleCount}/{stage.wipLimit}
                                            </span>
                                        )}
                                        <Button
                                            type="text"
                                            size="small"
                                            icon={<PlusOutlined />}
                                            aria-label={`Add ticket in ${label}`}
                                            disabled={
                                                !writable ||
                                                busy ||
                                                Boolean(
                                                    workflow?.transitions &&
                                                    stage.category !== "open",
                                                )
                                            }
                                            title={
                                                workflow?.transitions && stage.category !== "open"
                                                    ? tr("New tickets start in an Open stage")
                                                    : undefined
                                            }
                                            onClick={() => setCreating(value)}
                                        />
                                    </div>
                                    {renderCreate(stage)}
                                    {list.map(renderCard)}
                                    {!list.length && creating !== value && (
                                        <div className="kanban-empty">
                                            {filtered
                                                ? tr("No matching tickets")
                                                : tr("No tickets")}
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                    </div>
                </>
            ) : (
                <div className="tasks-list">
                    {creating &&
                        boardStages.filter((s) => stageKey(s) === creating).map(renderCreate)}
                    {!!tickets.length && (
                        <TicketTable
                            tickets={tickets}
                            busy={busy}
                            members={data.members}
                            workflows={data.workflows}
                            showSpace={!workspaceId}
                            detailPath={detailPath}
                            selectionFor={selectionFor}
                            sort={sort}
                            onSort={(value) => setFilter("sort", value, "newest")}
                            onUpdate={update}
                        />
                    )}
                </div>
            )}
        </>
    );
}
