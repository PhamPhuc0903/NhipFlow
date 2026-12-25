import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { HttpError } from "../../http";

const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummySalt = "00000000000000000000000000000000";
const dummyKey = Buffer.alloc(64);
let running = 0;

function derive(password: string, salt: string): Promise<Buffer> {
    if (running >= 4) throw new HttpError(429, "Too many requests. Try again shortly.");
    running++;
    return new Promise((resolve, reject) => {
        scrypt(password, salt, 64, parameters, (error, key) => {
            running--;
            if (error) reject(error);
            else resolve(key);
        });
    });
}

export async function hashPassword(password: string) {
    const salt = randomBytes(16).toString("hex");
    return "scrypt-v1:" + salt + ":" + (await derive(password, salt)).toString("hex");
}

export async function verifyPassword(password: string, encoded: string | null) {
    const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(encoded ?? "");
    const key = await derive(password, match?.[1] ?? dummySalt);
    const valid = timingSafeEqual(key, match ? Buffer.from(match[2], "hex") : dummyKey);
    return Boolean(match && valid);
}
