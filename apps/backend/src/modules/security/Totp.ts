import {
    createCipheriv,
    createDecipheriv,
    createHmac,
    randomBytes,
    timingSafeEqual,
} from "node:crypto";
import { HttpError } from "../../http";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(secret: Buffer) {
    let value = 0,
        bits = 0,
        result = "";
    for (const byte of secret) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            result += alphabet[(value >>> bits) & 31];
        }
    }
    if (bits) result += alphabet[(value << (5 - bits)) & 31];
    return result;
}

export function totp(secret: Buffer, step: number, digits = 6) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hash = createHmac("sha1", secret).update(counter).digest();
    const offset = hash[hash.length - 1] & 15;
    return ((hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits)
        .toString()
        .padStart(digits, "0");
}

export function matchingStep(secret: Buffer, code: string, last: number, now = Date.now()) {
    if (!/^\d{6}$/.test(code)) return null;
    const step = Math.floor(now / 30000);
    for (const candidate of [step, step - 1, step + 1]) {
        if (
            candidate > last &&
            candidate >= 0 &&
            timingSafeEqual(Buffer.from(totp(secret, candidate)), Buffer.from(code))
        )
            return candidate;
    }
    return null;
}

export function mfaConfigured() {
    return /^[a-f0-9]{64}$/i.test(process.env.TM_INTEGRATIONS_KEY ?? "");
}
function key() {
    if (!mfaConfigured())
        throw new HttpError(503, "Account security encryption is not configured. Contact support.");
    // Domain separation: the integration encryption key is not used directly for MFA.
    return createHmac("sha256", Buffer.from(process.env.TM_INTEGRATIONS_KEY!, "hex"))
        .update("nhipflow/account-mfa/v1")
        .digest();
}
export function encryptSecret(user: string, secret: Buffer) {
    const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key(), iv);
    cipher.setAAD(Buffer.from(user));
    const data = Buffer.concat([cipher.update(secret), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function decryptSecret(user: string, encoded: string) {
    const encryptionKey = key();
    try {
        const bytes = Buffer.from(encoded, "base64");
        if (bytes.length !== 48) throw new Error("Invalid encrypted secret");
        const cipher = createDecipheriv("aes-256-gcm", encryptionKey, bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(user));
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
    } catch {
        throw new HttpError(503, "Account security key is unavailable. Contact support.");
    }
}
