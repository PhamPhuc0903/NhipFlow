import assert from "node:assert/strict";
import { test } from "node:test";
import {
    activeViewFilters,
    boardDropStage,
    deadlineState,
    stageRequirement,
    taskViewPath,
} from "../apps/frontend/src/features/tasks/WorkspaceView.ts";

test("Dashboard drill-through retains the selected Space and encodes filters", () => {
    assert.equal(taskViewPath("all"), "/tasks");
    const path = new URL(
        taskViewPath("space-id", { status: "in progress", view: "list" }),
        "https://test.invalid",
    );
    assert.equal(path.pathname, "/tasks");
    assert.equal(path.searchParams.get("space"), "space-id");
    assert.equal(path.searchParams.get("status"), "in progress");
    assert.equal(path.searchParams.get("view"), "list");
});
test("Due dates use local calendar date and completed tickets never display overdue", () => {
    const today = "2027-01-02";
    assert.equal(deadlineState({ endDate: null, status: "open" }, today), "none");
    assert.equal(deadlineState({ endDate: "2027-01-01", status: "completed" }, today), "completed");
    assert.equal(deadlineState({ endDate: "2027-01-01", status: "open" }, today), "overdue");
    assert.equal(deadlineState({ endDate: today, status: "in progress" }, today), "today");
    assert.equal(deadlineState({ endDate: "2027-01-03", status: "open" }, today), "upcoming");
});
test("Applied filter labels exclude defaults and resolve displayed options", () => {
    const chips = activeViewFilters(
        new URLSearchParams("q=design&status=in+progress&sort=newest&priority=all&view=list"),
        {
            q: { name: "Search" },
            status: { name: "Status", values: [{ value: "in progress", label: "In Progress" }] },
            sort: { name: "Sort" },
            priority: { name: "Priority" },
        },
    );
    assert.deepEqual(chips, [
        { key: "q", label: "Search: design" },
        { key: "status", label: "Status: In Progress" },
    ]);
});
const stage = (id, category, extra = {}) => ({
    id,
    label: id,
    category,
    color: "#000000",
    wipLimit: null,
    requireAssignee: false,
    requireChecklist: false,
    ...extra,
});
const open = stage("open", "open"),
    review = stage("review", "in review", { requireChecklist: true }),
    complete = stage("closed", "completed", { requireAssignee: true });
const workflow = {
    revision: 1,
    stages: [open, review, complete],
    transitions: [
        { from: "open", to: "review" },
        { from: "review", to: "closed" },
    ],
};
const allowsMove = (w, from, to) =>
    from === to ||
    w.transitions === null ||
    w.transitions.some((e) => e.from === from && e.to === to);
const ticket = {
    canMove: true,
    stageId: "open",
    status: "open",
    assignees: [],
    checklistTotal: 1,
    checklistDone: 0,
};
test("Global and exact-stage drops use actual Space workflow transitions and requirements", () => {
    assert.equal(boardDropStage(ticket, workflow, "in review", undefined, allowsMove), undefined);
    assert.equal(
        boardDropStage(
            { ...ticket, checklistDone: 1 },
            workflow,
            "in review",
            undefined,
            allowsMove,
        ),
        review,
    );
    assert.equal(
        boardDropStage(
            { ...ticket, checklistDone: 1 },
            workflow,
            "in review",
            "review",
            allowsMove,
        ),
        review,
    );
    assert.equal(
        boardDropStage(
            { ...ticket, checklistDone: 1 },
            workflow,
            "completed",
            undefined,
            allowsMove,
        ),
        undefined,
    );
    assert.equal(
        boardDropStage(
            { ...ticket, checklistDone: 1, canMove: false },
            workflow,
            "in review",
            undefined,
            allowsMove,
        ),
        undefined,
    );
    assert.equal(
        boardDropStage(
            { ...ticket, checklistDone: 1, requestApprovalState: "pending" },
            workflow,
            "in review",
            undefined,
            allowsMove,
        ),
        undefined,
    );
    assert.equal(
        stageRequirement({ ...ticket, stageId: "review" }, complete),
        "Assign at least one member",
    );
    assert.equal(boardDropStage(ticket, workflow, "open", undefined, allowsMove), undefined);
});
