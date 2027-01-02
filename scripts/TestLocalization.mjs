import assert from "node:assert/strict";
import { test } from "node:test";
import {
    displayPriority,
    displayStage,
    displayStatus,
    formatDate,
    formatNumber,
    localeTag,
    makeTranslator,
    parseLanguage,
    translate,
} from "../apps/frontend/src/i18n/Locale.ts";
import { vi } from "../apps/frontend/src/i18n/vi.ts";
import { navigation, navigationGroups } from "../apps/frontend/src/config/Navigation.ts";

test("language preference accepts Vietnamese and falls back safely to English", () => {
    assert.equal(parseLanguage("vi"), "vi");
    for (const value of [null, undefined, "", "en", "vi-VN", "fr", {}, 42]) {
        assert.equal(parseLanguage(value), "en");
    }
    assert.equal(localeTag("vi"), "vi-VN");
    assert.equal(localeTag("en"), "en-US");
});

test("English source phrases are stable, missing translations fall back safely", () => {
    assert.equal(translate("en", "Tasks"), "Tasks");
    assert.equal(translate("vi", "Tasks"), "Công việc");
    assert.equal(translate("vi", "Unknown test phrase"), "Unknown test phrase");
    assert.equal(translate("vi", "constructor"), "constructor");
    assert.equal(translate("vi", "__proto__"), "__proto__");
});

test("navigation group and route labels have Vietnamese catalog entries", () => {
    for (const { label } of [...navigation, ...navigationGroups]) {
        assert.ok(Object.hasOwn(vi, label), "Missing navigation translation: " + label);
        assert.ok(vi[label].trim());
    }
    assert.equal(navigation.find((entry) => entry.href === "/tasks")?.label, "Tasks");
});

test("translation interpolation preserves user data and placeholder parity", () => {
    const userText = "{name} <script>Open & Mở</script>";
    assert.equal(translate("vi", "Open {name}", { name: userText }), "Mở " + userText);
    assert.equal(translate("en", "Open {name}", { name: userText }), "Open " + userText);
    assert.equal(translate("vi", "Open {name}", {}), "Mở {name}");
    const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, value] of Object.entries(vi)) {
        assert.ok(value.trim(), "Empty translation: " + key);
        assert.deepEqual(placeholders(key), placeholders(value), key);
    }
});

test("dates and numbers are formatted for the selected locale", () => {
    const date = new Date("2027-01-02T00:00:00Z");
    const options = { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" };
    assert.match(formatDate("en", date, options), /January/);
    assert.match(formatDate("vi", date, options), /tháng 1/i);
    assert.equal(formatNumber("en", 1234.5), "1,234.5");
    assert.equal(formatNumber("vi", 1234.5), "1.234,5");
});

test("status and priority keys remain unchanged and custom stage names are never replaced", () => {
    const tr = makeTranslator("vi");
    const original = { id: "in_progress", category: "in progress", label: "In Progress" };
    const renamed = { ...original, label: "Review QA" };
    const custom = { id: "custom-1", category: "open", label: "Open" };
    assert.equal(displayStatus("in progress", tr), "Đang thực hiện");
    assert.equal(displayPriority("urgent", tr), "Khẩn cấp");
    assert.equal(displayStage(original, tr), "Đang thực hiện");
    assert.equal(displayStage(renamed, tr), "Review QA");
    assert.equal(displayStage(custom, tr), "Open");
    assert.deepEqual(original, {
        id: "in_progress",
        category: "in progress",
        label: "In Progress",
    });
    assert.equal(displayStage(undefined, tr, "completed"), "Hoàn thành");
    assert.equal(displayStatus("custom", tr), "custom");
});
