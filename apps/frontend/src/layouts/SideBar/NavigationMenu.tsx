import { Link, useLocation } from "react-router-dom";
import { navigation } from "../../config/Navigation";

type Props = { collapsed?: boolean; onNavigate?: () => void };

export function NavigationMenu({ collapsed = false, onNavigate }: Props) {
    const { pathname } = useLocation();

    return (
        <nav className="navigation">
            <ul className="navigation-list">
                {navigation.map((item) => (
                    <li
                        key={item.href}
                        className={`navigation-item ${pathname === item.href || pathname.startsWith(item.href + "/") ? "active" : ""}`}
                    >
                        <Link
                            aria-current={
                                pathname === item.href || pathname.startsWith(item.href + "/")
                                    ? "page"
                                    : undefined
                            }
                            to={item.href}
                            onClick={onNavigate}
                            aria-label={item.label}
                        >
                            <img src={item.icon} alt="" className="navigation__icon" />
                            {!collapsed && <span className="navigation__name">{item.label}</span>}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
