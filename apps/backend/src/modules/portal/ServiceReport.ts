import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { ServiceOperationsReport, ServiceSlaMetrics } from "@ticket-management/shared";

const count = (predicate: string) => `COALESCE(SUM(CASE WHEN ${predicate} THEN 1 ELSE 0 END),0)`;
const n = (value: unknown) => Number(value ?? 0);
const average = (value: unknown) => (value == null ? null : Number(value));

export async function serviceReport(
    db: PoolConnection,
    space: string,
    user: string,
    days: number,
    form: string | null,
): Promise<ServiceOperationsReport> {
    const [[clock]] = await db.execute<RowDataPacket[]>(
        `SELECT UNIX_TIMESTAMP(NOW(3))*1000 ms,
        DATE_FORMAT(DATE_SUB(CURRENT_DATE(),INTERVAL ? DAY),'%Y-%m-%d') from_date,
        DATE_FORMAT(CURRENT_DATE(),'%Y-%m-%d') through_date`,
        [days - 1],
    );
    const now = Number(clock.ms),
        from = String(clock.from_date),
        through = String(clock.through_date);
    const state = (kind: string) => `CASE WHEN g.${kind}_due_ms IS NULL THEN NULL
        WHEN g.${kind}_finished_ms IS NOT NULL THEN IF(g.${kind}_finished_ms<=g.${kind}_due_ms,'met','missed')
        WHEN g.approval_state='rejected' THEN 'cancelled'
        WHEN g.${kind}_due_ms<${now} THEN 'breached'
        WHEN g.${kind}_warn_ms<=${now} THEN 'at risk' ELSE 'running' END`;
    const cte = `WITH scoped AS (
        SELECT r.id,r.form_id,f.name service,r.reviewer_id,u.full_name reviewer,r.submitted_title title,r.created_at,r.reviewed_at,
            p.rating,p.rated_at,t.status,COALESCE(g.approval_state,'none') approval,
            ${state("response")} response_state,${state("resolution")} resolution_state,
            g.response_due_ms,g.resolution_due_ms,
            (g.response_finished_ms-UNIX_TIMESTAMP(r.created_at)*1000)/60000 response_minutes,
            (g.resolution_finished_ms-UNIX_TIMESTAMP(r.created_at)*1000)/60000 resolution_minutes,
            COALESCE(sr.reason,'legacy') route,
            r.created_at>=? AND r.created_at<DATE_ADD(?,INTERVAL 1 DAY) cohort,
            t.status<>'completed' AND COALESCE(g.approval_state,'none')<>'rejected' active
        FROM portal_requests p JOIN request_submissions r ON r.id=p.request_id
        JOIN request_forms f ON f.id=r.form_id
        JOIN tickets t ON t.id=r.ticket_id AND t.workspace_id=f.workspace_id AND t.deleted_at IS NULL
        JOIN users u ON u.id=r.reviewer_id
        LEFT JOIN request_governance g ON g.request_id=r.id
        LEFT JOIN service_routing_results sr ON sr.request_id=r.id
        WHERE f.workspace_id=? AND tm_can_view_ticket(t.id,?)=1 ${form ? "AND f.id=?" : ""}
    ) `;
    const params = [from, through, space, user, ...(form ? [form] : [])];
    const query = async (sql: string, extra: (string | number)[] = []) =>
        (await db.execute<RowDataPacket[]>(cte + sql, [...params, ...extra]))[0];
    const overdue = "(response_state='breached' OR resolution_state='breached')";
    const risk = "(response_state='at risk' OR resolution_state='at risk')";
    const resolved = "cohort AND status='completed' AND approval<>'rejected'";
    const states = ["met", "missed", "running", "at risk", "breached", "cancelled"] as const;
    const breakdown = ["response", "resolution"]
        .flatMap((k) =>
            states.map(
                (s) => count(`cohort AND ${k}_state='${s}'`) + ` AS ${k}_${s.replace(" ", "_")}`,
            ),
        )
        .join(",");
    const [summary] =
        await query(`SELECT ${count("cohort")} intake,${count(resolved)} resolved,${count("cohort AND approval='rejected'")} rejected,
        ${count("cohort AND rating IS NOT NULL")} ratings,AVG(IF(cohort,rating,NULL)) csat,
        ${count("active")} backlog,${count("active AND reviewed_at IS NULL")} unreviewed,${count("active AND approval='pending'")} awaiting,
        ${count("active AND " + overdue)} overdue,${count("active AND " + risk + " AND NOT COALESCE(" + overdue + ",FALSE)")} at_risk,
        AVG(IF(cohort AND response_state IN ('met','missed'),response_minutes,NULL)) avg_response,
        AVG(IF(cohort AND resolution_state IN ('met','missed'),resolution_minutes,NULL)) avg_resolution,
        ${breakdown},${["fixed", "balanced", "fallback", "legacy"].map((s) => count(`cohort AND route='${s}'`) + " AS route_" + s).join(",")}
        FROM scoped`);
    const followups = await query(
        "SELECT sf.state,COUNT(*) n FROM scoped s JOIN service_followups sf ON sf.request_id=s.id WHERE s.cohort GROUP BY sf.state",
    );
    const dailyIntake = await query(
        "SELECT DATE_FORMAT(created_at,'%Y-%m-%d') day,COUNT(*) n FROM scoped WHERE cohort GROUP BY day",
    );
    const dailyRatings = await query(
        "SELECT DATE_FORMAT(rated_at,'%Y-%m-%d') day,COUNT(*) n,AVG(rating) csat FROM scoped WHERE rating IS NOT NULL AND rated_at>=? AND rated_at<DATE_ADD(?,INTERVAL 1 DAY) GROUP BY day",
        [from, through],
    );
    const daily: ServiceOperationsReport["daily"] = [];
    for (let i = 0; i < days; i++) {
        const date = new Date(Date.parse(from + "T00:00:00Z") + i * 86400000)
            .toISOString()
            .slice(0, 10);
        const intake = dailyIntake.find((r) => r.day === date),
            ratings = dailyRatings.find((r) => r.day === date);
        daily.push({
            date,
            intake: n(intake?.n),
            ratings: n(ratings?.n),
            csat: average(ratings?.csat),
        });
    }
    const common = `${count("cohort")} intake,${count(resolved)} resolved,${count("active")} backlog`;
    const reviewers = await query(`SELECT reviewer_id id,reviewer name,${common},
        ${count("cohort AND rating IS NOT NULL")} ratings,AVG(IF(cohort,rating,NULL)) csat,
        ${count("cohort AND resolution_state='met'")} resolution_met,${count("cohort AND resolution_state='missed'")} resolution_missed
        FROM scoped GROUP BY reviewer_id,reviewer HAVING intake>0 OR backlog>0 ORDER BY backlog DESC,intake DESC,id LIMIT 50`);
    const services =
        await query(`SELECT form_id id,service name,${common} FROM scoped GROUP BY form_id,service
        HAVING intake>0 OR backlog>0 ORDER BY backlog DESC,intake DESC,id LIMIT 50`);
    const attention = await query(`SELECT id,title,service,reviewer,response_state,resolution_state,
        LEAST(IF(response_state IN ('at risk','breached'),response_due_ms,9007199254740991),
        IF(resolution_state IN ('at risk','breached'),resolution_due_ms,9007199254740991)) due_ms
        FROM scoped WHERE active AND (${overdue} OR ${risk}) ORDER BY due_ms,id LIMIT 30`);
    const sla = (kind: string): ServiceSlaMetrics => ({
        met: n(summary[kind + "_met"]),
        missed: n(summary[kind + "_missed"]),
        running: n(summary[kind + "_running"]),
        atRisk: n(summary[kind + "_at_risk"]),
        breached: n(summary[kind + "_breached"]),
        cancelled: n(summary[kind + "_cancelled"]),
    });
    const totals = (r: RowDataPacket) => ({
        id: String(r.id),
        name: String(r.name),
        intake: n(r.intake),
        resolved: n(r.resolved),
        backlog: n(r.backlog),
    });
    const follow = (key: string) => n(followups.find((r) => r.state === key)?.n);
    const actionable = (s: unknown) => (s === "at risk" || s === "breached" ? s : null);
    return {
        days,
        from,
        through,
        intake: n(summary.intake),
        cohortResolved: n(summary.resolved),
        cohortRejected: n(summary.rejected),
        cohortRatings: n(summary.ratings),
        cohortCsat: average(summary.csat),
        backlog: n(summary.backlog),
        unreviewed: n(summary.unreviewed),
        awaitingApproval: n(summary.awaiting),
        atRisk: n(summary.at_risk),
        overdue: n(summary.overdue),
        response: sla("response"),
        resolution: sla("resolution"),
        avgResponseMinutes: average(summary.avg_response),
        avgResolutionMinutes: average(summary.avg_resolution),
        followups: {
            pending: follow("pending"),
            notified: follow("notified"),
            skipped: follow("skipped"),
        },
        routing: {
            fixed: n(summary.route_fixed),
            balanced: n(summary.route_balanced),
            fallback: n(summary.route_fallback),
            legacy: n(summary.route_legacy),
        },
        daily,
        reviewers: reviewers.map((r) => ({
            ...totals(r),
            ratings: n(r.ratings),
            csat: average(r.csat),
            resolutionMet: n(r.resolution_met),
            resolutionMissed: n(r.resolution_missed),
        })),
        services: services.map(totals),
        attention: attention.map((r) => ({
            id: r.id,
            title: r.title,
            service: r.service,
            reviewer: r.reviewer,
            responseState: actionable(r.response_state),
            resolutionState: actionable(r.resolution_state),
            dueAt: new Date(Number(r.due_ms)).toISOString(),
        })),
    };
}
