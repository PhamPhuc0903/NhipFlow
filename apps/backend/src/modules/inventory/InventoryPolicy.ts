import {
    ASSET_CATEGORIES,
    SERVICE_CATEGORIES,
    INVENTORY_CRITICALITIES,
    type InventoryFields,
    type InventoryKind,
    type InventoryState,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { choice, text } from "../incidents/IncidentPolicy";

export function dateOf(value: unknown): string | null {
    if (value === null || value === undefined || value === "") return null;
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        value < "1900-01-01" ||
        value > "9999-12-31"
    )
        throw new HttpError(400, "Use a valid YYYY-MM-DD date");
    const d = new Date(value + "T00:00:00Z");
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value)
        throw new HttpError(400, "Use a valid calendar date");
    return value;
}
export function codeOf(value: unknown) {
    const code = text(value, "Inventory code", 40).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code))
        throw new HttpError(400, "Use letters, numbers, dots, dashes or underscores for the code");
    return code;
}
export function fieldsOf(v: Record<string, unknown>, kind: InventoryKind): InventoryFields {
    return {
        name: text(v.name, "Name", 200),
        category: choice(
            v.category,
            kind === "asset" ? ASSET_CATEGORIES : SERVICE_CATEGORIES,
            "category",
        ),
        description: text(v.description ?? "", "Description", 4000, false),
        ownerId: uuid(v.ownerId, "Owner"),
        criticality: choice(v.criticality, INVENTORY_CRITICALITIES, "criticality"),
        location: text(v.location ?? "", "Location / environment", 200, false),
        vendor: kind === "asset" ? text(v.vendor ?? "", "Vendor", 120, false) : "",
        model: kind === "asset" ? text(v.model ?? "", "Model", 120, false) : "",
        serial:
            kind === "asset" ? text(v.serial ?? "", "Serial / license reference", 120, false) : "",
        warrantyUntil: kind === "asset" ? dateOf(v.warrantyUntil) : null,
        maintenanceDue: dateOf(v.maintenanceDue),
    };
}
export function transition(from: InventoryState, to: InventoryState, manager: boolean) {
    const allowed: Record<InventoryState, InventoryState[]> = {
        planned: ["active", "retired"],
        active: ["maintenance", "retired"],
        maintenance: ["active", "retired"],
        retired: manager ? ["planned"] : [],
    };
    if (!allowed[from].includes(to))
        throw new HttpError(409, "Invalid inventory lifecycle transition");
}
export function reachable(
    edges: { source_id: string; target_id: string }[],
    start: string,
    reverse = false,
) {
    const graph = new Map<string, string[]>();
    for (const edge of edges) {
        const a = reverse ? edge.target_id : edge.source_id,
            b = reverse ? edge.source_id : edge.target_id;
        const list = graph.get(a) ?? [];
        list.push(b);
        graph.set(a, list);
    }
    const seen = new Set([start]),
        queue = [start];
    for (let i = 0; i < queue.length; i++) {
        for (const next of graph.get(queue[i]) ?? [])
            if (!seen.has(next)) {
                seen.add(next);
                queue.push(next);
            }
    }
    seen.delete(start);
    return seen;
}
