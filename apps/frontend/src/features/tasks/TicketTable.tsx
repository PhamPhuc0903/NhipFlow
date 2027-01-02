import {
    CalendarOutlined,
    CheckSquareOutlined,
    ClockCircleOutlined,
    DownOutlined,
    FlagFilled,
    LinkOutlined,
    RocketOutlined,
} from "@ant-design/icons";
import { Checkbox, Select, Tag, Tooltip } from "antd";
import type { SpaceWorkflow, Ticket, UpdateTicketInput, WorkspaceMember } from "@ticket/shared";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import { AssigneeSelect } from "../tickets/AssigneeSelect";
import { WorkflowTicketStatus } from "../tickets/TicketStatus";
import {
    getPriorityAppearance,
    getStatusAppearance,
    boardStatuses,
} from "../tickets/TicketStatuses";
import { deadlineState } from "./WorkspaceView";
import { useMediaQuery } from "../../hooks/useMediaQuery";

export type TicketSelection = {
    checked: boolean;
    disabled: boolean;
    toggle: (checked: boolean) => void;
};

export function TicketTable({
    tickets,
    members,
    workflows,
    busy,
    showSpace,
    detailPath,
    selectionFor,
    sort,
    onSort,
    onUpdate,
}: {
    tickets: Ticket[];
    members: Record<string, WorkspaceMember[]>;
    workflows: Record<string, SpaceWorkflow>;
    busy: boolean;
    showSpace: boolean;
    detailPath: (ticket: Ticket) => string;
    selectionFor: (ticket: Ticket) => TicketSelection | undefined;
    sort: string;
    onSort: (value: string) => void;
    onUpdate: (ticket: Ticket, patch: UpdateTicketInput) => void;
}) {
    const mobile = useMediaQuery("(max-width: 767px)");
    const selecting = tickets.some((t) => selectionFor(t));
    const today = dayjs().format("YYYY-MM-DD");
    const sortHeading = (label: string, key: string) => (
        <th
            role="columnheader"
            className={key === "title" ? "ticket-table-main-heading" : undefined}
            scope="col"
            aria-sort={sort === key ? (key === "priority" ? "other" : "ascending") : undefined}
        >
            {mobile ? (
                label
            ) : (
                <button
                    type="button"
                    className="ticket-table-sort"
                    aria-pressed={sort === key}
                    title={
                        sort === key ? "Return to newest first" : "Sort by " + label.toLowerCase()
                    }
                    onClick={() => onSort(sort === key ? "newest" : key)}
                >
                    {label} {sort === key && <DownOutlined />}
                </button>
            )}
        </th>
    );
    return (
        <div
            className={"ticket-table-container" + (mobile ? " ticket-table-mobile" : "")}
            role="region"
            aria-label={mobile ? "Ticket list" : "Scrollable ticket list"}
            tabIndex={mobile ? undefined : 0}
        >
            {mobile && (
                <div className="ticket-mobile-sort">
                    <label htmlFor="ticket-mobile-sort">Sort by</label>
                    <Select
                        id="ticket-mobile-sort"
                        aria-label="Sort ticket cards"
                        virtual={false}
                        value={sort}
                        onChange={onSort}
                        options={[
                            { value: "newest", label: "Newest first" },
                            { value: "oldest", label: "Oldest first" },
                            { value: "due", label: "Deadline first" },
                            { value: "priority", label: "Priority first" },
                            { value: "title", label: "Title A–Z" },
                        ]}
                    />
                </div>
            )}
            <table className="ticket-table" role="table" aria-label="Tickets">
                <colgroup>
                    {selecting && <col className="ticket-table-check-col" />}
                    <col className="ticket-table-title-col" />
                    <col className="ticket-table-status-col" />
                    <col className="ticket-table-assignee-col" />
                    <col className="ticket-table-priority-col" />
                    <col className="ticket-table-due-col" />
                    <col className="ticket-table-work-col" />
                </colgroup>
                <thead role="rowgroup">
                    <tr role="row">
                        {selecting && (
                            <th
                                role="columnheader"
                                scope="col"
                                className="ticket-table-selection-heading"
                            >
                                <span className="ticket-table-sr-only">Selection</span>
                            </th>
                        )}
                        {sortHeading("Ticket", "title")}
                        <th role="columnheader" scope="col">
                            Status
                        </th>
                        <th role="columnheader" scope="col">
                            Assignees
                        </th>
                        {sortHeading("Priority", "priority")}
                        {sortHeading("Due date", "due")}
                        <th role="columnheader" scope="col">
                            Work
                        </th>
                    </tr>
                </thead>
                <tbody role="rowgroup">
                    {tickets.map((t) => {
                        const selection = selectionFor(t);
                        const deadline = deadlineState(t, today);
                        const stage = t.workflowStage;
                        const statusLabel =
                            stage?.label ??
                            boardStatuses.find((s) => s.value === t.status)?.label ??
                            t.status;
                        return (
                            <tr
                                key={t.id}
                                role="row"
                                className={selection?.checked ? "ticket-table-selected" : undefined}
                            >
                                {selecting && (
                                    <td role="cell" className="ticket-table-selection">
                                        {selection && (
                                            <Checkbox
                                                aria-label={"Select " + t.title}
                                                checked={selection.checked}
                                                disabled={busy || selection.disabled}
                                                onChange={(e) => selection.toggle(e.target.checked)}
                                            >
                                                {mobile ? "Select ticket" : undefined}
                                            </Checkbox>
                                        )}
                                    </td>
                                )}
                                <th role="rowheader" scope="row" className="ticket-table-main-cell">
                                    {showSpace && (
                                        <small className="ticket-table-space">
                                            {t.workspaceName}
                                        </small>
                                    )}
                                    <Link className="ticket-title" to={detailPath(t)}>
                                        {t.title}
                                    </Link>
                                    {t.description && (
                                        <p className="ticket-description">{t.description}</p>
                                    )}
                                    {!!t.tags.length && (
                                        <div className="ticket-table-tags">
                                            {t.tags.slice(0, 3).map((tag) => (
                                                <Tag key={tag}>{tag}</Tag>
                                            ))}
                                            {t.tags.length > 3 && (
                                                <Tooltip title={t.tags.slice(3).join(", ")}>
                                                    <Tag
                                                        tabIndex={0}
                                                        aria-label={
                                                            "Additional tags: " +
                                                            t.tags.slice(3).join(", ")
                                                        }
                                                    >
                                                        +{t.tags.length - 3}
                                                    </Tag>
                                                </Tooltip>
                                            )}
                                        </div>
                                    )}
                                </th>
                                <td role="cell" className="ticket-table-status-cell">
                                    <span className="ticket-mobile-label" aria-hidden="true">
                                        Status
                                    </span>
                                    {t.canMove && workflows[t.workspaceId] ? (
                                        <WorkflowTicketStatus
                                            ticket={t}
                                            workflow={workflows[t.workspaceId]}
                                            disabled={busy}
                                            onChange={(stageId) => onUpdate(t, { stageId })}
                                        />
                                    ) : (
                                        <span
                                            className="ticket-table-status"
                                            style={getStatusAppearance(t.status, stage)}
                                        >
                                            {statusLabel}
                                        </span>
                                    )}
                                </td>
                                <td role="cell" className="ticket-table-assignees-cell">
                                    <span className="ticket-mobile-label" aria-hidden="true">
                                        Assignees
                                    </span>
                                    <AssigneeSelect
                                        members={members[t.workspaceId] ?? t.assigneeMembers}
                                        value={t.assignees}
                                        showSingleName
                                        disabled={busy || !t.canEdit}
                                        onChange={(assignees) => onUpdate(t, { assignees })}
                                    />
                                    {!t.assignees.length && (
                                        <span className="ticket-table-muted">Unassigned</span>
                                    )}
                                </td>
                                <td role="cell" className="ticket-table-priority-cell">
                                    <span className="ticket-mobile-label" aria-hidden="true">
                                        Priority
                                    </span>
                                    <span
                                        className="ticket-table-priority"
                                        style={getPriorityAppearance(t.priority)}
                                    >
                                        <FlagFilled /> {t.priority}
                                    </span>
                                </td>
                                <td role="cell" className="ticket-table-due-cell">
                                    <span className="ticket-mobile-label" aria-hidden="true">
                                        Due date
                                    </span>
                                    {t.endDate ? (
                                        <span className={"ticket-table-deadline " + deadline}>
                                            <CalendarOutlined />{" "}
                                            <time dateTime={t.endDate}>
                                                {dayjs(t.endDate).format("MMM D, YYYY")}
                                            </time>
                                            {deadline === "overdue" && <small>Overdue</small>}
                                            {deadline === "today" && <small>Today</small>}
                                        </span>
                                    ) : (
                                        <span className="ticket-table-muted">No date</span>
                                    )}
                                </td>
                                <td role="cell" className="ticket-table-work-cell">
                                    <span className="ticket-mobile-label" aria-hidden="true">
                                        Work
                                    </span>
                                    <div className="ticket-table-work">
                                        {t.estimate != null && (
                                            <span title="Estimate">
                                                <ClockCircleOutlined /> {t.estimate}h est.
                                            </span>
                                        )}
                                        {t.loggedMinutes > 0 && (
                                            <span title="Time logged">
                                                <ClockCircleOutlined />{" "}
                                                {Math.round((t.loggedMinutes / 60) * 100) / 100}h
                                                logged
                                            </span>
                                        )}
                                        {t.checklistTotal > 0 && (
                                            <span title="Checklist completed">
                                                <CheckSquareOutlined /> {t.checklistDone}/
                                                {t.checklistTotal}
                                            </span>
                                        )}
                                        {t.sprintName && (
                                            <span title={t.sprintName}>
                                                <RocketOutlined /> {t.sprintName}
                                            </span>
                                        )}
                                        {t.blocked && (
                                            <span className="ticket-table-blocked">
                                                <LinkOutlined /> Blocked
                                            </span>
                                        )}
                                        {!t.estimate &&
                                            t.estimate !== 0 &&
                                            !t.loggedMinutes &&
                                            !t.checklistTotal &&
                                            !t.sprintName &&
                                            !t.blocked && (
                                                <span className="ticket-table-muted">—</span>
                                            )}
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
