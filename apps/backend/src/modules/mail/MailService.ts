import nodemailer from "nodemailer";

interface Message {
    to: string;
    subject: string;
    text: string;
    idempotencyKey?: string;
}

export function mailConfigured() {
    return Boolean((process.env.RESEND_API_KEY && process.env.MAIL_FROM) || process.env.SMTP_HOST);
}

export async function sendMail({ to, subject, text, idempotencyKey }: Message) {
    if (process.env.RESEND_API_KEY) {
        if (!process.env.MAIL_FROM) throw new Error("MAIL_FROM is not configured");
        const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                "Content-Type": "application/json",
                ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
            },
            body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text }),
            signal: AbortSignal.timeout(10000),
            redirect: "error",
        });
        if (!response.ok)
            throw new Error(`Email provider rejected the request (${response.status})`);
        return;
    }
    if (!process.env.SMTP_HOST) throw new Error("Email delivery is not configured");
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
            to,
            subject,
            text,
        });
    } finally {
        transport.close();
    }
}
