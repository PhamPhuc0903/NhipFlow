import { Alert, Button } from "antd";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { ScheduleCalendar } from "./ScheduleCalendar";
import { useSchedule } from "./useSchedule";

export default function SchedulePage() {
    const [date, setDate] = useState(() => dayjs());
    const { events, loading, error, retry } = useSchedule(date.format("YYYY-MM"));

    const { query } = useOutletContext<{ query: string }>();
    const keyword = query.trim().toLocaleLowerCase("vi");
    const filtered = useMemo(
        () =>
            keyword
                ? events.filter((event) => event.title.toLocaleLowerCase("vi").includes(keyword))
                : events,
        [events, keyword],
    );

    return (
        <section aria-label="Schedule" aria-busy={loading}>
            {error && (
                <Alert
                    type="warning"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={retry}>
                            Thử lại
                        </Button>
                    }
                />
            )}
            {keyword && !loading && !error && !filtered.length && (
                <Alert type="info" showIcon title="Không có ticket phù hợp trong lịch đang xem." />
            )}
            <ScheduleCalendar date={date} onChange={setDate} events={filtered} loading={loading} />
        </section>
    );
}
