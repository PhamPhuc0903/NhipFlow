import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
import { useLiveRevision } from "../realtime/LiveStore";
import {
    CalendarOutlined,
    DownloadOutlined,
    FlagOutlined,
    PlusOutlined,
    ReloadOutlined,
    RocketOutlined,
} from "@ant-design/icons";
import {
    Alert,
    Button,
    Card,
    Empty,
    Input,
    Modal,
    Progress,
    Segmented,
    Select,
    Space,
    Spin,
    Tag,
    Tooltip,
} from "antd";
import dayjs from "dayjs";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { AgilePlan, Sprint, SprintInput, SprintTicket, Ticket } from "@ticket/shared";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { ticketError } from "../tickets/TicketApi";
import { agileApi } from "./AgileApi";
import "./Agile.css";

const freshSprint = (): SprintInput => ({
    name: "",
    goal: "",
    startDate: dayjs().format("YYYY-MM-DD"),
    endDate: dayjs().add(13, "day").format("YYYY-MM-DD"),
});
const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100 + "h";
const priorityOrder = { urgent: 0, high: 1, normal: 2, low: 3 };
function csvCell(value: unknown) {
    const str = String(value ?? "");
    const guarded = /^[\s]*[=+\-@\t\r\n]/.test(str) ? "'" + str : str;
    return '"' + guarded.replaceAll('"', '""') + '"';
}
function downloadCsv(
    tickets: Ticket[],
    sprintName: string,
    file: string,
    frozen?: Map<string, SprintTicket>,
) {
    const rows = [
        [
            "Title",
            "Status",
            "Priority",
            "Assignees",
            "Start",
            "Due",
            "Estimate (hours)",
            "Logged (hours)",
            "Sprint",
            "Completed at sprint close",
        ],
        ...tickets.map((t) => {
            const entry = frozen?.get(t.id);
            return [
                t.title,
                t.status,
                t.priority,
                t.assigneeMembers.map((m) => m.fullName).join("; "),
                t.startDate,
                t.endDate,
                entry
                    ? entry.finalEstimateMinutes === null
                        ? ""
                        : entry.finalEstimateMinutes / 60
                    : t.estimate,
                t.loggedMinutes / 60,
                sprintName,
                entry ? (entry.finalCompleted ? "Yes" : "No") : "",
            ];
        }),
    ];
    const blob = new Blob(["\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob),
        a = document.createElement("a");
    a.href = url;
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Plan({ spaceId }: { spaceId: string }) {
    const { t: tr } = useLocale();
    const { workspaces } = useWorkspaces();
    const space = workspaces?.find((w) => w.id === spaceId);
    const [data, setData] = useState<AgilePlan | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [reload, setReload] = useState(0);
    const [mode, setMode] = useState<"planning" | "history">("planning");
    const [search, setSearch] = useState("");
    const [editing, setEditing] = useState<{ id?: string; input: SprintInput } | null>(null);
    const [modal, holder] = Modal.useModal();
    const live = useLiveRevision();
    useEffect(() => {
        if (busy) return;
        const c = new AbortController();
        agileApi
            .plan(spaceId, c.signal)
            .then((value) => {
                if (!c.signal.aborted) {
                    setData(value);
                    setError("");
                }
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [spaceId, reload, live, busy]);
    async function run(action: () => Promise<AgilePlan>) {
        if (busy) return false;
        setBusy(true);
        setError("");
        try {
            setData(await action());
            return true;
        } catch (e) {
            setError(ticketError(e));
            return false;
        } finally {
            setBusy(false);
        }
    }
    const sprints = data?.sprints ?? [],
        tickets = data?.tickets ?? [];
    const openSprints = sprints.filter((s) => s.status !== "closed");
    const backlog = tickets.filter((t) => !t.sprintId && t.status !== "completed");
    const searchText = search.trim().toLowerCase();
    const filterTickets = (rows: Ticket[]) =>
        rows
            .filter(
                (t) =>
                    !searchText ||
                    (
                        t.title +
                        " " +
                        t.tags.join(" ") +
                        " " +
                        t.assigneeMembers.map((a) => a.fullName).join(" ")
                    )
                        .toLowerCase()
                        .includes(searchText),
            )
            .sort(
                (a, b) =>
                    priorityOrder[a.priority] - priorityOrder[b.priority] ||
                    a.title.localeCompare(b.title),
            );
    const options = [
        { value: "backlog", label: tr("Backlog") },
        ...openSprints.map((s) => ({ value: s.id, label: s.name })),
    ];
    function ticketTable(rows: Ticket[], closed = false, frozen?: Map<string, SprintTicket>) {
        const visible = filterTickets(rows);
        return visible.length ? (
            <div className="agile-table-scroll">
                <table className="agile-table">
                    <thead>
                        <tr>
                            <th>{tr("Ticket")}</th>
                            <th>{tr("Status")}</th>
                            <th>{tr("Priority")}</th>
                            <th>{tr("Assignee")}</th>
                            <th>{tr("Estimate")}</th>
                            {!closed && <th>{tr("Move to")}</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((t) => (
                            <tr key={t.id}>
                                <td>
                                    <Link to={"/spaces/" + spaceId + "/tickets/" + t.id}>
                                        {t.title}
                                    </Link>
                                    {t.blocked && <Tag color="orange">{tr("Blocked")}</Tag>}
                                </td>
                                <td>
                                    <Tag
                                        color={
                                            closed
                                                ? frozen?.get(t.id)?.finalCompleted
                                                    ? "green"
                                                    : "orange"
                                                : undefined
                                        }
                                    >
                                        {closed
                                            ? frozen?.get(t.id)?.finalCompleted
                                                ? tr("Completed")
                                                : tr("Returned")
                                            : displayStage(t.workflowStage, tr, t.status)}
                                    </Tag>
                                </td>
                                <td className="agile-priority" data-priority={t.priority}>
                                    <FlagOutlined /> {t.priority}
                                </td>
                                <td>
                                    {t.assigneeMembers.length
                                        ? t.assigneeMembers.map((m) => m.fullName).join(", ")
                                        : tr("Unassigned")}
                                </td>
                                <td>
                                    {closed
                                        ? frozen?.get(t.id)?.finalEstimateMinutes != null
                                            ? hours(frozen.get(t.id)!.finalEstimateMinutes!)
                                            : "—"
                                        : t.estimate != null
                                          ? t.estimate + "h"
                                          : "—"}
                                </td>
                                {!closed && (
                                    <td>
                                        <Select
                                            size="small"
                                            aria-label={"Sprint for " + t.title}
                                            value={t.sprintId ?? "backlog"}
                                            options={options}
                                            disabled={!t.canEdit || busy}
                                            onChange={(v) =>
                                                void run(() =>
                                                    agileApi.move(
                                                        spaceId,
                                                        t.id,
                                                        v === "backlog" ? null : v,
                                                    ),
                                                )
                                            }
                                        />
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        ) : (
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={searchText ? tr("No matching tickets") : tr("No tickets yet")}
            />
        );
    }
    function sprintCard(s: Sprint) {
        const entries = new Map(
            (data?.memberships ?? [])
                .filter((m) => m.sprintId === s.id)
                .map((m) => [m.ticketId, m]),
        );
        const rows = tickets.filter((t) => entries.has(t.id));
        const closed = s.status === "closed";
        const complete = rows.filter((t) =>
            closed ? entries.get(t.id)?.finalCompleted : t.status === "completed",
        ).length;
        const total = rows.length,
            percent = total ? Math.round((complete / total) * 100) : 0;
        const estimated = rows.reduce(
            (sum, t) =>
                sum +
                (closed ? (entries.get(t.id)?.finalEstimateMinutes ?? 0) : (t.estimate ?? 0) * 60),
            0,
        );
        return (
            <Card
                key={s.id}
                className="agile-sprint-card"
                title={
                    <div className="agile-sprint-title">
                        <span>{s.name}</span>
                        <Tag color={s.status === "active" ? "blue" : closed ? "green" : "default"}>
                            {s.status}
                        </Tag>
                    </div>
                }
                extra={
                    <Space wrap>
                        {!closed && (
                            <Link to={"/spaces/" + spaceId + "?sprint=" + s.id}>
                                <Button size="small">{tr("Board")}</Button>
                            </Link>
                        )}
                        <Tooltip title={tr("Export visible tickets")}>
                            <Button
                                aria-label={"Export " + s.name}
                                size="small"
                                icon={<DownloadOutlined />}
                                onClick={() =>
                                    downloadCsv(
                                        rows,
                                        s.name,
                                        "sprint-" + s.id.slice(0, 8) + ".csv",
                                        closed ? entries : undefined,
                                    )
                                }
                            />
                        </Tooltip>
                        {data?.canManage && !closed && (
                            <>
                                <Button
                                    size="small"
                                    disabled={busy}
                                    onClick={() =>
                                        setEditing({
                                            id: s.id,
                                            input: {
                                                name: s.name,
                                                goal: s.goal,
                                                startDate: s.startDate,
                                                endDate: s.endDate,
                                            },
                                        })
                                    }
                                >
                                    {tr("Edit")}
                                </Button>
                                {s.status === "planned" ? (
                                    <>
                                        <Button
                                            size="small"
                                            danger
                                            disabled={busy}
                                            onClick={() =>
                                                modal.confirm({
                                                    title: tr("Delete planned sprint?"),
                                                    content: tr(
                                                        "Tickets will return to the backlog.",
                                                    ),
                                                    okButtonProps: { danger: true },
                                                    onOk: async () => {
                                                        if (
                                                            !(await run(() =>
                                                                agileApi.deleteSprint(
                                                                    spaceId,
                                                                    s.id,
                                                                ),
                                                            ))
                                                        )
                                                            throw new Error(
                                                                "Unable to delete sprint",
                                                            );
                                                    },
                                                })
                                            }
                                        >
                                            {tr("Delete")}
                                        </Button>
                                        <Button
                                            size="small"
                                            type="primary"
                                            disabled={
                                                busy ||
                                                openSprints.some((x) => x.status === "active")
                                            }
                                            onClick={() =>
                                                void run(() =>
                                                    agileApi.sprintAction(spaceId, s.id, "start"),
                                                )
                                            }
                                        >
                                            {tr("Start sprint")}
                                        </Button>
                                    </>
                                ) : (
                                    <Button
                                        size="small"
                                        type="primary"
                                        disabled={busy}
                                        onClick={() =>
                                            modal.confirm({
                                                title: tr("Complete this sprint?"),
                                                content: tr(
                                                    "Unfinished tickets return to backlog. Completion results are saved for the sprint history.",
                                                ),
                                                okText: tr("Complete sprint"),
                                                onOk: async () => {
                                                    if (
                                                        !(await run(() =>
                                                            agileApi.sprintAction(
                                                                spaceId,
                                                                s.id,
                                                                "complete",
                                                            ),
                                                        ))
                                                    )
                                                        throw new Error(
                                                            "Unable to complete sprint",
                                                        );
                                                },
                                            })
                                        }
                                    >
                                        {tr("Complete sprint")}
                                    </Button>
                                )}
                            </>
                        )}
                    </Space>
                }
            >
                <div className="agile-sprint-meta">
                    <CalendarOutlined />{" "}
                    {dayjs(s.startDate).format(
                        dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY",
                    )}{" "}
                    –{" "}
                    {dayjs(s.endDate).format(
                        dayjs.locale() === "vi" ? "DD/MM/YYYY" : "MMM D, YYYY",
                    )}
                </div>
                {s.goal && <p className="agile-goal">{s.goal}</p>}
                <div className="agile-sprint-summary">
                    <div>
                        <strong>
                            {complete}/{total}
                        </strong>{" "}
                        {tr("completed")}
                    </div>
                    <div>
                        <strong>{hours(estimated)}</strong> {tr("estimated")}
                    </div>
                    <div>
                        <strong>{total - complete}</strong>{" "}
                        {closed ? tr("returned") : tr("remaining")}
                    </div>
                    <Progress percent={percent} size="small" />
                </div>
                {ticketTable(rows, closed, closed ? entries : undefined)}
            </Card>
        );
    }
    const invalid =
        editing &&
        (!editing.input.name.trim() ||
            !editing.input.startDate ||
            !editing.input.endDate ||
            editing.input.startDate > editing.input.endDate);
    return (
        <section className="tm-feature-page agile-planning">
            {holder}
            <div className="tm-page-heading">
                <div>
                    <h1>
                        {space?.name ?? tr("Space")} {tr("· Planning")}
                    </h1>
                    <p className="tm-page-subtitle">
                        {tr("Organize your backlog and deliver work in focused iterations.")}
                    </p>
                </div>
                {data?.canManage && (
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => setEditing({ input: freshSprint() })}
                    >
                        {tr("New sprint")}
                    </Button>
                )}
            </div>
            {space && <SpaceNavigation space={space} active="plan" />}
            {error && (
                <Alert
                    showIcon
                    type="error"
                    title={error}
                    action={
                        <Button size="small" onClick={() => setReload((n) => n + 1)}>
                            {tr("Retry")}
                        </Button>
                    }
                />
            )}
            {!data && !error ? (
                <Spin />
            ) : (
                data && (
                    <>
                        <div className="agile-plan-metrics">
                            <Card size="small">
                                <small>{tr("Backlog")}</small>
                                <strong>{backlog.length}</strong>
                            </Card>
                            <Card size="small">
                                <small>{tr("Active sprint")}</small>
                                <strong>
                                    {openSprints.find((s) => s.status === "active")?.name ??
                                        tr("None")}
                                </strong>
                            </Card>
                            <Card size="small">
                                <small>{tr("Planned sprints")}</small>
                                <strong>
                                    {openSprints.filter((s) => s.status === "planned").length}
                                </strong>
                            </Card>
                            <Card size="small">
                                <small>{tr("Completed sprints")}</small>
                                <strong>
                                    {sprints.filter((s) => s.status === "closed").length}
                                </strong>
                            </Card>
                        </div>
                        <div className="tm-page-toolbar">
                            <Segmented<"planning" | "history">
                                options={[
                                    { label: tr("Planning"), value: "planning" },
                                    { label: tr("Sprint history"), value: "history" },
                                ]}
                                value={mode}
                                onChange={setMode}
                            />
                            <Space wrap>
                                <Input.Search
                                    aria-label={tr("Search sprint tickets")}
                                    placeholder={tr("Search tickets")}
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    allowClear
                                />
                                <Button
                                    icon={<ReloadOutlined />}
                                    aria-label={tr("Refresh planning")}
                                    onClick={() => setReload((n) => n + 1)}
                                    disabled={busy}
                                />
                            </Space>
                        </div>
                        <p className="agile-help">
                            {tr(
                                "Progress and exports include only tickets you have permission to view.",
                            )}{" "}
                            <Link to={"/spaces/" + spaceId}>{tr("Create tickets in Tasks.")}</Link>
                        </p>
                        {mode === "planning" ? (
                            <>
                                {openSprints.map(sprintCard)}
                                {!openSprints.length && (
                                    <Card>
                                        <Empty
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                            description={tr(
                                                "Plan your first sprint from the backlog.",
                                            )}
                                        >
                                            {data.canManage && (
                                                <Button
                                                    type="primary"
                                                    icon={<RocketOutlined />}
                                                    onClick={() =>
                                                        setEditing({ input: freshSprint() })
                                                    }
                                                >
                                                    {tr("Create sprint")}
                                                </Button>
                                            )}
                                        </Empty>
                                    </Card>
                                )}
                                <Card
                                    title={"Backlog · " + backlog.length}
                                    extra={
                                        <Button
                                            icon={<DownloadOutlined />}
                                            size="small"
                                            onClick={() =>
                                                downloadCsv(backlog, "Backlog", "backlog.csv")
                                            }
                                        >
                                            {tr("Export CSV")}
                                        </Button>
                                    }
                                >
                                    {ticketTable(backlog)}
                                </Card>
                            </>
                        ) : sprints.some((s) => s.status === "closed") ? (
                            sprints.filter((s) => s.status === "closed").map(sprintCard)
                        ) : (
                            <Card>
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={tr("Completed sprints will appear here.")}
                                />
                            </Card>
                        )}
                    </>
                )
            )}
            <Modal
                title={editing?.id ? tr("Edit sprint") : tr("New sprint")}
                open={Boolean(editing)}
                onCancel={() => setEditing(null)}
                confirmLoading={busy}
                okButtonProps={{ disabled: Boolean(invalid) }}
                okText={editing?.id ? tr("Save") : tr("Create")}
                onOk={async () => {
                    if (!editing || invalid) return;
                    const success = await run(() =>
                        editing.id
                            ? agileApi.sprintAction(spaceId, editing.id, "edit", editing.input)
                            : agileApi.createSprint(spaceId, editing.input),
                    );
                    if (success) {
                        setEditing(null);
                        setMode("planning");
                    }
                }}
            >
                {editing && (
                    <div className="agile-form">
                        <label>
                            {tr("Sprint name")}
                            <Input
                                aria-label={tr("Sprint name")}
                                value={editing.input.name}
                                maxLength={150}
                                onChange={(e) =>
                                    setEditing({
                                        ...editing,
                                        input: { ...editing.input, name: e.target.value },
                                    })
                                }
                            />
                        </label>
                        <label>
                            {tr("Sprint goal")}
                            <Input.TextArea
                                aria-label={tr("Sprint goal")}
                                value={editing.input.goal}
                                rows={3}
                                maxLength={2000}
                                onChange={(e) =>
                                    setEditing({
                                        ...editing,
                                        input: { ...editing.input, goal: e.target.value },
                                    })
                                }
                            />
                        </label>
                        <div className="agile-form-row">
                            <label>
                                {tr("Start")}
                                <Input
                                    type="date"
                                    aria-label={tr("Sprint start date")}
                                    value={editing.input.startDate}
                                    onChange={(e) =>
                                        setEditing({
                                            ...editing,
                                            input: { ...editing.input, startDate: e.target.value },
                                        })
                                    }
                                />
                            </label>
                            <label>
                                {tr("End")}
                                <Input
                                    type="date"
                                    aria-label={tr("Sprint end date")}
                                    value={editing.input.endDate}
                                    onChange={(e) =>
                                        setEditing({
                                            ...editing,
                                            input: { ...editing.input, endDate: e.target.value },
                                        })
                                    }
                                />
                            </label>
                        </div>
                        {error && <Alert type="error" title={error} />}
                    </div>
                )}
            </Modal>
        </section>
    );
}
export default function AgilePlanPage() {
    const { spaceId } = useParams();
    return spaceId ? <Plan key={spaceId} spaceId={spaceId} /> : null;
}
