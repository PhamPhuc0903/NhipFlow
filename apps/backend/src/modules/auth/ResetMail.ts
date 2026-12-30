import { mailConfigured, sendMail } from "../mail/MailService";
import { publicUrl } from "./AuthSecurity";

async function sendAccountMail(email: string, subject: string, text: string) {
    await sendMail({ to: email, subject, text });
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
    if (!mailConfigured()) return;
    await sendAccountMail(
        email,
        "Your Ticket Management password changed",
        "Your password has been changed. If you did not make this change, reset your password and contact your workspace administrator.",
    );
}
