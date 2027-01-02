import dayjs from "dayjs";
import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Input, Popconfirm, Select, Space, Tag } from "antd";
import { useEffect, useState } from "react";
import type {
    ManagedMember,
    RequestDetail,
    RequestGovernanceSummary,
    SlaClock,
    SlaState,
} from "@ticket/shared";
import { spaceApi } from "../spaces/SpaceApi";
import { ticketError } from "../tickets/TicketApi";
import { requestApi } from "./RequestApi";

const colors: Record<SlaState, string> = {
    running: "blue",
    "at risk": "gold",
    breached: "red",
    met: "green",
    missed: "red",
    cancelled: "default",
};
const stateLabel: Record<SlaState, string> = {
    running: "On track",
    "at risk": "At risk",
    breached: "Overdue",
    met: "Met",
    missed: "Missed",
    cancelled: "Cancelled",
};
const approvalColor = { none: "default", pending: "gold", approved: "green", rejected: "red" };
const nice = (s: string) =>
    new Date(s).toLocaleString(dayjs.locale() === "vi" ? "vi-VN" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
    });

export function GovernanceBadges({ value }: { value: RequestGovernanceSummary | null }) {
    const { t: tr } = useLocale();
    if (!value) return null;
    return (
        <div className="request-governance-badges">
            {value.approvalState !== "none" && (
                <Tag color={approvalColor[value.approvalState]}>
                    {value.canDecide
                        ? tr("Approval needed")
                        : value.approvalState === "pending"
                          ? tr("Awaiting approval")
                          : value.approvalState === "approved"
                            ? tr("Approved")
                            : tr("Rejected")}
                </Tag>
            )}
            {value.response && (
                <Tag color={colors[value.response.state]}>
                    {tr("Response:")} {stateLabel[value.response.state]}
                </Tag>
            )}
            {value.resolution && (
                <Tag color={colors[value.resolution.state]}>
                    {tr("Resolution:")} {stateLabel[value.resolution.state]}
                </Tag>
            )}
        </div>
    );
}
function Clock({ label, value }: { label: string; value: SlaClock }) {
    const { t: tr } = useLocale();
    return (
        <div className="request-clock">
            <div>
                <strong>{label}</strong>
                <Tag color={colors[value.state]}>{stateLabel[value.state]}</Tag>
            </div>
            <span>
                {tr("Due")} {nice(value.dueAt)}
            </span>
            {value.finishedAt && (
                <span>
                    {tr("Finished")} {nice(value.finishedAt)}
                </span>
            )}
        </div>
    );
}
export function RequestGovernancePanel({
    space,
    data,
    changed,
}: {
    space: string;
    data: RequestDetail;
    changed: (r: RequestDetail) => void;
}) {
    const { t: tr } = useLocale();
    const g = data.governance;
    const [comment, setComment] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [members, setMembers] = useState<ManagedMember[]>([]);
    const [replacement, setReplacement] = useState<string>();
    useEffect(() => {
        if (!g?.canReassign) return;
        const c = new AbortController();
        spaceApi
            .members(space, c.signal)
            .then((m) => {
                if (!c.signal.aborted) setMembers(m.filter((x) => x.role !== "viewer"));
            })
            .catch((e) => {
                if (!c.signal.aborted) setError(ticketError(e));
            });
        return () => c.abort();
    }, [space, g?.canReassign]);
    if (!g) return null;
    const index = g.steps.findIndex((s) => s.decision === null);
    async function decide(decision: "approved" | "rejected") {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            changed(await requestApi.decide(space, data.id, { decision, comment, step: index }));
            setComment("");
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    async function reassign() {
        if (busy || !replacement || !g?.currentApproverId) return;
        setBusy(true);
        setError("");
        try {
            changed(await requestApi.reassign(space, data.id, replacement, g.currentApproverId));
            setReplacement(undefined);
        } catch (e) {
            setError(ticketError(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="request-governance-panel">
            {error && <Alert type="error" showIcon message={error} />}
            {g.approvalState !== "none" && (
                <>
                    <div className="request-section-head">
                        <h3>{tr("Approvals")}</h3>
                        <GovernanceBadges value={{ ...g, response: null, resolution: null }} />
                    </div>
                    {g.steps.map((step, i) => (
                        <div className="request-approval-step" key={i}>
                            <span className="request-step-number">{i + 1}</span>
                            <div>
                                <strong>{step.name}</strong>
                                <Tag
                                    color={
                                        step.decision
                                            ? approvalColor[step.decision]
                                            : i === index && g.approvalState === "pending"
                                              ? "gold"
                                              : "default"
                                    }
                                >
                                    {step.decision ??
                                        (i === index && g.approvalState === "pending"
                                            ? tr("Awaiting decision")
                                            : g.approvalState === "rejected"
                                              ? tr("Not reached")
                                              : tr("Waiting"))}
                                </Tag>
                                {step.decidedAt && <small>{nice(step.decidedAt)}</small>}
                                {step.comment && <p>{step.comment}</p>}
                            </div>
                        </div>
                    ))}
                    {g.canDecide && (
                        <div className="request-decision">
                            <Input.TextArea
                                aria-label={tr("Decision comment")}
                                placeholder={tr("Add a comment (required for rejection)")}
                                rows={3}
                                maxLength={1000}
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                disabled={busy}
                            />
                            <Space wrap>
                                <Popconfirm
                                    title={tr("Approve this request?")}
                                    onConfirm={() => decide("approved")}
                                >
                                    <Button type="primary" loading={busy}>
                                        {tr("Approve")}
                                    </Button>
                                </Popconfirm>
                                <Popconfirm
                                    title={tr("Reject this request?")}
                                    description="The request cannot leave Open. A new submission is required."
                                    onConfirm={() => decide("rejected")}
                                >
                                    <Button danger disabled={!comment.trim()} loading={busy}>
                                        {tr("Reject")}
                                    </Button>
                                </Popconfirm>
                            </Space>
                        </div>
                    )}
                    {g.canReassign && (
                        <div className="request-decision">
                            <strong>{tr("Replace current approver")}</strong>
                            <p className="request-muted">
                                The ticket owner must share the ticket with the new approver first.
                            </p>
                            <Select
                                aria-label={tr("Replacement approver")}
                                showSearch
                                optionFilterProp="label"
                                value={replacement}
                                disabled={busy}
                                options={members
                                    .filter((m) => !g.steps.some((s) => s.userId === m.id))
                                    .map((m) => ({ value: m.id, label: m.fullName }))}
                                onChange={setReplacement}
                                placeholder={tr("Choose replacement")}
                            />
                            <Button
                                disabled={!replacement}
                                loading={busy}
                                onClick={() => void reassign()}
                            >
                                {tr("Replace approver")}
                            </Button>
                        </div>
                    )}
                </>
            )}
            {(g.response || g.resolution) && (
                <>
                    <h3>{tr("Service level targets")}</h3>
                    {g.response && <Clock label={tr("First review")} value={g.response} />}
                    {g.resolution && <Clock label={tr("First completion")} value={g.resolution} />}
                    <p className="request-muted">
                        {g.policy.sla?.calendar
                            ? tr("Working hours calendar")
                            : tr("24/7 calendar")}{" "}
                        · first review and first completion are retained if reopened.
                    </p>
                </>
            )}
        </section>
    );
}
