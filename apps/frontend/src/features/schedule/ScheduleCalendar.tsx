import { displayStage } from "../../i18n/Locale";
import { useLocale } from "../../i18n/LocaleContext";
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
    const { t: tr, language } = useLocale();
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
                                aria-label={tr("View {date}, {count} items", {
                                    date: current
                                        .locale(language)
                                        .format(
                                            language === "vi" ? "D MMMM, YYYY" : "MMMM D, YYYY",
                                        ),
                                    count: items.length,
                                })}
                                aria-current={isToday ? "date" : undefined}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onDay(current);
                                }}
                            >
                                {current.date() === 1
                                    ? current.format(dayjs.locale() === "vi" ? "D MMM" : "MMM D")
                                    : current.date()}
                            </button>
                            <button
                                type="button"
                                className="schedule-day-add"
                                aria-label={tr("Add ticket for {date}", { date: key })}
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
                                            aria-label={tr("Edit event {name}", {
                                                name: event.title,
                                            })}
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
                                        title={`${event.title} · ${event.extendedProps.workflowStage ? displayStage(event.extendedProps.workflowStage, tr) : tr(status.label)} · ${tr(label)}`}
                                        aria-label={`${event.title}, ${tr(label)}, ${key}`}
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
                                                {label === "Start & due" ? tr("Due") : tr(label)}
                                            </span>
                                        )}
                                    </Link>
                                );
                            })}
                            {items.length > 2 && (
                                <button
                                    type="button"
                                    className="schedule-more"
                                    aria-label={tr("View all {count} items for {date}", {
                                        count: items.length,
                                        date: key,
                                    })}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onDay(current);
                                    }}
                                >
                                    +{items.length - 2} {tr("more")}
                                </button>
                            )}
                        </div>
                    </div>
                );
            }}
            headerRender={() => (
                <div className="schedule-toolbar">
                    <Button shape="round" onClick={() => onChange(dayjs())}>
                        {tr("Today")}
                    </Button>
                    <div className="schedule-month-controls">
                        <Button
                            type="text"
                            icon={<LeftOutlined />}
                            aria-label={tr("Previous month")}
                            onClick={() => onChange(date.subtract(1, "month"))}
                        />
                        <Button
                            type="text"
                            icon={<RightOutlined />}
                            aria-label={tr("Next month")}
                            onClick={() => onChange(date.add(1, "month"))}
                        />
                    </div>
                    <Typography.Title level={5} style={{ margin: 0 }} aria-live="polite">
                        {date.format("MMMM YYYY")}
                    </Typography.Title>
                    {loading && <Badge status="processing" text={tr("Loading...")} />}
                    <Button
                        className="schedule-toolbar-add"
                        type="primary"
                        icon={<PlusOutlined />}
                        aria-label={tr("New ticket")}
                        onClick={() => onAdd(date)}
                    >
                        {tr("New ticket")}
                    </Button>
                </div>
            )}
        />
    );
}
