import { useLocale } from "../../i18n/LocaleContext";
import { Badge, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { useEffect, useId, useRef, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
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
    StarOutlined,
    StarFilled,
    DownOutlined,
    RightOutlined,
    SettingOutlined,
} from "@ant-design/icons";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
    getNavigationGroup,
    isNavigationPath,
    navigation,
    navigationGroups,
} from "../../config/Navigation";
import type { NavigationItem } from "../../config/Navigation";
import {
    MAX_FAVORITES,
    toggleNavigationFavorite,
    toggleNavigationGroup,
    visibleFavoritePaths,
} from "../../config/NavigationPreferences";
import type { NavigationPreferences, NavigationSection } from "../../config/NavigationPreferences";
import { useWorkspaces } from "../../features/spaces/WorkspaceContext";

const pageIcons = {
    "/dashboard": DashboardOutlined,
    "/my-work": CheckSquareOutlined,
    "/chat": MessageOutlined,
    "/portfolio": ProjectOutlined,
    "/changes": BranchesOutlined,
    "/inventory": HddOutlined,
    "/incidents": WarningOutlined,
    "/service-desk": CustomerServiceOutlined,
    "/portal": GlobalOutlined,
    "/requests": FormOutlined,
    "/workload": TeamOutlined,
    "/timeline": BarsOutlined,
    "/fields": SlidersOutlined,
    "/integrations": ApiOutlined,
    "/workflows": ThunderboltOutlined,
    "/data": DatabaseOutlined,
    "/reports": BarChartOutlined,
    "/knowledge": BookOutlined,
    "/pages": FileTextOutlined,
    "/recents": ClockCircleOutlined,
    "/notifications": BellOutlined,
    "/tasks": AppstoreOutlined,
    "/spaces": FolderOutlined,
    "/schedule": CalendarOutlined,
} as const;

const sectionIcons = {
    workspace: DashboardOutlined,
    favorites: StarOutlined,
    projects: ProjectOutlined,
    service: CustomerServiceOutlined,
    collaboration: TeamOutlined,
    configuration: SettingOutlined,
};

type Entry = NavigationItem & { role?: string };
export type NavigationState = {
    preferences: NavigationPreferences;
    onPreferencesChange: Dispatch<SetStateAction<NavigationPreferences>>;
};
type Props = NavigationState & { collapsed?: boolean; onNavigate?: () => void };

function ItemIcon({ href }: { href: string }) {
    const Icon = pageIcons[href as keyof typeof pageIcons] ?? FolderOpenOutlined;
    return <Icon aria-hidden />;
}

