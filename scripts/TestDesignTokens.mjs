import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const { shared, light, dark } = JSON.parse(
    readFileSync(new URL("apps/frontend/src/config/designTokens.json", root), "utf8"),
);

function luminance(hex) {
    assert.match(hex, /^#[0-9a-f]{6}$/i);
    const rgb = [1, 3, 5]
        .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (x + 0.05) / (y + 0.05);
};

test("generated CSS matches the shared Ant Design palette", () => {
    execFileSync(
        process.execPath,
        [fileURLToPath(new URL("scripts/SyncDesignTokens.mjs", root)), "--check"],
        { stdio: "pipe" },
    );
    assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
    assert.deepEqual(shared.spacing, [4, 8, 12, 16, 24, 32]);
    assert.ok(shared.controlHeightLarge >= 44);
});

for (const [mode, c] of Object.entries({ light, dark })) {
    test(mode + " text, controls and semantic colors meet the design contrast targets", () => {
        const check = (fg, bg, minimum) => {
            const ratio = contrast(c[fg], c[bg]);
            assert.ok(
                ratio >= minimum,
                mode + " " + fg + "/" + bg + ": " + ratio.toFixed(2) + " < " + minimum,
            );
        };
        for (const bg of ["canvas", "surface", "raised", "rail", "fill", "accent"]) {
            check("ink", bg, 4.5);
            check("muted", bg, 4.5);
            check("brand", bg, 4.5);
            check("focus", bg, 3);
        }
        for (const bg of [
            "brand",
            "brandHover",
            "brandPressed",
            "danger",
            "dangerHover",
            "dangerPressed",
        ]) {
            check("onBrand", bg, 4.5);
        }
        check("controlBorder", "surface", 3);
        check("controlBorder", "canvas", 3);
        for (const role of ["success", "warning", "danger", "info", "review", "done", "neutral"]) {
            check(role, role + "Subtle", 4.5);
            check(role, "surface", 4.5);
            check(role, "canvas", 4.5);
        }
    });
}
