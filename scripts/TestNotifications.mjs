import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import pool from "../lib/database.js";
import { createTestInbox } from "./NotificationFixture.mjs";

let server;
let root;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    root = `http://127.0.0.1:${server.address().port}/api/notifications`;
});

after(async () => {
    server?.close();
    await pool.end();
});

async function inbox(t) {
    const account = await createTestInbox();
    t.after(account.remove);
    const headers = { Authorization: "Bearer " + account.token };
    return {
        id: account.id,
        async list(folder = "News") {
            const response = await fetch(root + "?folder=" + folder, { headers });
            assert.equal(response.status, 200);
            return (await response.json()).items;
        },
        async patch(path, body, expected = 204) {
            const response = await fetch(root + "/" + path, {
                method: "PATCH",
                headers: { ...headers, "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            assert.equal(response.status, expected);
            if (expected === 200) return response.json();
        },
    };
}

test("read state is private and survives a restore to Cleared", async (t) => {
    const owner = await inbox(t);
    const other = await inbox(t);
    const [{ id }] = await owner.list();
    await other.patch(id, { action: "unread" }, 404);
    await other.patch(id, { action: "trash" }, 404);
    assert.equal((await owner.list())[0].isRead, true);
    await owner.patch(id, { action: "unread" });
    assert.equal((await owner.list())[0].isRead, false);
    await owner.patch(id, { action: "clear" });
    await owner.patch(id, { action: "trash" });
    assert.equal((await owner.list("Deleted"))[0].id, id);
    await owner.patch(id, { action: "restore" });
    const [restored] = await owner.list("Cleared");
    assert.equal(restored.id, id);
    assert.equal(restored.isRead, false);
    await owner.patch(id, { action: "unclear" });
    await owner.patch(id, { action: "read" });
    assert.equal((await owner.list())[0].isRead, true);
});

test("Undo only reverses the caller's batch, preserving earlier clears and later arrivals", async (t) => {
    const owner = await inbox(t);
    const other = await inbox(t);
    const [{ id }] = await owner.list();
    await owner.patch(id, { action: "clear" });
    const batch = await owner.patch("clear-all", {}, 200);
    assert.ok(batch.batchId);
    assert.equal((await owner.list()).length, 0);
    assert.equal((await other.list()).length, 4);
    await other.patch("undo-clear-all", batch, 404);
    await pool.execute(
        "INSERT INTO notifications (user_id, type, title) VALUES (?, 'ticket_updated', 'Later')",
        [owner.id],
    );
    await owner.patch("undo-clear-all", batch);
    const news = await owner.list();
    assert.equal(news.length, 4);
    assert.ok(news.some((item) => item.title === "Later"));
    assert.deepEqual(
        (await owner.list("Cleared")).map((item) => item.id),
        [id],
    );
});
