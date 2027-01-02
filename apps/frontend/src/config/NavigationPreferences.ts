import { getNavigationGroup, navigation, navigationGroups } from "./Navigation.ts";
import type { NavigationGroupId } from "./Navigation.ts";

export type NavigationSection = NavigationGroupId | "favorites";
export interface NavigationPreferences {
    collapsed: boolean;
    openGroups: NavigationSection[];
    spacesOpen: boolean;
    favorites: string[];
}

export const MAX_FAVORITES = 80;
const pages = new Set(navigation.map((item) => item.href));
const sections = new Set<NavigationSection>([
    "favorites",
    ...navigationGroups.map((group) => group.id),
]);

export function navigationStorageKey(accountId: string) {
    return "tm-navigation-v1:" + accountId;
}

export function defaultNavigationPreferences(): NavigationPreferences {
    return {
        collapsed: false,
        openGroups: ["workspace", "favorites", "projects"],
        spacesOpen: true,
        favorites: [],
    };
}

export function isFavoritePath(value: unknown): value is string {
    return (
        typeof value === "string" &&
        (pages.has(value) || /^\/spaces\/[a-z0-9-]{1,64}$/i.test(value))
    );
}

export function parseNavigationPreferences(raw: string | null): NavigationPreferences {
    const fallback = defaultNavigationPreferences();
    if (!raw) return fallback;
    try {
        const value: unknown = JSON.parse(raw);
        if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
        const saved = value as Record<string, unknown>;
        return {
            collapsed: typeof saved.collapsed === "boolean" ? saved.collapsed : fallback.collapsed,
            openGroups: Array.isArray(saved.openGroups)
                ? [
                      ...new Set(
                          saved.openGroups.filter((id): id is NavigationSection =>
                              sections.has(id),
                          ),
                      ),
                  ]
                : fallback.openGroups,
            spacesOpen:
                typeof saved.spacesOpen === "boolean" ? saved.spacesOpen : fallback.spacesOpen,
            favorites: Array.isArray(saved.favorites)
                ? [...new Set(saved.favorites.filter(isFavoritePath))].slice(0, MAX_FAVORITES)
                : fallback.favorites,
        };
    } catch {
        return fallback;
    }
}

export function toggleNavigationGroup(
    prefs: NavigationPreferences,
    group: NavigationSection,
): NavigationPreferences {
    return {
        ...prefs,
        openGroups: prefs.openGroups.includes(group)
            ? prefs.openGroups.filter((id) => id !== group)
            : [...prefs.openGroups, group],
    };
}

export function toggleNavigationFavorite(
    prefs: NavigationPreferences,
    href: string,
): NavigationPreferences {
    if (!isFavoritePath(href)) return prefs;
    if (prefs.favorites.includes(href)) {
        return { ...prefs, favorites: prefs.favorites.filter((path) => path !== href) };
    }
    if (prefs.favorites.length >= MAX_FAVORITES) return prefs;
    return {
        ...prefs,
        favorites: [...prefs.favorites, href],
        openGroups: prefs.openGroups.includes("favorites")
            ? prefs.openGroups
            : [...prefs.openGroups, "favorites"],
    };
}

// Reveal an actual destination on navigation, not every render: the user can still close its group.
export function revealNavigation(
    prefs: NavigationPreferences,
    pathname: string,
): NavigationPreferences {
    const group = getNavigationGroup(pathname);
    const openGroups =
        group && !prefs.openGroups.includes(group)
            ? [...prefs.openGroups, group]
            : prefs.openGroups;
    const spacesOpen = prefs.spacesOpen || pathname.startsWith("/spaces/");
    return openGroups === prefs.openGroups && spacesOpen === prefs.spacesOpen
        ? prefs
        : { ...prefs, openGroups, spacesOpen };
}

// Space shortcuts are resolved only using the currently authorized Workspace API response.
// A missing or loading space must never reveal a name or create a link from stored data.
export function visibleFavoritePaths(favorites: readonly string[], spacePaths: readonly string[]) {
    const allowed = new Set([...pages, ...spacePaths.filter(isFavoritePath)]);
    return favorites.filter((href) => isFavoritePath(href) && allowed.has(href));
}
