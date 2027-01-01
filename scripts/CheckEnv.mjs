import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

if (!existsSync(".git") && !process.env.GITHUB_ACTIONS) {
    console.warn("Source archive without Git metadata. Skipping the tracked secret-file check.");
} else {
    const tracked = execFileSync(
        "git",
        [
            "ls-files",
            "--",
            ":(glob)**/.env",
            ":(glob)**/.env.*",
            ":(exclude,glob)**/.env.example",
            ":(glob)**/*.pem",
            ":(glob)**/*.key",
        ],
        { encoding: "utf8" },
    ).trim();
    if (tracked) {
        console.error("Remove these files from the index with git rm --cached", tracked);
        process.exitCode = 1;
    }
}
