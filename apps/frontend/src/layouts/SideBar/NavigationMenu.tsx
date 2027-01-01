import { Badge } from "antd";
import { useEffect, useState } from "react";
import { unreadCount } from "../../features/notifications/NotificationApi";
import {
    FormOutlined,
    WarningOutlined,
    HddOutlined,
    CustomerServiceOutlined,
    GlobalOutlined,
    DatabaseOutlined,
    ApiOutlined,
    DashboardOutlined,
    MessageOutlined,
    CheckSquareOutlined,
    TeamOutlined,
    BarChartOutlined,
    ThunderboltOutlined,
    SlidersOutlined,
    BarsOutlined,
    FolderOpenOutlined,
    FileTextOutlined,
    ClockCircleOutlined,
    BellOutlined,
    AppstoreOutlined,
    FolderOutlined,
    CalendarOutlined,
    BranchesOutlined,
    ProjectOutlined,
    BookOutlined,
} from "@ant-design/icons";
import { Link, useLocation } from "react-router-dom";
import { navigation } from "../../config/Navigation";
import { useWorkspaces } from "../../features/spaces/WorkspaceContext";

type Props = { collapsed?: boolean; onNavigate?: () => void };

export function NavigationMenu({ collapsed = false, onNavigate }: Props) {
    const { pathname } = useLocation();
    const { workspaces } = useWorkspaces();
    const [count, setCount] = useState(0);
    useEffect(() => {
        let controller: AbortController;
        function load() {
            controller?.abort();
            controller = new AbortController();
            unreadCount(controller.signal)
                .then(setCount)
                .catch(() => {});
        }
        load();
        const timer = window.setInterval(load, 10000);
        window.addEventListener("tm-notifications-changed", load);
        return () => {
            controller?.abort();
            window.clearInterval(timer);
            window.removeEventListener("tm-notifications-changed", load);
        };
    }, []);

    return (
        <nav className="navigation">
            <ul className="navigation-list">
                {navigation.map((item) => {
                    const isSpaces = item.href === "/spaces";
                    const active =
                        pathname === item.href ||
                        ((!isSpaces || collapsed) && pathname.startsWith(item.href + "/"));
                    return (
                        <li key={item.href} className="navigation-group">
                            <div className={`navigation-item ${active ? "active" : ""}`}>
                                <Link
                                    aria-current={active ? "page" : undefined}
                                    to={item.href}
                                    onClick={onNavigate}
                                    aria-label={item.label}
                                    title={item.label}
                                >
                                    {item.href === "/dashboard" ? (
                                        <DashboardOutlined />
                                    ) : item.href === "/my-work" ? (
                                        <CheckSquareOutlined />
                                    ) : item.href === "/chat" ? (
                                        <MessageOutlined />
                                    ) : item.href === "/portfolio" ? (
                                        <ProjectOutlined />
                                    ) : item.href === "/changes" ? (
                                        <BranchesOutlined />
                                    ) : item.href === "/inventory" ? (
                                        <HddOutlined />
                                    ) : item.href === "/incidents" ? (
                                        <WarningOutlined />
                                    ) : item.href === "/service-desk" ? (
                                        <CustomerServiceOutlined />
                                    ) : item.href === "/portal" ? (
                                        <GlobalOutlined />
                                    ) : item.href === "/requests" ? (
                                        <FormOutlined />
                                    ) : item.href === "/workload" ? (
                                        <TeamOutlined />
                                    ) : item.href === "/timeline" ? (
                                        <BarsOutlined />
                                    ) : item.href === "/fields" ? (
                                        <SlidersOutlined />
                                    ) : item.href === "/integrations" ? (
                                        <ApiOutlined />
                                    ) : item.href === "/workflows" ? (
                                        <ThunderboltOutlined />
                                    ) : item.href === "/data" ? (
                                        <DatabaseOutlined />
                                    ) : item.href === "/reports" ? (
                                        <BarChartOutlined />
                                    ) : item.href === "/knowledge" ? (
                                        <BookOutlined />
                                    ) : item.href === "/pages" ? (
                                        <FileTextOutlined />
                                    ) : item.href === "/recents" ? (
                                        <ClockCircleOutlined />
                                    ) : item.href === "/notifications" ? (
                                        <BellOutlined />
                                    ) : item.href === "/tasks" ? (
                                        <AppstoreOutlined />
                                    ) : item.href === "/spaces" ? (
                                        <FolderOutlined />
                                    ) : (
                                        <CalendarOutlined />
                                    )}
                                    {!collapsed && (
                                        <span className="navigation__name">{item.label}</span>
                                    )}
                                    {item.href === "/notifications" && count > 0 && (
                                        <Badge count={count} size="small" />
                                    )}
                                </Link>
                            </div>
                            {isSpaces && !collapsed && !!workspaces?.length && (
                                <ul className="navigation-spaces">
                                    {workspaces.map((space) => {
                                        const path = "/spaces/" + space.id;
                                        const selected =
                                            pathname === path || pathname.startsWith(path + "/");
                                        return (
                                            <li
                                                key={space.id}
                                                className={`navigation-item navigation-space ${selected ? "active" : ""}`}
                                            >
                                                <Link
                                                    to={path}
                                                    aria-current={selected ? "page" : undefined}
                                                    aria-label={space.name}
                                                    onClick={onNavigate}
                                                    title={space.name}
                                                >
                                                    <FolderOpenOutlined aria-hidden />
                                                    <span className="navigation__name">
                                                        {space.name}
                                                    </span>
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