function NavigationSectionPanel({
    label,
    open,
    active,
    onToggle,
    children,
}: {
    label: string;
    open: boolean;
    active?: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const id = useId();
    return (
        <section className="navigation-section">
            <h2 className="navigation-section-heading">
                <button
                    type="button"
                    className={active && !open ? "navigation-section-active" : undefined}
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={onToggle}
                >
                    <span>{label}</span>
                    {open ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
                </button>
            </h2>
            <div id={id} hidden={!open}>
                {children}
            </div>
        </section>
    );
}

function RailGroup({
    label,
    section,
    items,
    active,
    selectedPath,
}: {
    label: string;
    section: NavigationSection;
    items: MenuProps["items"];
    active: boolean;
    selectedPath?: string;
}) {
    const [open, setOpen] = useState(false);
    const { pathname } = useLocation();
    const [previousPath, setPreviousPath] = useState(pathname);
    if (previousPath !== pathname) {
        setPreviousPath(pathname);
        setOpen(false);
    }
    const navigate = useNavigate();
    const trigger = useRef<HTMLButtonElement>(null);
    const Icon = sectionIcons[section];
    return (
        <Dropdown
            placement="rightTop"
            trigger={["click"]}
            autoFocus
            destroyOnHidden
            open={open}
            onOpenChange={setOpen}
            classNames={{ root: "navigation-rail-dropdown" }}
            menu={{
                items,
                "aria-label": label,
                selectable: true,
                selectedKeys: selectedPath ? [selectedPath] : [],
                onClick: ({ key }) => {
                    if (!key.startsWith("/")) return;
                    setOpen(false);
                    trigger.current?.focus();
                    navigate(key);
                },
            }}
        >
            <button
                type="button"
                ref={trigger}
                className={`navigation-rail-button ${active ? "active" : ""}`}
                title={label}
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
            >
                <Icon aria-hidden />
            </button>
        </Dropdown>
    );
}

export function NavigationMenu({
    collapsed = false,
    onNavigate,
    preferences,
    onPreferencesChange,
}: Props) {
    const { t: tr } = useLocale();
    const { pathname } = useLocation();
    const { workspaces, error } = useWorkspaces();
    const [count, setCount] = useState(0);
    const spacesId = useId();
    const navRef = useRef<HTMLElement>(null);
    useEffect(() => {
        let controller: AbortController;
        function load() {
            controller?.abort();
            controller = new AbortController();
            const signal = controller.signal;
            unreadCount(signal)
                .then((next) => {
                    if (!signal.aborted) setCount(next);
                })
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

    const localizedGroups = navigationGroups.map((group) => ({
        ...group,
        label: tr(group.label),
        items: group.items.map((entry) => ({ ...entry, label: tr(entry.label) })),
    }));
    const activeGroup = getNavigationGroup(pathname);
    const spaceEntries: Entry[] = (workspaces ?? []).map((space) => ({
        href: "/spaces/" + space.id,
        label: space.name,
        role: space.role,
    }));
    const entries = new Map<string, Entry>(
        [...navigation.map((entry) => ({ ...entry, label: tr(entry.label) })), ...spaceEntries].map(
            (entry) => [entry.href, entry],
        ),
    );
    const spacePaths = spaceEntries.map((entry) => entry.href);
    const visiblePaths = visibleFavoritePaths(preferences.favorites, spacePaths);
    const favorites = visiblePaths.flatMap((href) => {
        const entry = entries.get(href);
        return entry ? [entry] : [];
    });
    const currentSpace = spaceEntries.find((entry) => isNavigationPath(pathname, entry.href));
    const currentSpacePath = currentSpace?.href;
    useEffect(() => {
        const current = navRef.current?.querySelector<HTMLElement>(
            ".navigation-item.active, .navigation-section-active, .navigation-rail-button.active",
        );
        current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [pathname, currentSpacePath, collapsed]);

    const resolvedFavorites = (saved: readonly string[]) =>
        workspaces !== null && !error ? visibleFavoritePaths(saved, spacePaths) : [...saved];
    const favoriteCount =
        workspaces !== null && !error ? visiblePaths.length : preferences.favorites.length;
    const isOpen = (section: NavigationSection) => preferences.openGroups.includes(section);
    const toggleGroup = (section: NavigationSection) =>
        onPreferencesChange((old) => toggleNavigationGroup(old, section));

    function isActive(entry: Entry, childrenVisible = true) {
        if (entry.href === "/spaces" && currentSpace && childrenVisible) return false;
        return isNavigationPath(pathname, entry.href);
    }

    function notificationBadge(href: string) {
        return href === "/notifications" && count > 0 ? (
            <Badge
                count={count}
                size="small"
                title={tr("{count} unread notifications", { count })}
            />
        ) : null;
    }

    function row(entry: Entry, nested = false, childrenVisible = true, fromFavorites = false) {
        const active = isActive(entry, childrenVisible);
        const pinned = preferences.favorites.includes(entry.href);
        const limit = !pinned && favoriteCount >= MAX_FAVORITES;
        const label = entry.role ? entry.label + " · " + tr(entry.role) : entry.label;
        const action = pinned
            ? tr("Remove {name} from Favorites", { name: entry.label })
            : tr("Add {name} to Favorites", { name: entry.label });
        return (
            <div
                className={`navigation-item ${active ? "active" : ""} ${nested ? "navigation-space" : ""}`}
            >
                <Link
                    aria-current={
                        active ? (pathname === entry.href ? "page" : "location") : undefined
                    }
                    to={entry.href}
                    onClick={onNavigate}
                    aria-label={entry.label}
                    title={label}
                >
                    <ItemIcon href={entry.href} />
                    <span className="navigation__name">{entry.label}</span>
                    {notificationBadge(entry.href)}
                </Link>
                <button
                    type="button"
                    className={`navigation-favorite ${pinned ? "is-pinned" : ""}`}
                    aria-label={tr("Favorite {name}", { name: entry.label })}
                    aria-pressed={pinned}
                    title={
                        limit ? tr("Favorites limit reached. Remove one to add another.") : action
                    }
                    disabled={limit}
                    onClick={(event) => {
                        if (fromFavorites && pinned) {
                            event.currentTarget
                                .closest(".navigation-section")
                                ?.querySelector<HTMLButtonElement>(
                                    ".navigation-section-heading button",
                                )
                                ?.focus();
                        }
                        onPreferencesChange((old) =>
                            toggleNavigationFavorite(
                                { ...old, favorites: resolvedFavorites(old.favorites) },
                                entry.href,
                            ),
                        );
                    }}
                >
                    {pinned ? <StarFilled aria-hidden /> : <StarOutlined aria-hidden />}
                </button>
            </div>
        );
    }

    function renderGroupItems(items: readonly NavigationItem[]) {
        return (
            <ul className="navigation-list">
                {items.map((entry) => (
                    <li key={entry.href}>
                        {row(entry, false, preferences.spacesOpen)}
                        {entry.href === "/spaces" && spaceEntries.length > 0 && (
                            <div className="navigation-spaces-tree">
                                <button
                                    type="button"
                                    className="navigation-spaces-toggle"
                                    aria-expanded={preferences.spacesOpen}
                                    aria-controls={spacesId}
                                    onClick={() =>
                                        onPreferencesChange((old) => ({
                                            ...old,
                                            spacesOpen: !old.spacesOpen,
                                        }))
                                    }
                                >
                                    {preferences.spacesOpen ? (
                                        <DownOutlined aria-hidden />
                                    ) : (
                                        <RightOutlined aria-hidden />
                                    )}
                                    <span>{tr("Your spaces")}</span>
                                    <span className="navigation-space-count">
                                        {spaceEntries.length}
                                    </span>
                                </button>
                                <ul
                                    className="navigation-spaces"
                                    id={spacesId}
                                    hidden={!preferences.spacesOpen}
                                >
                                    {spaceEntries.map((space) => (
                                        <li key={space.href}>{row(space, true)}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        );
    }

    function menuItems(items: readonly Entry[]): MenuProps["items"] {
        return items.map((entry) => ({
            key: entry.href,
            label: (
                <span
                    title={entry.role ? entry.label + " · " + tr(entry.role) : entry.label}
                    className="navigation-rail-label"
                >
                    <ItemIcon href={entry.href} />
                    <span className="navigation-rail-text">{entry.label}</span>
                    {notificationBadge(entry.href)}
                </span>
            ),
        }));
    }

    function selectedPath(items: readonly Entry[]) {
        return items
            .filter((entry) => isNavigationPath(pathname, entry.href))
            .sort((a, b) => b.href.length - a.href.length)[0]?.href;
    }

    if (collapsed) {
        return (
            <nav
                ref={navRef}
                className="navigation navigation-rail"
                aria-label={tr("Workspace navigation")}
            >
                {localizedGroups[0].items.map((entry) => (
                    <Link
                        key={entry.href}
                        className={`navigation-rail-button ${isActive(entry) ? "active" : ""}`}
                        to={entry.href}
                        title={entry.label}
                        aria-label={entry.label}
                        aria-current={
                            isActive(entry)
                                ? pathname === entry.href
                                    ? "page"
                                    : "location"
                                : undefined
                        }
                        onClick={onNavigate}
                    >
                        <ItemIcon href={entry.href} />
                        {notificationBadge(entry.href)}
                    </Link>
                ))}
                <div className="navigation-rail-divider" />
                <RailGroup
                    key="favorites"
                    section="favorites"
                    label={tr("Favorites")}
                    items={
                        favorites.length
                            ? menuItems(favorites)
                            : [
                                  {
                                      key: "empty",
                                      disabled: true,
                                      label: tr("Expand sidebar to pin favorites"),
                                  },
                              ]
                    }
                    active={Boolean(selectedPath(favorites))}
                    selectedPath={selectedPath(favorites)}
                />
                {localizedGroups.slice(1).map((group) => {
                    const items =
                        group.id === "projects" ? [...group.items, ...spaceEntries] : group.items;
                    return (
                        <RailGroup
                            key={group.id}
                            section={group.id}
                            label={group.label}
                            items={
                                group.id === "projects" && spaceEntries.length
                                    ? [
                                          ...(menuItems(group.items) ?? []),
                                          { type: "divider" },
                                          {
                                              type: "group",
                                              label: tr("Your spaces"),
                                              children: menuItems(spaceEntries),
                                          },
                                      ]
                                    : menuItems(items)
                            }
                            active={activeGroup === group.id}
                            selectedPath={selectedPath(items)}
                        />
                    );
                })}
            </nav>
        );
    }

    return (
        <nav
            ref={navRef}
            className="navigation navigation-expanded"
            aria-label={tr("Workspace navigation")}
        >
            {localizedGroups.map((group) => (
                <div key={group.id}>
                    <NavigationSectionPanel
                        label={group.label}
                        open={isOpen(group.id)}
                        active={activeGroup === group.id}
                        onToggle={() => toggleGroup(group.id)}
                    >
                        {renderGroupItems(group.items)}
                    </NavigationSectionPanel>
                    {group.id === "workspace" && (
                        <NavigationSectionPanel
                            label={tr("Favorites")}
                            open={isOpen("favorites")}
                            active={Boolean(selectedPath(favorites))}
                            onToggle={() => toggleGroup("favorites")}
                        >
                            {favorites.length ? (
                                <ul className="navigation-list">
                                    {favorites.map((entry) => (
                                        <li key={entry.href}>{row(entry, false, true, true)}</li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="navigation-empty">
                                    {tr("Star a page or Space to pin it here.")}
                                </p>
                            )}
                        </NavigationSectionPanel>
                    )}
                </div>
            ))}
        </nav>
    );
}
