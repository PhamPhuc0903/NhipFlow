import {
    CalendarOutlined,
    ClockCircleOutlined,
    FolderOutlined,
    PlusOutlined,
} from "@ant-design/icons";
import { Alert, Button, Drawer, Empty, Spin, Tag } from "antd";
import type { ScheduleItem } from "@ticket/shared";
import dayjs, { type Dayjs } from "dayjs";
import { Link } from "react-router-dom";
import { boardStatuses } from "../tickets/TicketStatuses";
import { estimateText } from "../tickets/TicketEstimate";
import { eventDayLabel, scheduleTicketPath } from "./ScheduleModel";

export function ScheduleDayDrawer({
    day,
    events,
    loading,
    error,
    onClose,
    onAdd,
}: {
    day: Dayjs;
    events: ScheduleItem[];
    loading: boolean;
    error?: string;
    onClose: () => void;
    onAdd: () => void;
}) {
    const key = day.format("YYYY-MM-DD");
    return (
        <Drawer
            title={day.format("dddd, MMMM D, YYYY")}
            open
            onClose={onClose}
            size={420}
            className="schedule-day-drawer"
            extra={
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    aria-label="Add ticket"
                    onClick={onAdd}
                >
                    Add ticket
                </Button>
            }
        >
            {loading ? (
                <Spin />
            ) : error ? (
                <Alert type="error" title={error} />
            ) : (
                <>
                    <p className="schedule-day-count">
                        {events.length} {events.length === 1 ? "ticket" : "tickets"}
                    </p>
                    {!events.length && <Empty description="No tickets scheduled" />}
                    <div className="schedule-day-list">
                        {events.map((event) => {
                            const {
                                status,
                                priority,
                                workspaceName,
                                startDate,
                                dueDate,
                                estimate,
                            } = event.extendedProps;
                            const stage = boardStatuses.find((s) => s.value === status)!;
                            return (
                                <Link
                                    className="schedule-day-ticket"
                                    key={event.id}
                                    to={scheduleTicketPath(event.id, key)}
                                >
                                    <div className="schedule-day-ticket-heading">
                                        <strong>{event.title}</strong>
                                        <span className="schedule-day-tag">
                                            {eventDayLabel(event, key)}
                                        </span>
                                    </div>
                                    <div className="schedule-day-meta">
                                        <FolderOutlined aria-hidden />
                                        {workspaceName}
                                    </div>
                                    <div className="schedule-day-meta">
                                        <CalendarOutlined aria-hidden />
                                        <span>
                                            {startDate &&
                                                `Start: ${dayjs(startDate).format("MMM D, YYYY")}`}
                                            {startDate && dueDate && " · "}
                                            {dueDate &&
                                                `Due: ${dayjs(dueDate).format("MMM D, YYYY")}`}
                                        </span>
                                    </div>
                                    {estimate != null && (
                                        <div className="schedule-day-meta">
                                            <ClockCircleOutlined aria-hidden />
                                            {estimateText(estimate)}
                                        </div>
                                    )}
                                    <div className="schedule-day-tags">
                                        <Tag>
                                            <span
                                                className="schedule-event-dot"
                                                style={{ background: stage.color }}
                                            />{" "}
                                            {stage.label}
                                        </Tag>
                                        <Tag
                                            color={
                                                priority === "urgent"
                                                    ? "red"
                                                    : priority === "high"
                                                      ? "gold"
                                                      : priority === "normal"
                                                        ? "blue"
                                                        : "default"
                                            }
                                        >
                                            {priority}
                                        </Tag>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                </>
            )}
        </Drawer>
    );
}
