import { useLocale } from "../../i18n/LocaleContext";
import {
    CalendarOutlined,
    CheckOutlined,
    FlagFilled,
    FolderOutlined,
    HourglassOutlined,
    UserOutlined,
} from "@ant-design/icons";
import { Alert, Button, Input, Modal, Select, Spin } from "antd";
import type { Priority, Status, Ticket, WorkspaceMember } from "@ticket/shared";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { AssigneeSelect } from "../tickets/AssigneeSelect";
import { TicketStatus } from "../tickets/TicketStatus";
import { parseEstimate } from "../tickets/TicketEstimate";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import "../tasks/Tasks.css";

import { priorities } from "../tickets/TicketStatuses";

export function ScheduleTicketModal({
    day,
    onClose,
    onCreated,
}: {
    day: string;
    onClose: () => void;
    onCreated: (ticket: Ticket) => void;
}) {
    const { t: tr } = useLocale();
    const { workspaces, error: spaceError, reload: reloadSpaces } = useWorkspaces();
    const writableSpaces = (workspaces ?? []).filter((space) => space.role !== "viewer");
    const [spaceId, setSpaceId] = useState(writableSpaces.length === 1 ? writableSpaces[0].id : "");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [status, setStatus] = useState<Status>("open");
    const [priority, setPriority] = useState<Priority>("normal");
    const [estimate, setEstimate] = useState("");
    const [start, setStart] = useState("");
    const [due, setDue] = useState(day);
    const [assignees, setAssignees] = useState<string[]>([]);
    const [members, setMembers] = useState<{
        id: string;
        rows: WorkspaceMember[];
        error?: string;
    } | null>(null);
    const [memberRetry, setMemberRetry] = useState(0);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const pending = useRef(false);
    const chosen = writableSpaces.find((space) => space.id === spaceId);
    const memberResult = members?.id === chosen?.id ? members : null;
    const invalidDates = Boolean(start && due && start > due);

    useEffect(() => {
        if (!spaceId) return;
        const controller = new AbortController();
        ticketApi
            .members(spaceId, controller.signal)
            .then((rows) => {
                if (!controller.signal.aborted) setMembers({ id: spaceId, rows });
            })
            .catch((err) => {
                if (!controller.signal.aborted)
                    setMembers({ id: spaceId, rows: [], error: ticketError(err) });
            });
        return () => controller.abort();
    }, [spaceId, memberRetry]);

    async function save() {
        if (pending.current || !chosen || !title.trim() || (!start && !due) || invalidDates) return;
        setError("");
        let hours: number | null;
        try {
            hours = parseEstimate(estimate);
        } catch (err) {
            setError(ticketError(err));
            return;
        }
        pending.current = true;
        setSaving(true);
        try {
            const ticket = await ticketApi.create({
                workspaceId: chosen.id,
                title: title.trim(),
                description: description.trim() || null,
                status,
                priority,
                assignees,
                estimate: hours,
                startDate: start || null,
                endDate: due || null,
            });
            onCreated(ticket);
        } catch (err) {
            setError(ticketError(err));
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    return (
        <Modal
            open
            title={tr("New ticket")}
            width={440}
            onCancel={() => {
                if (!saving) onClose();
            }}
            onOk={() => void save()}
            okText={tr("Add ticket")}
            confirmLoading={saving}
            cancelButtonProps={{ disabled: saving }}
            okButtonProps={{
                disabled: !chosen || !title.trim() || (!start && !due) || invalidDates,
            }}
            className="schedule-ticket-modal"
            maskClosable={!saving}
            keyboard={!saving}
        >
            <form
                className="schedule-ticket-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <Input
                    autoFocus
                    aria-label={tr("Ticket title")}
                    placeholder={tr("Add title")}
                    maxLength={450}
                    required
                    value={title}
                    disabled={saving}
                    onChange={(event) => setTitle(event.target.value)}
                    variant="underlined"
                    className="schedule-title-input"
                />
                <Input.TextArea
                    aria-label={tr("Ticket description")}
                    placeholder={tr("Add description")}
                    autoSize={{ minRows: 1, maxRows: 4 }}
                    maxLength={12000}
                    value={description}
                    disabled={saving}
                    onChange={(event) => setDescription(event.target.value)}
                    variant="underlined"
                />
                <div className="schedule-editor-row">
                    <span>
                        <FolderOutlined /> {tr("Space")}
                    </span>
                    <Select
                        aria-label={tr("Ticket space")}
                        placeholder={tr("Select space")}
                        value={chosen?.id}
                        options={writableSpaces.map((space) => ({
                            value: space.id,
                            label: space.name,
                        }))}
                        loading={!workspaces && !spaceError}
                        disabled={saving || !writableSpaces.length}
                        onChange={(id) => {
                            setSpaceId(id);
                            setAssignees([]);
                            setMembers(null);
                        }}
                    />
                </div>
                {spaceError && (
                    <Alert
                        type="error"
                        title={spaceError}
                        action={
                            <Button size="small" onClick={reloadSpaces}>
                                {tr("Retry")}
                            </Button>
                        }
                    />
                )}
                {workspaces && !writableSpaces.length && (
                    <Alert
                        type="info"
                        title={tr("You need a writable space to create a ticket.")}
                        action={<Link to="/spaces">{tr("Spaces")}</Link>}
                    />
                )}
                <div className="schedule-editor-row">
                    <span>
                        <span className="schedule-status-label-dot" /> {tr("Status")}
                    </span>
                    <div className="schedule-status-controls">
                        <TicketStatus value={status} onChange={setStatus} disabled={saving} />
                        <Button
                            icon={<CheckOutlined />}
                            aria-label={tr("Mark completed")}
                            type={status === "completed" ? "primary" : "default"}
                            size="small"
                            disabled={saving}
                            onClick={() => setStatus(status === "completed" ? "open" : "completed")}
                        />
                    </div>
                </div>
                <div className="schedule-editor-row">
                    <label htmlFor="schedule-estimate">
                        <HourglassOutlined /> {tr("Estimate")}
                    </label>
                    <Input
                        id="schedule-estimate"
                        placeholder="30m / 2h"
                        value={estimate}
                        disabled={saving}
                        onChange={(event) => setEstimate(event.target.value)}
                    />
                </div>
                <div className="schedule-editor-row schedule-editor-dates">
                    <span>
                        <CalendarOutlined /> {tr("Dates")}
                    </span>
                    <div className="schedule-date-fields">
                        <label>
                            {tr("Start date")}
                            <Input
                                type="date"
                                aria-label={tr("Start date")}
                                value={start}
                                max={due || undefined}
                                disabled={saving}
                                onChange={(event) => setStart(event.target.value)}
                            />
                        </label>
                        <label>
                            {tr("Due date")}
                            <Input
                                type="date"
                                aria-label={tr("Due date")}
                                value={due}
                                min={start || undefined}
                                disabled={saving}
                                onChange={(event) => setDue(event.target.value)}
                            />
                        </label>
                    </div>
                </div>
                {invalidDates && (
                    <Alert type="error" title={tr("Start date cannot be after due date.")} />
                )}
                <div className="schedule-editor-row">
                    <span>
                        <UserOutlined /> {tr("Assignees")}
                    </span>
                    <div className="schedule-assignee-field">
                        {chosen && !memberResult && <Spin size="small" />}
                        <AssigneeSelect
                            members={memberResult?.rows ?? []}
                            value={assignees}
                            onChange={setAssignees}
                            disabled={saving || !chosen || !memberResult || !!memberResult.error}
                            showSingleName
                        />
                        {memberResult?.error && (
                            <Button
                                size="small"
                                onClick={() => {
                                    setMembers(null);
                                    setMemberRetry((n) => n + 1);
                                }}
                            >
                                {tr("Retry members")}
                            </Button>
                        )}
                    </div>
                </div>
                <div className="schedule-editor-row">
                    <span>
                        <FlagFilled /> {tr("Priority")}
                    </span>
                    <Select<Priority>
                        aria-label={tr("Priority")}
                        value={priority}
                        disabled={saving}
                        onChange={setPriority}
                        options={priorities.map((item) => ({
                            value: item.value,
                            label: (
                                <span>
                                    <FlagFilled style={{ color: item.color, marginRight: 8 }} />
                                    {tr(item.label)}
                                </span>
                            ),
                        }))}
                    />
                </div>
                {error && <Alert type="error" showIcon title={error} />}
            </form>
        </Modal>
    );
}
