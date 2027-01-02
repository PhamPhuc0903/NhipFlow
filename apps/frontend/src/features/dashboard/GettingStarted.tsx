import { useLocale } from "../../i18n/LocaleContext";
import {
    CheckCircleFilled,
    CloseOutlined,
    FolderOutlined,
    PlusOutlined,
    TeamOutlined,
    UnorderedListOutlined,
} from "@ant-design/icons";
import { Button, Progress } from "antd";
import type { ManagedMember, TaskWorkspace } from "@ticket/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useLiveRevision } from "../realtime/LiveStore";
import { QuickCreate } from "../personal/QuickCreate";
import { NewSpaceButton } from "../spaces/NewSpaceButton";
import { SpaceSettings } from "../spaces/SpaceSettings";
import { spaceApi } from "../spaces/SpaceApi";
import { setupProgress } from "./Onboarding";
import "./GettingStarted.css";

function Step({
    done,
    icon,
    title,
    description,
    action,
    optional,
}: {
    done: boolean;
    icon: ReactNode;
    title: string;
    description: string;
    action?: ReactNode;
    optional?: boolean;
}) {
    const { t: tr } = useLocale();
    return (
        <li className="setup-step">
            <span className={"setup-step-icon" + (done ? " is-done" : "")} aria-hidden="true">
                {done ? <CheckCircleFilled /> : icon}
            </span>
            <div className="setup-step-copy">
                <h3>{title}</h3>
                <p>{description}</p>
                <small>{done ? tr("Complete") : optional ? tr("Optional") : tr("To do")}</small>
            </div>
            {action && <div className="setup-step-action">{action}</div>}
        </li>
    );
}

export function GettingStarted({
    spaces,
    ticketCount,
    accountId,
    onKeepOpen,
    onDismiss,
    onTicketCreated,
}: {
    spaces: TaskWorkspace[];
    ticketCount: number;
    accountId: string;
    onKeepOpen: () => void;
    onDismiss: () => void;
    onTicketCreated: () => void;
}) {
    const { t: tr } = useLocale();
    const progress = setupProgress(spaces, ticketCount);
    const managedSpace = spaces.find((s) => s.id === progress.manageableSpaceId);
    const managedId = managedSpace?.id;
    const [memberResult, setMemberResult] = useState<{
        space: string;
        rows: ManagedMember[] | null;
    }>();
    const [revision, setRevision] = useState(0);
    const [creating, setCreating] = useState(false);
    const live = useLiveRevision();
    useEffect(() => {
        if (!managedId) return;
        const c = new AbortController();
        spaceApi
            .members(managedId, c.signal)
            .then((rows) => {
                if (!c.signal.aborted) setMemberResult({ space: managedId, rows });
            })
            .catch(() => {
                if (!c.signal.aborted) setMemberResult({ space: managedId, rows: null });
            });
        return () => c.abort();
    }, [managedId, live, revision]);
    const members = memberResult?.space === managedId ? memberResult?.rows : undefined;
    const hasTeammate = members?.some((member) => member.id !== accountId) ?? false;

    return (
        <section className="setup-guide" aria-labelledby="setup-title">
            <div className="setup-heading">
                <div>
                    <h2 id="setup-title">
                        {progress.completed === 2
                            ? tr("You’re ready to work")
                            : tr("Get started with NhipFlow")}
                    </h2>
                    <p>
                        {tr(
                            "Set up a Space and your first ticket. Working with a team is optional.",
                        )}
                    </p>
                </div>
                <Button
                    type="text"
                    icon={<CloseOutlined />}
                    onClick={onDismiss}
                    aria-label={tr("Dismiss setup guide")}
                />
            </div>
            <div className="setup-progress">
                <Progress
                    percent={progress.completed * 50}
                    showInfo={false}
                    aria-label={tr("Workspace setup progress")}
                    strokeColor="var(--tm-brand)"
                />
                <span role="status">
                    {progress.completed} {tr("of 2 steps complete")}
                </span>
            </div>
            <ul className="setup-steps">
                <Step
                    done={progress.hasSpace}
                    icon={<FolderOutlined />}
                    title={tr("Set up a Space")}
                    description={tr("Keep related tickets, notes and teammates together.")}
                    action={
                        progress.hasSpace ? (
                            <Link to="/spaces">{tr("View spaces")}</Link>
                        ) : (
                            <NewSpaceButton
                                type="primary"
                                label={tr("Create a space")}
                                onCreated={onKeepOpen}
                            />
                        )
                    }
                />
                <Step
                    done={progress.hasTicket}
                    icon={<UnorderedListOutlined />}
                    title={tr("Start tracking work")}
                    description={
                        progress.hasTicket
                            ? tr("You have access to work tracked in your workspace.")
                            : progress.writableSpaceId
                              ? tr(
                                    "Create a ticket with a clear title and optional assignee or due date.",
                                )
                              : tr("A Space with write access is needed to create a ticket.")
                    }
                    action={
                        progress.hasTicket ? (
                            <Link to="/tasks">{tr("View tasks")}</Link>
                        ) : progress.writableSpaceId ? (
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => {
                                    onKeepOpen();
                                    setCreating(true);
                                }}
                            >
                                {tr("Create a ticket")}
                            </Button>
                        ) : progress.hasSpace ? (
                            <Link to="/spaces">{tr("Browse spaces")}</Link>
                        ) : undefined
                    }
                />
                <Step
                    done={hasTeammate}
                    optional
                    icon={<TeamOutlined />}
                    title={tr("Work with a teammate")}
                    description={
                        managedSpace
                            ? members === null
                                ? tr("Could not check members. Open member settings to retry.")
                                : hasTeammate
                                  ? "A teammate has access to " + managedSpace.name + "."
                                  : "Add a registered NhipFlow user to " + managedSpace.name + "."
                            : tr("Space owners and admins can manage members.")
                    }
                    action={
                        managedSpace ? (
                            <SpaceSettings
                                space={managedSpace}
                                label={hasTeammate ? tr("View members") : tr("Add teammate")}
                                onClose={() => setRevision((n) => n + 1)}
                            />
                        ) : undefined
                    }
                />
            </ul>
            {creating && (
                <QuickCreate
                    onClose={() => setCreating(false)}
                    onCreated={onTicketCreated}
                    preferredSpaceId={progress.writableSpaceId}
                />
            )}
        </section>
    );
}
