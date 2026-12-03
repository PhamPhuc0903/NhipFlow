import { Link, useLocation } from "react-router-dom";
import { NotificationIcon, TaskIcon, SpaceIcon, ScheduleIcon } from "../../assets";

const items = [
    { label: "Notification", href: "/notifications", icon: NotificationIcon },
    { label: "Tasks", href: "/tasks", icon: TaskIcon },
    { label: "Spaces", href: "/spaces", icon: SpaceIcon },
    { label: "Schedule", href: "/schedule", icon: ScheduleIcon },
];

type Props = { collapsed?: boolean; onNavigate?: () => void };

export function NavigationMenu({ collapsed = false, onNavigate }: Props) {
    const { pathname } = useLocation(); // từ "react-router-dom"

    return (
        <nav className="navigation">
            <ul className="navigation-list">
                {items.map((item) => (
                    <li
                        key={item.href}
                        className={`navigation-item ${pathname === item.href ? "active" : ""}`}
                    >
                        <Link to={item.href} onClick={onNavigate} aria-label={item.label}>
                            <img src={item.icon} alt="" className="navigation__icon" />
                            {!collapsed && <span className="navigation__name">{item.label}</span>}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
