import { Button } from "antd";
import "./SideBar.css";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { WorkspaceIcon } from "../../assets";
import { NavigationMenu } from "./NavigationMenu";
import { useAuth } from "../../features/auth/AuthContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";

interface SideBarProps {
    collapsed: boolean; // trạng thái thu gọn: true / false
    onToggle: () => void;
}

export const SideBar = ({ collapsed, onToggle }: SideBarProps) => {
    const { account } = useAuth();
    const isTablet = useMediaQuery("(min-width: 744px) and (max-width: 1199px)");

    const collapsedWidth = 72;
    const expandWidth = isTablet ? 220 : 260;

    return (
        <aside
            className="sidebar"
            style={{
                width: collapsed ? collapsedWidth : expandWidth,
                backgroundColor: collapsed ? "#91C9D7" : "#fff",
            }}
        >
            <div className="sidebar-toggle">
                {!collapsed && (
                    <div className="sidebar-workspace">
                        <div className="workspace-image">
                            <img src={WorkspaceIcon} alt="" /> {/* workspace logo */}
                        </div>
                        <div className="workspace-info">
                            <p className="workspace-name">Workspace</p> {/* workspace name */}
                            <p className="workspace-member" title={account?.fullName}>
                                {account?.fullName}
                            </p>
                        </div>
                    </div>
                )}

                <Button
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    onClick={onToggle}
                    icon={
                        collapsed ? (
                            <RightOutlined style={{ fontSize: 12 }} />
                        ) : (
                            <LeftOutlined style={{ fontSize: 12 }} />
                        )
                    }
                    style={{
                        backgroundColor: "#fbfbfb",
                        color: "#374151",
                        borderColor: "#E5E7EB",
                        borderRadius: "8px",
                    }}
                />
            </div>

            <div className="sidebar-navigation">
                {!collapsed && <h4 className="navigation_block-name">Navigation</h4>}
                <NavigationMenu collapsed={collapsed} />
            </div>
        </aside>
    );
};
