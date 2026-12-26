import { Button, Space } from "antd";
import { FileTextOutlined, AppstoreOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import type { TaskWorkspace } from "@ticket/shared";
import { SpaceSettings } from "./SpaceSettings";
export function SpaceNavigation({
    space,
    active,
}: {
    space: TaskWorkspace;
    active: "tasks" | "pages";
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
                <Link to={"/spaces/" + space.id + "/pages"}>
                    <Button
                        type={active === "pages" ? "primary" : "default"}
                        icon={<FileTextOutlined />}
                    >
                        Pages
                    </Button>
                </Link>
            </Space>
            <SpaceSettings space={space} />
        </div>
    );
}
