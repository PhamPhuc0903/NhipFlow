// Host-only operator utility. Never invoked by the web application.
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { recoveryPlan } from "./RecoveryChecks.mjs";

function docker(args, options = {}) {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "inherit"], ...options });
    const done = new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code) =>
            code === 0 ? resolve() : reject(new Error("Docker command failed (exit " + code + ")")),
        );
    });
    // Pipeline and process completion are awaited together.
    done.catch(() => {});
    return { child, done };
}
async function command(args, options) {
    const { child, done } = docker(args, { stdio: ["ignore", "inherit", "inherit"], ...options });
    await done;
    return child;
}
async function hashFile(path) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest("hex");
}
async function backup(file) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    let madeDump = false,
        madeHash = false;
    const sidecar = file + ".sha256";
    try {
        // Claim both filenames before starting; existing backups are never overwritten.
        const dump = await open(file, "wx", 0o600);
        madeDump = true;
        try {
            const checksum = await open(sidecar, "wx", 0o600);
            madeHash = true;
            try {
                const { child, done } = docker([
                    "compose",
                    "exec",
                    "-T",
                    "db",
                    "sh",
                    "-ec",
                    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --quick --routines --triggers --events --hex-blob --no-tablespaces --set-gtid-purged=OFF "$MYSQL_DATABASE"',
                ]);
                try {
                    for await (const chunk of child.stdout) await dump.writeFile(chunk);
                    await done;
                } catch (error) {
                    child.kill();
                    throw error;
                }
                await dump.sync();
                await checksum.writeFile((await hashFile(file)) + "\n");
                await checksum.sync();
            } finally {
                await checksum.close();
            }
        } finally {
            await dump.close();
        }
        console.log("Backup and SHA-256 checksum created: " + file);
    } catch (error) {
        if (madeHash) await rm(sidecar, { force: true });
        if (madeDump) await rm(file, { force: true });
        throw error;
    }
}

