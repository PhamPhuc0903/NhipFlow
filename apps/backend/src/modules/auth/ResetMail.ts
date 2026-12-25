import nodemailer from "nodemailer";
import { publicUrl } from "./AuthSecurity";

export async function sendResetMail(email: string, token: string) {
    if (!process.env.SMTP_HOST) throw new Error("SMTP_HOST is not configured");
    const url = new URL("/reset-password", publicUrl());
    url.hash = "token=" + token;
    const secure = process.env.SMTP_SECURE === "true";
    const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? (secure ? 465 : 587)),
        secure,
        requireTLS: process.env.SMTP_REQUIRE_TLS === "true",
        auth: process.env.SMTP_USER
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" }
            : undefined,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
    });
    try {
        await transport.sendMail({
            from: process.env.SMTP_FROM || "Ticket Management <no-reply@ticket-management.local>",
            to: email,
            subject: "Reset your Ticket Management password",
            text:
                "Use this link to choose a new password. The link expires in 30 minutes and can be used only once.\n\n" +
                url.href +
                "\n\nIf you did not request a reset, ignore this message.",
        });
    } finally {
        transport.close();
    }
}
