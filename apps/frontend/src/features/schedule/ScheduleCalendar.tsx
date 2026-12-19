import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Badge, Button, Calendar, Popover, Typography } from "antd";
import type { ScheduleItem } from "@ticket/shared";
import dayjs, { type Dayjs } from "dayjs";
import { useMemo } from "react";
import "./ScheduleCalendar.css";

type CalendarProps = {
    date: Dayjs;
    onChange: (date: Dayjs) => void;
    events: ScheduleItem[];
    loading: boolean;
};

function Deadline({ event }: { event: ScheduleItem }) {
    const { priority, status } = event.extendedProps;
    return (
        <Popover
            trigger="click"
            placement="top"
            title={<span className="deadline-title">{event.title}</span>}
            content={
                <dl className="deadline-details">
                    <dt>Due date</dt>
                    <dd>{dayjs(event.start).format("DD/MM/YYYY")}</dd>
                    <dt>Status</dt>
                    <dd>{status}</dd>
                    <dt>Priority</dt>
                    <dd>{priority}</dd>
                </dl>
            }
        >
            <button
                type="button"
                className="deadline"
                data-priority={priority}
                aria-label={`${event.title}, ${priority}, ${event.start}`}
                onClick={(e) => e.stopPropagation()}
            >
                {event.title}
            </button>
        </Popover>
    );
}

export function ScheduleCalendar({ date, onChange, events, loading }: CalendarProps) {
    // A ticket has one MySQL deadline. Index it using the API's local date, without UTC conversion.
    const deadlines = useMemo(() => {
        const byDay = new Map<string, ScheduleItem[]>();
        for (const event of events) {
            const existing = byDay.get(event.start);
            if (existing) existing.push(event);
            else byDay.set(event.start, [event]);
        }
        return byDay;
    }, [events]);

    return (
        <Calendar
            className="schedule-calendar"
            value={date}
            onChange={onChange}
            cellRender={(current, info) => {
                if (info.type !== "date") return info.originNode;
                const items = deadlines.get(current.format("YYYY-MM-DD"));
                return items?.map((event) => <Deadline key={event.id} event={event} />);
            }}
            headerRender={() => (
                <div className="schedule-toolbar">
                    <Button shape="round" onClick={() => onChange(dayjs())}>
                        Today
                    </Button>
                    <div>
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
                </div>
            )}
        />
    );
}
