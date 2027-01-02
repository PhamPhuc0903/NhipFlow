import assert from "node:assert/strict";
import { test } from "node:test";
import {
    defaultDisplayPreferences,
    effectiveDensity,
    parseDisplayPreferences,
    resolveShortcut,
} from "../apps/frontend/src/config/DisplayPreferences.ts";

test("display preferences default safely for absent, malformed and stale storage", () => {
    for (const input of [
        null,
        "{",
        "null",
        "42",
        "[]",
        '{"density":"tiny","singleKeyShortcuts":0}',
    ]) {
        assert.deepEqual(parseDisplayPreferences(input), defaultDisplayPreferences);
    }
    assert.deepEqual(parseDisplayPreferences('{"density":"compact","singleKeyShortcuts":false}'), {
        density: "compact",
        singleKeyShortcuts: false,
    });
});

test("compact density never overrides touch or narrow-screen comfortable sizing", () => {
    assert.equal(effectiveDensity("compact", true), "compact");
    assert.equal(effectiveDensity("compact", false), "comfortable");
    assert.equal(effectiveDensity("comfortable", true), "comfortable");
});

const state = {
    enabled: true,
    interactive: false,
    dialogOpen: false,
    paletteOpen: false,
    leaderAt: null,
    now: 1000,
};
const key = (name, extra = {}, overrides = {}) =>
    resolveShortcut({ key: name, ...extra }, { ...state, ...overrides });

test("single-key shortcuts can be disabled without disabling workspace search", () => {
    assert.equal(key("c").action, "create");
    assert.equal(key("?").action, "help");
    assert.equal(key("c", {}, { enabled: false }).action, undefined);
    assert.equal(key("?", {}, { enabled: false }).action, undefined);
    assert.equal(
        key("k", { ctrlKey: true }, { enabled: false, interactive: true }).action,
        "search",
    );
    assert.equal(key("k", { metaKey: true }, { enabled: false }).action, "search");
});

test("shortcuts respect interactive controls, dialogs, composition, modifiers and repeat", () => {
    for (const override of [{ interactive: true }, { dialogOpen: true }]) {
        assert.equal(key("c", {}, override).action, undefined);
        assert.equal(key("g", {}, override).leaderAt, null);
    }
    for (const flags of [
        { isComposing: true },
        { repeat: true },
        { defaultPrevented: true },
        { altKey: true },
        { shiftKey: true },
    ]) {
        assert.equal(key("c", flags).action, undefined);
    }
    assert.equal(key("k", { ctrlKey: true }, { dialogOpen: true }).action, undefined);
    assert.equal(
        key("k", { ctrlKey: true }, { dialogOpen: true, paletteOpen: true }).action,
        "search",
    );
});

test("navigation sequences expire and invalid chords do not trigger unrelated actions", () => {
    const lead = key("g");
    assert.equal(lead.leaderAt, 1000);
    assert.equal(key("t", {}, { leaderAt: lead.leaderAt, now: 1100 }).action, "/tasks");
    assert.equal(key("m", {}, { leaderAt: lead.leaderAt, now: 1300 }).action, "/my-work");
    assert.equal(key("c", {}, { leaderAt: lead.leaderAt, now: 1300 }).action, "/chat");
    assert.equal(key("i", {}, { leaderAt: lead.leaderAt, now: 2300 }).action, undefined);
    assert.equal(key("?", {}, { leaderAt: lead.leaderAt, now: 1100 }).action, undefined);
});
