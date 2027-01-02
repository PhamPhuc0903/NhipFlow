import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const cloud = read("scripts/PrepareCloud.mjs");
const plan = cloud.match(/const migrations = \[([\s\S]*?)\];/)?.[1];
assert.ok(plan, "Cannot find the Railway migration plan");
const names = (s) => [...s.matchAll(/Setup[A-Za-z]+\.mjs/g)].map((m) => m[0]);
const expected = names(plan);
const compose = read("compose.yaml").match(/^    migrate:\s*\n([\s\S]*?)(?=\n    [\w-]+:)/m)?.[1];
assert.ok(compose, "Cannot find Compose migrate service");
assert.deepEqual(names(compose), expected, "Compose migrations must match Railway in order");
const migrationCopy = read("Dockerfile")
    .split("\n")
    .find((line) => line.startsWith("COPY") && line.includes("/app/scripts/Setup"));
assert.ok(migrationCopy, "Cannot find Dockerfile migration COPY");
assert.deepEqual(names(migrationCopy), expected, "Docker backend image must copy all migrations");
const scripts = readdirSync(new URL("./", import.meta.url));
const files = scripts.filter((f) => /^Setup[A-Za-z]+\.mjs$/.test(f));
assert.deepEqual(
    [...expected].sort(),
    files.sort(),
    "Every Setup script must occur once in the plan",
);
const ci = read(".github/workflows/ci.yml");
const quality = ci.match(/^    quality:\s*\n([\s\S]*?)(?=\n    [\w-]+:)/m)?.[1];
assert.ok(quality, "Cannot find the quality CI job");

const localTests = new Map([
    ["TestDeployment.mjs", "node --test scripts/TestDeployment.mjs"],
    ["TestDesignTokens.mjs", "npm run check:design"],
    ["TestNavigationPreferences.mjs", "npm run check:navigation"],
    ["TestOnboarding.mjs", "npm run check:onboarding"],
    ["TestWorkspaceUX.mjs", "npm run check:workspace-ux"],
    ["TestDisplayPreferences.mjs", "npm run check:display"],
    ["TestLocalization.mjs", "npm run check:locale"],
]);
const packageScripts = JSON.parse(read("package.json")).scripts;
assert.equal(
    packageScripts["check:design"],
    "node --test scripts/TestDesignTokens.mjs",
    "check:design must run the design token tests",
);
assert.equal(
    packageScripts["check:navigation"],
    "node --experimental-strip-types --test scripts/TestNavigationPreferences.mjs",
    "check:navigation must run the navigation tests",
);
assert.equal(
    packageScripts["check:onboarding"],
    "node --experimental-strip-types --test scripts/TestOnboarding.mjs",
    "check:onboarding must run setup guide tests",
);
assert.equal(
    packageScripts["check:workspace-ux"],
    "node --experimental-strip-types --test scripts/TestWorkspaceUX.mjs",
    "check:workspace-ux must run workspace interaction tests",
);
assert.equal(
    packageScripts["check:display"],
    "node --experimental-strip-types --test scripts/TestDisplayPreferences.mjs",
    "check:display must run display preference tests",
);
assert.equal(
    packageScripts["check:locale"],
    "node --experimental-strip-types --test scripts/TestLocalization.mjs",
    "check:locale must run localization tests",
);
const qualityCommands = [...quality.matchAll(/^[ \t]+run:[ \t]*(.+)$/gm)].map((m) => m[1].trim());
for (const [name, command] of localTests) {
    assert.ok(scripts.includes(name), name + " missing from scripts directory");
    assert.ok(qualityCommands.includes(command), name + " missing from quality CI");
}
const testScripts = [
    ...ci.matchAll(
        /docker compose run [^\n]*? demo node (?:--test )?scripts\/(Test[A-Za-z]+\.mjs)/g,
    ),
].map((m) => m[1]);
assert.ok(testScripts.length, "No Docker integration tests found");
for (const name of scripts.filter((f) => /^Test[A-Za-z]+\.mjs$/.test(f) && !localTests.has(f))) {
    assert.ok(testScripts.includes(name), name + " missing from integration CI");
    assert.ok(
        read("Dockerfile").includes("/app/scripts/" + name),
        name + " missing from tools image",
    );
}
console.log("Migration plans, quality CI and Docker test scripts are consistent.");
