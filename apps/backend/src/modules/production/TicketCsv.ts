import type { Ticket } from "@ticket-management/shared";
import { HttpError } from "../../http";
import { parseCreate } from "../tickets/TicketValidation";

export const columns = [
    "title",
    "description",
    "status",
    "priority",
    "estimateHours",
    "startDate",
    "dueDate",
    "tags",
] as const;
const maxBytes = 32 * 1024;
const maxRows = 100;

// Strict CSV parser, including quoted multiline values and escaped quotes.
function readCsv(text: string) {
    const rows: string[][] = [];
    let row: string[] = [],
        value = "",
        quoted = false,
        closed = false;
    const field = () => {
        row.push(value);
        value = "";
        closed = false;
    };
    const line = () => {
        field();
        if (row.some((v) => v !== "")) rows.push(row);
        row = [];
    };
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"') {
                if (text[i + 1] === '"') {
                    value += '"';
                    i++;
                } else {
                    quoted = false;
                    closed = true;
                }
            } else value += c;
        } else if (c === ",") field();
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++;
            line();
        } else if (c === '"' && !value && !closed) quoted = true;
        else {
            if (closed || c === '"') throw new HttpError(400, "Malformed CSV quoting");
            value += c;
        }
        if (rows.length > maxRows + 1) throw new HttpError(400, "Maximum 100 tickets per import");
    }
    if (quoted) throw new HttpError(400, "Unclosed CSV quote");
    line();
    return rows;
}

export function inspectCsv(csv: unknown, workspaceId: string) {
    if (typeof csv !== "string" || !csv.length || Buffer.byteLength(csv) > maxBytes)
        throw new HttpError(400, "CSV must be UTF-8 and at most 32 KiB");
    const [header, ...rows] = readCsv(csv);
    if (!header || header.join(",") !== columns.join(","))
        throw new HttpError(400, "CSV header must match the downloadable template");
    if (!rows.length || rows.length > maxRows)
        throw new HttpError(400, "Import between 1 and 100 tickets");
    const errors: { row: number; message: string }[] = [];
    const entries: { row: number; title: string; status: string; priority: string }[] = [];
    const inputs: Record<string, unknown>[] = [];
    for (const [index, row] of rows.entries()) {
        try {
            if (row.length !== columns.length) throw new HttpError(400, "Expected 8 columns");
            const [title, description, status, priority, estimate, startDate, dueDate, tagText] =
                row;
            if (estimate.trim() && !/^\d+(?:\.\d+)?$/.test(estimate.trim()))
                throw new HttpError(400, "Estimate must be a non-negative number");
            let tags: unknown = [];
            if (tagText.trim()) {
                try {
                    tags = JSON.parse(tagText);
                } catch {
                    throw new HttpError(400, "Tags must be a JSON array of strings");
                }
            }
            const input = {
                workspaceId,
                title,
                description: description || null,
                status: status.trim() || "open",
                priority: priority.trim() || "normal",
                estimate: estimate.trim() ? Number(estimate) : null,
                startDate: startDate.trim() || null,
                endDate: dueDate.trim() || null,
                tags,
            };
            const parsed = parseCreate(input);
            inputs.push(input);
            entries.push({
                row: index + 2,
                title: parsed.title,
                status: parsed.status,
                priority: parsed.priority,
            });
        } catch (error) {
            if (!(error instanceof HttpError)) throw error;
            errors.push({ row: index + 2, message: error.message });
        }
    }
    return { inputs, preview: { total: rows.length, entries, errors } };
}

function cell(value: unknown) {
    let text = String(value ?? "");
    // Spreadsheet formula injection protection. Import preserves the leading apostrophe.
    if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
}

export function exportCsv(tickets: Ticket[]) {
    return (
        "\uFEFF" +
        [
            columns.join(","),
            ...tickets.map((t) =>
                [
                    t.title,
                    t.description,
                    t.status,
                    t.priority,
                    t.estimate == null
                        ? ""
                        : t.estimate.toFixed(8).replace(/0+$/, "").replace(/\.$/, ""),
                    t.startDate,
                    t.endDate,
                    JSON.stringify(t.tags),
                ]
                    .map(cell)
                    .join(","),
            ),
        ].join("\r\n")
    );
}
