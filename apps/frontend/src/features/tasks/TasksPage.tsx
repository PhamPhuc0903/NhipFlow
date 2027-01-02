import { useLocale } from "../../i18n/LocaleContext";
import { Alert, Button, Result, Spin } from "antd";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { TicketBoard } from "./TicketBoard";
import "./Tasks.css";

export default function TasksPage() {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const { spaceId } = useParams();
    const { workspaces, error, reload } = useWorkspaces();
    const workspace = workspaces?.find((space) => space.id === spaceId);
    const unavailable = Boolean(spaceId && workspaces && !workspace);

    return (
        <section className="tasks-page">
            <div className="tm-page-heading">
                <div>
                    <h1>{workspace?.name ?? (spaceId ? tr("Space") : tr("Tasks"))}</h1>
                    <p className="tm-page-subtitle">
                        {workspace
                            ? tr("Tickets in this space")
                            : tr("Manage tickets across your spaces")}
                    </p>
                </div>
            </div>
            {workspace && <SpaceNavigation space={workspace} active="tasks" />}
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={reload}>{tr("Retry")}</Button>}
                />
            )}
            {!workspaces || error ? (
                !error && <Spin className="tasks-loading" />
            ) : unavailable ? (
                <Result
                    status="404"
                    title={tr("Space not found")}
                    extra={<Link to="/spaces">{tr("Back to Spaces")}</Link>}
                />
            ) : (
                account && (
                    <TicketBoard
                        key={spaceId ?? "all"}
                        workspaceId={spaceId}
                        workspaces={workspaces}
                        accountId={account.id}
                    />
                )
            )}
        </section>
    );
}