// Only the final mysqld process may accept a recovery import. The official
// MySQL entrypoint starts a temporary server over a socket during initialization.
async function waitForRecovery(name, execRoot) {
    const deadline = Date.now() + 240_000;
    let lastError;
    while (Date.now() < deadline) {
        try {
            await command(
                [
                    "exec",
                    name,
                    "sh",
                    "-ec",
                    'test "$(cat /proc/1/comm)" = mysqld; ' + execRoot + ' -N -B -e "SELECT 1"',
                ],
                {
                    stdio: ["ignore", "ignore", "ignore"],
                    signal: AbortSignal.timeout(10_000),
                },
            );
            return;
        } catch (error) {
            lastError = error;
        }
        // A stopped or crashed container will never become ready.
        const { child, done } = docker(["inspect", "--format", "{{.State.Status}}", name], {
            signal: AbortSignal.timeout(10_000),
            stdio: ["ignore", "pipe", "ignore"],
        });
        try {
            let state = "";
            for await (const chunk of child.stdout) state += chunk.toString();
            await done;
            if (["exited", "dead", "removing"].includes(state.trim()))
                throw new Error("Recovery MySQL container stopped during startup: " + state.trim());
        } catch (error) {
            // Docker inspection failures are meaningful too; preserve them for the CI log.
            throw new Error("Recovery MySQL startup failed: " + error.message, { cause: error });
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("Recovery MySQL did not become ready within 240 seconds", {
        cause: lastError,
    });
}

async function restore(file) {
    const expected = (await readFile(file + ".sha256", "utf8")).trim();
    if (!/^[a-f0-9]{64}$/.test(expected) || (await hashFile(file)) !== expected)
        throw new Error("Backup SHA-256 verification failed. No database was changed.");
    const name = "tm-recovery-" + randomBytes(6).toString("hex");
    const env = {
        ...process.env,
        MYSQL_ROOT_PASSWORD: randomBytes(24).toString("hex"),
        MYSQL_PASSWORD: randomBytes(24).toString("hex"),
    };
    let created = false,
        ready = false;
    const execRoot =
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot --protocol=SOCKET --connect-timeout=5';
    try {
        await command(
            [
                "run",
                "-d",
                "--name",
                name,
                "--network",
                "none",
                "--env",
                "MYSQL_ROOT_PASSWORD",
                "--env",
                "MYSQL_DATABASE=noteapp",
                "--env",
                "MYSQL_USER=tm_app",
                "--env",
                "MYSQL_PASSWORD",
                "--env",
                "MYSQL_ROOT_HOST=localhost",
                "mysql:8.4",
                "--skip-networking",
                "--mysqlx=OFF",
                "--event-scheduler=OFF",
                "--log-bin-trust-function-creators=ON",
                "--default-time-zone=+07:00",
            ],
            { env },
        );
        created = true;
        await waitForRecovery(name, execRoot);
        ready = true;
        const { child, done } = docker(["exec", "-i", name, "sh", "-ec", execRoot + " noteapp"], {
            stdio: ["pipe", "inherit", "inherit"],
        });
        try {
            await Promise.all([pipeline(createReadStream(file), child.stdin), done]);
        } catch (error) {
            child.kill();
            throw error;
        }
        // Run only on the disconnected recovery clone. Keep credentials and
        // pending deliveries inert while retaining business data and enrolled MFA.
        async function query(sql, collect = false) {
            const { child, done } = docker(
                ["exec", "-i", name, "sh", "-ec", execRoot + " noteapp -N -B"],
                {
                    stdio: ["pipe", collect ? "pipe" : "inherit", "inherit"],
                },
            );
            const result = collect
                ? (async () => {
                      let output = "";
                      for await (const chunk of child.stdout) output += chunk.toString();
                      return output.trim().split("\n").filter(Boolean);
                  })()
                : Promise.resolve([]);
            try {
                const input = pipeline(Readable.from([sql + ";\n"]), child.stdin);
                const [, rows] = await Promise.all([done, result, input]);
                return rows;
            } catch (error) {
                child.kill();
                throw error;
            }
        }
        const tables = new Set(
            await query(
                "SELECT table_name FROM information_schema.tables WHERE table_schema=DATABASE()",
                true,
            ),
        );
        const features = new Set(
            tables.has("tm_schema_features")
                ? await query("SELECT feature FROM tm_schema_features", true)
                : [],
        );
        const { statements, checks, verify } = recoveryPlan(tables, features);
        await query(checks.join(";\n"));
        await query(["START TRANSACTION", ...statements, "COMMIT"].join(";\n"));
        const counts = await query(verify.map(({ sql }) => sql).join(";\n"), true);
        if (counts.length !== verify.length || counts.some((value) => value !== "0"))
            throw new Error(
                "Recovery clone still has active credentials or pending deliveries/jobs",
            );
        console.log("Verified recovery clone: " + name);
        console.log(
            "No ports or network are exposed. Event scheduler is off; sessions, temporary tokens, pending deliveries, recurring schedules and external connections were disabled in the clone.",
        );
        console.log(
            "Inspect: docker exec -it " +
                name +
                " sh -c 'MYSQL_PWD=\"$MYSQL_ROOT_PASSWORD\" mysql -uroot --protocol=SOCKET noteapp'",
        );
        console.log("Discard only this clone when finished: docker rm -f -v " + name);
    } catch (error) {
        if (created) {
            if (!ready) {
                console.error("Recovery container startup logs:");
                try {
                    await command(["logs", "--tail", "80", name], {
                        signal: AbortSignal.timeout(10_000),
                    });
                } catch {
                    console.error("Unable to read recovery container logs.");
                }
            }
            try {
                await command(["rm", "-f", "-v", name]);
            } catch {
                console.error("Remove failed recovery container manually:", name);
            }
        }
        throw error;
    }
}

const [action, path, ...extra] = process.argv.slice(2);
try {
    if (
        !["backup", "restore-check"].includes(action) ||
        !path ||
        extra.length ||
        !path.endsWith(".sql")
    )
        throw new Error(
            "Usage: npm run db:backup -- backups/name.sql OR npm run db:restore-check -- backups/name.sql",
        );
    const file = resolve(path);
    if (action === "backup") await backup(file);
    else await restore(file);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
