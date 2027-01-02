import assert from "node:assert/strict";
import { test } from "node:test";
import {
    parseSetupPreference,
    setupStorageKey,
    showSetupGuide,
    setupProgress,
} from "../apps/frontend/src/features/dashboard/Onboarding.ts";

test("setup preference is account-scoped and malformed values fall back to auto", () => {
    assert.notEqual(setupStorageKey("one"), setupStorageKey("two"));
    for (const invalid of [null, "", "true", "broken", "{}"]) {
        assert.equal(parseSetupPreference(invalid), "auto");
    }
    assert.equal(parseSetupPreference("open"), "open");
    assert.equal(parseSetupPreference("dismissed"), "dismissed");
});

test("guide is nonblocking, not displayed on failed or pending data, and can reopen", () => {
    for (const preference of ["auto", "open", "dismissed"]) {
        assert.equal(showSetupGuide(preference, false, 0), false);
    }
    assert.equal(showSetupGuide("auto", true, 0), true);
    assert.equal(showSetupGuide("auto", true, 1), false);
    assert.equal(showSetupGuide("dismissed", true, 0), false);
    assert.equal(showSetupGuide("open", true, 1), true);
});

test("progress uses accessible server data without inventing permissions", () => {
    assert.deepEqual(setupProgress([], 0), {
        hasSpace: false,
        hasTicket: false,
        completed: 0,
        writableSpaceId: undefined,
        manageableSpaceId: undefined,
    });
    const viewer = { id: "view", role: "viewer" };
    assert.equal(setupProgress([viewer], 0).writableSpaceId, undefined);
    assert.equal(setupProgress([viewer], 0).manageableSpaceId, undefined);
    assert.equal(setupProgress([viewer], 1).completed, 2);
    const member = { id: "member", role: "member" };
    const admin = { id: "admin", role: "admin" };
    assert.equal(setupProgress([viewer, member], 0).writableSpaceId, "member");
    assert.equal(setupProgress([viewer, member], 0).manageableSpaceId, undefined);
    assert.equal(setupProgress([viewer, member, admin], 0).manageableSpaceId, "admin");
    assert.equal(setupProgress([admin], 1).completed, 2);
});
