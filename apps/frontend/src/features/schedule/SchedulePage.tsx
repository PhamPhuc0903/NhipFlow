import { Alert, Button } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useMemo, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import type { Ticket } from "@ticket/shared";
import { ScheduleCalendar } from "./ScheduleCalendar";
import { ScheduleDayDrawer } from "./ScheduleDayDrawer";
import { ScheduleTicketModal } from "./ScheduleTicketModal";
import { eventsOnDay, parseCalendarDay } from "./ScheduleModel";
import { useSchedule } from "./useSchedule";

export default function SchedulePage() {
    const [params, setParams] = useSearchParams();
    const selectedDay = parseCalendarDay(params.get("day"));
    const [monthDate, setMonthDate] = useState(() => selectedDay ?? dayjs());
    const date = selectedDay ?? monthDate;
    const [draftDay, setDraftDay] = useState<string | null>(null);
    const { events, loading, error, retry } = useSchedule(date.format("YYYY-MM"));

    const { query, setQuery } = useOutletContext<{
        query: string;
        setQuery: (value: string) => void;
    }>();
    const keyword = query.trim().toLocaleLowerCase("vi");
    const filtered = useMemo(
        () =>
            keyword
                ? events.filter((event) =>
                      (event.title + " " + event.extendedProps.workspaceName)
                          .toLocaleLowerCase("vi")
                          .includes(keyword),
                  )
                : events,
        [events, keyword],
    );

    function openDay(day: Dayjs) {
        setMonthDate(day);
        setParams({ day: day.format("YYYY-MM-DD") }, { replace: true });
    }

    function closeDay() {
        setMonthDate(date);
        setParams({}, { replace: true });
    }

    function changeMonth(next: Dayjs) {
        setMonthDate(next);
        setParams({}, { replace: true });
    }

    function created(ticket: Ticket) {
        // A changed date may move the new ticket outside the original calendar tile.
        const first = ticket.startDate ?? ticket.endDate!;
        const last = ticket.endDate ?? ticket.startDate!;
        const target = draftDay && first <= draftDay && draftDay <= last ? draftDay : first;
        setDraftDay(null);
        setQuery("");
        openDay(dayjs(target));
        retry();
    }

    return (
        <section className="schedule-page" aria-label="Schedule" aria-busy={loading}>
            {error && (
                <Alert
                    type="warning"
                    showIcon
                    title={error}
                    action={
                        <Button size="small" onClick={retry}>
                            Retry
                        </Button>
                    }
                />
            )}
            {keyword && !loading && !error && !filtered.length && (
                <Alert type="info" showIcon title="No tickets match your search this month." />
            )}
            <ScheduleCalendar
                date={date}
                onChange={changeMonth}
                onDay={openDay}
                onAdd={(day) => setDraftDay(day.format("YYYY-MM-DD"))}
                events={filtered}
                loading={loading}
            />
            {selectedDay && (
                <ScheduleDayDrawer
                    day={selectedDay}
                    events={eventsOnDay(filtered, selectedDay.format("YYYY-MM-DD"))}
                    loading={loading}
                    error={error}
                    onClose={closeDay}
                    onAdd={() => setDraftDay(selectedDay.format("YYYY-MM-DD"))}
                />
            )}
            {draftDay && (
                <ScheduleTicketModal
                    key={draftDay}
                    day={draftDay}
                    onClose={() => setDraftDay(null)}
                    onCreated={created}
                />
            )}
        </section>
    );
}
