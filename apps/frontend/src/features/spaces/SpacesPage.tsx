import { FolderOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Button, Empty, Spin } from "antd";
import { Link, useNavigate } from "react-router-dom";
import { NewSpaceButton } from "./NewSpaceButton";
import { useWorkspaces } from "./WorkspaceContext";
import "./Spaces.css";

export default function SpacesPage() {
    const { workspaces, error, reload } = useWorkspaces();
    const navigate = useNavigate();
    return (
        <section className="spaces-page">
            <div className="spaces-heading">
                <h1>Spaces</h1>
                {workspaces && (
                    <NewSpaceButton onCreated={(space) => navigate("/spaces/" + space.id)} />
                )}
            </div>
            {error && (
                <Alert
                    type="error"
                    showIcon
                    title={error}
                    action={<Button onClick={reload}>Retry</Button>}
                />
            )}
            {!workspaces ? (
                !error && <Spin />
            ) : workspaces.length ? (
                <div className="spaces-grid">
                    {workspaces.map((space) => (
                        <Link className="space-card" key={space.id} to={"/spaces/" + space.id}>
                            <FolderOutlined className="space-card-icon" aria-hidden />
                            <div className="space-card-info">
                                <strong>{space.name}</strong>
                                <span>{space.role}</span>
                            </div>
                            <RightOutlined aria-hidden />
                        </Link>
                    ))}
                </div>
            ) : (
                <Empty description="No spaces yet" />
            )}
        </section>
    );
}
