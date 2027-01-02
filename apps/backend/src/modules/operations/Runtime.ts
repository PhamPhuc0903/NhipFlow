import { performance } from "node:perf_hooks";

type Stop = () => Promise<void>;

export const runtime = {
    draining: false,
    streams: new Set<() => void>(),
    workers: new Set<Stop>(),
    beginDrain() {
        this.draining = true;
        for (const close of this.streams) close();
        return Promise.allSettled([...this.workers].map((stop) => stop()));
    },
};

// Cache only briefly and share in-flight work, so parallel probes cannot amplify database load.
export function createReadiness(
    probe: (signal: AbortSignal) => Promise<void>,
    options = { timeoutMs: 3500, healthyMs: 5000, unhealthyMs: 1000 },
) {
    let cached: { value: boolean; until: number } | undefined;
    let active: Promise<boolean> | undefined;
    let last: boolean | undefined;
    async function run() {
        const controller = new AbortController();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                probe(controller.signal),
                new Promise<never>((_, reject) => {
                    timeout = setTimeout(() => {
                        const error = new Error("Readiness deadline exceeded");
                        controller.abort(error);
                        reject(error);
                    }, options.timeoutMs);
                }),
            ]);
            return true;
        } catch {
            return false;
        } finally {
            clearTimeout(timeout);
        }
    }
    return {
        async check() {
            if (runtime.draining) return false;
            if (cached && performance.now() < cached.until) return cached.value;
            if (!active) {
                active = run()
                    .then((value) => {
                        cached = {
                            value,
                            until:
                                performance.now() +
                                (value ? options.healthyMs : options.unhealthyMs),
                        };
                        if (last !== value) {
                            console.info(
                                JSON.stringify({
                                    event: "readiness",
                                    status: value ? "ready" : "unavailable",
                                }),
                            );
                            last = value;
                        }
                        return value;
                    })
                    .finally(() => {
                        active = undefined;
                    });
            }
            const value = await active;
            return !runtime.draining && value;
        },
    };
}

// One invocation at a time. Stop scheduling immediately and await the outstanding job.
export function startPeriodic(
    name: string,
    intervalMs: number,
    task: () => Promise<void>,
    immediate = true,
) {
    let active: Promise<void> | undefined;
    let stopped = false;
    function tick() {
        if (stopped || runtime.draining || active) return;
        active = Promise.resolve()
            .then(task)
            .catch(() => {
                console.error(JSON.stringify({ event: "worker_error", worker: name }));
            })
            .finally(() => {
                active = undefined;
            });
    }
    const timer = setInterval(tick, intervalMs);
    timer.unref();
    async function stop() {
        stopped = true;
        clearInterval(timer);
        await active;
        runtime.workers.delete(stop);
    }
    runtime.workers.add(stop);
    if (immediate) tick();
    return stop;
}
