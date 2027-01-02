export type NavigationItem = { label: string; href: string };
export type NavigationGroupId =
    "workspace" | "projects" | "service" | "collaboration" | "configuration";
export type NavigationGroup = {
    id: NavigationGroupId;
    label: string;
    items: readonly NavigationItem[];
};

export const navigationGroups: readonly NavigationGroup[] = [
    {
        id: "workspace",
        label: "Workspace",
        items: [
            { label: "Overview", href: "/dashboard" },
            { label: "My Work", href: "/my-work" },
            { label: "Notifications", href: "/notifications" },
            { label: "Schedule", href: "/schedule" },
        ],
    },
    {
        id: "projects",
        label: "Project management",
        items: [
            { label: "Tasks", href: "/tasks" },
            { label: "Spaces", href: "/spaces" },
            { label: "Portfolio", href: "/portfolio" },
            { label: "Workload", href: "/workload" },
            { label: "Timeline", href: "/timeline" },
            { label: "Reports", href: "/reports" },
        ],
    },
    {
        id: "service",
        label: "Service management",
        items: [
            { label: "Requests", href: "/requests" },
            { label: "Service desk", href: "/service-desk" },
            { label: "Incidents", href: "/incidents" },
            { label: "Changes & releases", href: "/changes" },
            { label: "Inventory", href: "/inventory" },
            { label: "Customer portal", href: "/portal" },
        ],
    },
    {
        id: "collaboration",
        label: "Collaboration",
        items: [
            { label: "Space chat", href: "/chat" },
            { label: "Pages", href: "/pages" },
            { label: "Knowledge base", href: "/knowledge" },
            { label: "Recents", href: "/recents" },
        ],
    },
    {
        id: "configuration",
        label: "Configuration",
        items: [
            { label: "Custom Fields", href: "/fields" },
            { label: "Integrations", href: "/integrations" },
            { label: "Workflows", href: "/workflows" },
            { label: "Data management", href: "/data" },
        ],
    },
];

// Shared by breadcrumbs and the command palette, so every page stays discoverable.
export const navigation = navigationGroups.flatMap((group) => group.items);

export function isNavigationPath(pathname: string, href: string) {
    return pathname === href || pathname.startsWith(href + "/");
}

export function getNavigationGroup(pathname: string) {
    return navigationGroups.find((group) =>
        group.items.some((item) => isNavigationPath(pathname, item.href)),
    )?.id;
}
