import { FolderOpenOutlined } from "@ant-design/icons";
import { Link, useLocation } from "react-router-dom";
import { navigation } from "../../config/Navigation";
import { useWorkspaces } from "../../features/spaces/WorkspaceContext";

type Props = { collapsed?: boolean; onNavigate?: () => void };

export function NavigationMenu({ collapsed = false, onNavigate }: Props) {
    const { pathname } = useLocation();
    const { workspaces } = useWorkspaces();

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
                                >
                                    <img src={item.icon} alt="" className="navigation__icon" />
                                    {!collapsed && (
                                        <span className="navigation__name">{item.label}</span>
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
