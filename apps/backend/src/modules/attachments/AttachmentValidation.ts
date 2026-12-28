import { ATTACHMENT_EXTENSIONS, MAX_ATTACHMENT_BYTES } from "@ticket-management/shared";
import { HttpError } from "../../http";

export function validateAttachment(rawName: unknown, content: unknown) {
    if (typeof rawName !== "string") throw new HttpError(400, "File name required");
    const name = rawName.trim().normalize("NFC");
    if (
        !name ||
        [...name].length > 255 ||
        /[\\/:*?"<>|]/.test(name) ||
        [...name].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
        name === "." ||
        name === ".."
    )
        throw new HttpError(400, "Invalid file name");
    if (!Buffer.isBuffer(content) || !content.length)
        throw new HttpError(400, "File is empty or invalid");
    if (content.length > MAX_ATTACHMENT_BYTES)
        throw new HttpError(413, "Maximum file size is 5 MB");
    const ext = name.split(".").at(-1)?.toLowerCase();
    if (!ATTACHMENT_EXTENSIONS.some((e) => e === ext) || !name.includes("."))
        throw new HttpError(415, "Unsupported file type");
    const begins = (bytes: number[]) =>
        content.subarray(0, bytes.length).equals(Buffer.from(bytes));
    let valid: boolean;
    if (ext === "pdf") valid = content.subarray(0, 5).toString("ascii") === "%PDF-";
    else if (ext === "png") valid = begins([137, 80, 78, 71, 13, 10, 26, 10]);
    else if (ext === "jpg" || ext === "jpeg") valid = begins([255, 216, 255]);
    else if (ext === "webp")
        valid =
            content.subarray(0, 4).toString("ascii") === "RIFF" &&
            content.subarray(8, 12).toString("ascii") === "WEBP";
    else if (ext === "txt" || ext === "csv") {
        try {
            new TextDecoder("utf-8", { fatal: true }).decode(content);
            valid = !content.includes(0);
        } catch {
            valid = false;
        }
    } else valid = begins([80, 75, 3, 4]); // Office Open XML files are ZIP containers.
    if (!valid) throw new HttpError(415, "File content does not match the supported format");
    return { name, content };
}
