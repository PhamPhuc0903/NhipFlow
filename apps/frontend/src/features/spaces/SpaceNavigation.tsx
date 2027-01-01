import { Button, Space } from "antd";
import {
    LineChartOutlined,
    TeamOutlined,
    FileTextOutlined,
    AppstoreOutlined,
    RocketOutlined,
    ThunderboltOutlined,
    BarsOutlined,
    SlidersOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import type { TaskWorkspace } from "@ticket/shared";
import { SpaceSettings } from "./SpaceSettings";
import { SpaceWorkflowButton } from "../spaceWorkflows/SpaceWorkflowEditor";
export function SpaceNavigation({
    space,
    active,
}: {
    space: TaskWorkspace;
    active: "tasks" | "pages" | "plan" | "analytics" | "workload";
}) {
    return (
        <div className="tm-space-navigation">
            <Space wrap>
                <Link to={"/spaces/" + space.id}>
                    <Button
                        type={active === "tasks" ? "primary" : "default"}
                        icon={<AppstoreOutlined />}
                    >
                        Tasks
                    </Button>
                </Link>
                <Link to={"/spaces/" + space.id + "/plan"}>
                    <Button
                        type={active === "plan" ? "primary" : "default"}
                        icon={<RocketOutlined />}
                    >
                        Planning
                    </Button>
                </Link>
                <Link to={"/spaces/" + space.id + "/analytics"}>
                    <Button
                        type={active === "analytics" ? "primary" : "default"}
                        icon={<LineChartOutlined />}
                    >
                        Analytics
                    </Button>
                </Link>
                <Link to={"/workload?space=" + space.id}>
                    <Button
                        type={active === "workload" ? "primary" : "default"}
                        icon={<TeamOutlined />}
                    >
                        Workload
                    </Button>
                </Link>
                <Link to={"/spaces/" + space.id + "/pages"}>
                    <Button
                        type={active === "pages" ? "primary" : "default"}
                        icon={<FileTextOutlined />}
                    >
                        Pages
                    </Button>
                </Link>
                <Link to={"/timeline?space=" + space.id}>
                    <Button icon={<BarsOutlined />}>Timeline</Button>
                </Link>
                <Link to={"/fields?space=" + space.id}>
                    <Button icon={<SlidersOutlined />}>Fields</Button>
                </Link>
                <Link to={"/workflows?space=" + space.id}>
                    <Button icon={<ThunderboltOutlined />}>Workflows</Button>
                </Link>
            </Space>
            <Space wrap>
                {(space.role === "owner" || space.role === "admin") && (
                    <SpaceWorkflowButton space={space.id} name={space.name} />
                )}
                <SpaceSettings space={space} />
            </Space>
        </div>
    );
}
