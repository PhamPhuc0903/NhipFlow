import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
    navigation,
    navigationGroups,
    getNavigationGroup,
    isNavigationPath,
} from "../apps/frontend/src/config/Navigation.ts";
import {
    defaultNavigationPreferences,
    parseNavigationPreferences,
    navigationStorageKey,
    revealNavigation,
    toggleNavigationFavorite,
    toggleNavigationGroup,
    visibleFavoritePaths,
    MAX_FAVORITES,
} from "../apps/frontend/src/config/NavigationPreferences.ts";

test("each original navigation destination has exactly one group and a registered route", () => {
    const expected = [
        "/dashboard",
        "/notifications",
        "/my-work",
        "/chat",
        "/requests",
        "/service-desk",
        "/changes",
        "/inventory",
        "/incidents",
        "/portal",
        "/tasks",
        "/portfolio",
        "/workload",
        "/timeline",
        "/fields",
        "/integrations",
        "/workflows",
        "/reports",
        "/spaces",
        "/knowledge",
        "/pages",
        "/recents",
        "/data",
        "/schedule",
    ];
    const paths = navigation.map(({ href }) => href);
    assert.deepEqual([...paths].sort(), expected.sort());
    assert.equal(navigationGroups.length, 5);
    const app = readFileSync(new URL("../apps/frontend/src/App.tsx", import.meta.url), "utf8");
    for (const path of paths) assert.ok(app.includes('path="' + path + '"'), path);
});

test("detail routes belong to their actual navigation group, without prefix collisions", () => {
    assert.equal(getNavigationGroup("/tasks/tickets/123"), "projects");
    assert.equal(getNavigationGroup("/spaces/abc/plan"), "projects");
    assert.equal(getNavigationGroup("/schedule/tickets/123"), "workspace");
    assert.equal(getNavigationGroup("/pages/abc"), "collaboration");
    assert.equal(getNavigationGroup("/integrations"), "configuration");
    assert.equal(getNavigationGroup("/service-desk"), "service");
    assert.equal(getNavigationGroup("/profile"), undefined);
    assert.equal(isNavigationPath("/tasks-old", "/tasks"), false);
});

test("malformed or stale browser settings fall back safely and invalid favorites are rejected", () => {
    for (const value of [null, "invalid", "null", "[]", "1"]) {
        assert.deepEqual(parseNavigationPreferences(value), defaultNavigationPreferences());
    }
    const saved = parseNavigationPreferences(
        JSON.stringify({
            collapsed: true,
            spacesOpen: "true",
            openGroups: ["workspace", "bogus", "workspace", 1, "favorites"],
            favorites: [
                "/tasks",
                "/spaces/space-a",
                "/tasks",
                "https://example.com",
                "//example.com",
                "/spaces/a/plan",
                "/not-a-page",
            ],
        }),
    );
    assert.deepEqual(saved, {
        collapsed: true,
        spacesOpen: true,
        openGroups: ["workspace", "favorites"],
        favorites: ["/tasks", "/spaces/space-a"],
    });
    assert.notEqual(navigationStorageKey("account-a"), navigationStorageKey("account-b"));
    assert.deepEqual(parseNavigationPreferences(JSON.stringify(saved)), saved);
});

test("navigation reveals destination group and active space while allowing manual collapse", () => {
    const start = { ...defaultNavigationPreferences(), openGroups: [], spacesOpen: false };
    const revealed = revealNavigation(start, "/spaces/space-a/tickets/abc");
    assert.deepEqual(revealed.openGroups, ["projects"]);
    assert.equal(revealed.spacesOpen, true);
    assert.equal(revealNavigation(revealed, "/spaces/space-a/plan"), revealed);
    const closed = toggleNavigationGroup(revealed, "projects");
    assert.deepEqual(closed.openGroups, []);
    assert.deepEqual(revealNavigation(closed, "/requests").openGroups, ["service"]);
});

test("favorites toggle in insertion order and only authorized space links are visible", () => {
    const start = { ...defaultNavigationPreferences(), openGroups: [] };
    const first = toggleNavigationFavorite(start, "/tasks");
    const second = toggleNavigationFavorite(first, "/spaces/space-a");
    const third = toggleNavigationFavorite(second, "/spaces/removed");
    assert.deepEqual(third.favorites, ["/tasks", "/spaces/space-a", "/spaces/removed"]);
    assert.deepEqual(third.openGroups, ["favorites"]);
    assert.deepEqual(visibleFavoritePaths(third.favorites, []), ["/tasks"]);
    assert.deepEqual(visibleFavoritePaths(third.favorites, ["/spaces/space-a"]), [
        "/tasks",
        "/spaces/space-a",
    ]);
    assert.deepEqual(toggleNavigationFavorite(third, "/tasks").favorites, [
        "/spaces/space-a",
        "/spaces/removed",
    ]);
    assert.equal(toggleNavigationFavorite(third, "//example.com"), third);
});

test("the favorite limit is bounded and an existing shortcut can always be removed", () => {
    const favorites = Array.from({ length: MAX_FAVORITES }, (_, index) => "/spaces/id-" + index);
    const prefs = parseNavigationPreferences(
        JSON.stringify({ favorites: [...favorites, "/tasks"] }),
    );
    assert.equal(prefs.favorites.length, MAX_FAVORITES);
    assert.equal(toggleNavigationFavorite(prefs, "/tasks"), prefs);
    assert.equal(toggleNavigationFavorite(prefs, favorites[0]).favorites.length, MAX_FAVORITES - 1);
});
