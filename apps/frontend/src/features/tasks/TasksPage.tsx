import { Alert, Button, Result, Spin, theme } from "antd";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useWorkspaces } from "../spaces/WorkspaceContext";
import { SpaceNavigation } from "../spaces/SpaceNavigation";
import { TicketBoard } from "./TicketBoard";
import "./Tasks.css";

export default function TasksPage() {
    const { account } = useAuth();
    const { spaceId } = useParams();
    const { workspaces, error, reload } = useWorkspaces();
    const { token } = theme.useToken();
    const workspace = workspaces?.find((space) => space.id === spaceId);
    const unavailable = Boolean(spaceId && workspaces && !workspace);

    return (
        <section
            className="tasks-page"
            style={{ background: token.colorBgContainer, color: token.colorText }}
        >
            <h1 className="tasks-page-label">{workspace?.name ?? (spaceId ? "Space" : "Tasks")}</h1>
            {workspace && <SpaceNavigation space={workspace} active="tasks" />}
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={reload}>Retry</Button>}
                />
            )}
            {!workspaces ? (
                !error && <Spin className="tasks-loading" />
            ) : unavailable ? (
                <Result
                    status="404"
                    title="Space not found"
                    extra={<Link to="/spaces">Back to Spaces</Link>}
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
