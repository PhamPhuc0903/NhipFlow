import { Button, Tooltip } from "antd";
import "./SideBar.css";
import { LeftOutlined, RightOutlined, CheckSquareFilled } from "@ant-design/icons";
import { NavigationMenu } from "./NavigationMenu";
import { useAuth } from "../../features/auth/AuthContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";

interface SideBarProps {
    collapsed: boolean;
    onToggle: () => void;
}

export const SideBar = ({ collapsed, onToggle }: SideBarProps) => {
    const { account } = useAuth();
    const isTablet = useMediaQuery("(min-width: 768px) and (max-width: 1199px)");

    return (
        <aside
            className={`sidebar ${collapsed ? "sidebar-collapsed" : ""}`}
            style={{ width: collapsed ? 65 : isTablet ? 208 : 236 }}
        >
            <div className="sidebar-toggle">
                {!collapsed && (
                    <div className="sidebar-workspace">
                        <div className="workspace-image">
                            <CheckSquareFilled />
                        </div>
                        <div className="workspace-info">
                            <p className="workspace-name">Ticket Management</p>
                            <p className="workspace-member" title={account?.fullName}>
                                {account?.fullName ?? "Workspace"}
                            </p>
                        </div>
                    </div>
                )}
                <Tooltip
                    title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    placement="right"
                >
                    <Button
                        type="text"
                        size="small"
                        className="sidebar-collapse"
                        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                        onClick={onToggle}
                        icon={collapsed ? <RightOutlined /> : <LeftOutlined />}
                    />
                </Tooltip>
            </div>
            <div className="sidebar-navigation">
                {!collapsed && <h4 className="navigation_block-name">Workspace</h4>}
                <NavigationMenu collapsed={collapsed} />
            </div>
        </aside>
    );
};
