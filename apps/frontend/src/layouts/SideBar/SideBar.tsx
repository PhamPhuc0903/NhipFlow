import { useLocale } from "../../i18n/LocaleContext";
import { Button, Tooltip } from "antd";
import "./SideBar.css";
import { LeftOutlined, RightOutlined, CheckSquareFilled } from "@ant-design/icons";
import { NavigationMenu } from "./NavigationMenu";
import type { NavigationState } from "./NavigationMenu";
import { useAuth } from "../../features/auth/AuthContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";

interface SideBarProps extends NavigationState {
    collapsed: boolean;
    onToggle: () => void;
}

export const SideBar = ({
    collapsed,
    onToggle,
    preferences,
    onPreferencesChange,
}: SideBarProps) => {
    const { t: tr } = useLocale();
    const { account } = useAuth();
    const isTablet = useMediaQuery("(min-width: 768px) and (max-width: 1199px)");

    return (
        <aside
            className={`sidebar ${collapsed ? "sidebar-collapsed" : ""}`}
            style={{ width: collapsed ? 64 : isTablet ? 228 : 252 }}
        >
            <div className="sidebar-toggle">
                <div className="sidebar-workspace">
                    <div className="workspace-image" aria-hidden="true">
                        <CheckSquareFilled />
                    </div>
                    {!collapsed && (
                        <div className="workspace-info">
                            <p className="workspace-name">NhipFlow</p>
                            <p className="workspace-member" title={account?.fullName}>
                                {account?.fullName ?? tr("Workspace")}
                            </p>
                        </div>
                    )}
                </div>
                <Tooltip
                    title={collapsed ? tr("Expand sidebar") : tr("Collapse sidebar")}
                    placement="right"
                >
                    <Button
                        type="text"
                        className="sidebar-collapse"
                        aria-label={collapsed ? tr("Expand sidebar") : tr("Collapse sidebar")}
                        aria-expanded={!collapsed}
                        onClick={onToggle}
                        icon={collapsed ? <RightOutlined /> : <LeftOutlined />}
                    />
                </Tooltip>
            </div>
            <div className="sidebar-navigation">
                <NavigationMenu
                    collapsed={collapsed}
                    preferences={preferences}
                    onPreferencesChange={onPreferencesChange}
                />
            </div>
        </aside>
    );
};
