import { LeftOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Badge, Button, Calendar, Typography } from "antd";
import type { PersonalEvent, ScheduleItem } from "@ticket/shared";
import dayjs, { type Dayjs } from "dayjs";
import { Link } from "react-router-dom";
import { boardStatuses, getStatusColor } from "../tickets/TicketStatuses";
import { eventDayLabel, eventsOnDay, scheduleTicketPath } from "./ScheduleModel";
import "./ScheduleCalendar.css";

type CalendarProps = {
    date: Dayjs;
    onChange: (date: Dayjs) => void;
    onDay: (day: Dayjs) => void;
    onAdd: (day: Dayjs) => void;
    events: ScheduleItem[];
    loading: boolean;
    onEditEvent: (event: PersonalEvent) => void;
};

export function ScheduleCalendar({
    date,
    onChange,
    onDay,
    onAdd,
    events,
    loading,
    onEditEvent,
}: CalendarProps) {
    return (
        <Calendar
            className="schedule-calendar"
            value={date}
            mode="month"
            onSelect={(current, info) => {
                if (info.source === "date") onDay(current);
            }}
            fullCellRender={(current, info) => {
                if (info.type !== "date") return info.originNode;
                const key = current.format("YYYY-MM-DD");
                const isToday = current.isSame(dayjs(), "day");
                const items = eventsOnDay(events, key);
                return (
                    <div
                        className={`schedule-cell ${!date.isSame(current, "month") ? "schedule-cell-outside" : ""}`}
                    >
                        <div className="schedule-cell-header">
                            <button
                                type="button"
                                className="schedule-day-number"
                                aria-label={`View ${current.format("MMMM D, YYYY")}, ${items.length} ${items.some((item) => item.event) ? "items" : "tickets"}`}
                                aria-current={isToday ? "date" : undefined}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onDay(current);
                                }}
                            >
                                {current.date() === 1 ? current.format("MMM D") : current.date()}
                            </button>
                            <button
                                type="button"
                                className="schedule-day-add"
                                aria-label={`Add ticket for ${key}`}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onAdd(current);
                                }}
                            >
                                <PlusOutlined aria-hidden />
                            </button>
                        </div>
                        <div className="schedule-cell-events">
                            {items.slice(0, 2).map((event) => {
                                if (event.event)
                                    return (
                                        <button
                                            type="button"
                                            key={event.id}
                                            className="schedule-event tm-personal-event"
                                            aria-label={"Edit event " + event.title}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onEditEvent(event.event!);
                                            }}
                                        >
                                            <span className="schedule-event-name">
                                                {event.title}
                                            </span>
                                        </button>
                                    );
                                const label = eventDayLabel(event, key);
                                const status =
                                    event.extendedProps.workflowStage ??
                                    boardStatuses.find(
                                        (stage) => stage.value === event.extendedProps.status,
                                    )!;
                                return (
                                    <Link
                                        key={event.id}
                                        className="schedule-event"
                                        data-priority={event.extendedProps.priority}
                                        data-completed={event.extendedProps.status === "completed"}
                                        to={scheduleTicketPath(event.id, key)}
                                        onClick={(e) => e.stopPropagation()}
                                        title={`${event.title} · ${status.label} · ${label}`}
                                        aria-label={`${event.title}, ${label}, ${key}`}
                                    >
                                        <span
                                            className="schedule-event-dot"
                                            style={{
                                                background: getStatusColor(
                                                    event.extendedProps.status,
                                                    event.extendedProps.workflowStage,
                                                ),
                                            }}
                                        />
                                        <span className="schedule-event-name">{event.title}</span>
                                        {label !== "Scheduled" && (
                                            <span className="schedule-event-marker">
                                                {label === "Start & due" ? "Due" : label}
                                            </span>
                                        )}
                                    </Link>
                                );
                            })}
                            {items.length > 2 && (
                                <button
                                    type="button"
                                    className="schedule-more"
                                    aria-label={`View all ${items.length} ${items.some((item) => item.event) ? "items" : "tickets"} for ${key}`}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onDay(current);
                                    }}
                                >
                                    +{items.length - 2} more
                                </button>
                            )}
                        </div>
                    </div>
                );
            }}
            headerRender={() => (
                <div className="schedule-toolbar">
                    <Button shape="round" onClick={() => onChange(dayjs())}>
                        Today
                    </Button>
                    <div className="schedule-month-controls">
                        <Button
                            type="text"
                            icon={<LeftOutlined />}
                            aria-label="Previous month"
                            onClick={() => onChange(date.subtract(1, "month"))}
                        />
                        <Button
                            type="text"
                            icon={<RightOutlined />}
                            aria-label="Next month"
                            onClick={() => onChange(date.add(1, "month"))}
                        />
                    </div>
                    <Typography.Title level={5} style={{ margin: 0 }} aria-live="polite">
                        {date.format("MMMM YYYY")}
                    </Typography.Title>
                    {loading && <Badge status="processing" text="Loading..." />}
                    <Button
                        className="schedule-toolbar-add"
                        type="primary"
                        icon={<PlusOutlined />}
                        aria-label="New ticket"
                        onClick={() => onAdd(date)}
                    >
                        New ticket
                    </Button>
                </div>
            )}
        />
    );
}
