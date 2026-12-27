import nodemailer from "nodemailer";
import { publicUrl } from "./AuthSecurity";

async function sendAccountMail(email: string, subject: string, text: string) {
    if (!process.env.SMTP_HOST) throw new Error("SMTP_HOST is not configured");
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
            subject,
            text,
        });
    } finally {
        transport.close();
    }
}

export async function sendResetMail(email: string, token: string) {
    const url = new URL("/reset-password", publicUrl());
    url.hash = "token=" + token;
    await sendAccountMail(
        email,
        "Reset your Ticket Management password",
        "Use this link to choose a new password. The link expires in 30 minutes and can be used only once.\n\n" +
            url.href +
            "\n\nIf you did not request a reset, ignore this message.",
    );
}

export async function sendPasswordChangedMail(email: string) {
    if (!process.env.SMTP_HOST) return;
    await sendAccountMail(
        email,
        "Your Ticket Management password changed",
        "Your password has been changed. If you did not make this change, reset your password and contact your workspace administrator.",
    );
}
