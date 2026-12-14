const { execFile, spawn } = require("node:child_process");
const { constants, accessSync, statSync } = require("node:fs");
const fs = require("node:fs/promises");
const { homedir } = require("node:os");
const path = require("node:path");
const { createGosBridge } = require("./bridge.cjs");

const type = { id: "external-go", label: "Go's exercise", contractVersion: 1 };
const payload = {
	type: "object", additionalProperties: false, required: ["starterCode"],
	properties: { starterCode: { type: "string", maxLength: 16000, description: "Starter code for a single Go file." } },
};
const code = { type: "string", pattern: "\\S", maxLength: 65536 };

function findExecutable(configured) {
	const configuredPath = configured || process.env.LH_GOS_PATH;
	const candidates = configuredPath ? [configuredPath] : [
		path.join(homedir(), ".local/bin/gos"),
		...(process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute).map(dir => path.join(dir, "gos")),
	];
	return candidates.find(file => {
		try { if (path.isAbsolute(file)) { accessSync(file, constants.X_OK); return statSync(file).isFile(); } }
		catch { return false; }
	});
}

function desktopEnv() {
	const env = {};
	for (const key of ["HOME", "PATH", "USER", "LANG", "LC_ALL", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "XDG_DATA_DIRS", "GOS_DATA_DIR", "GOROOT", "GOPATH"]) {
		if (process.env[key] !== undefined) env[key] = process.env[key];
	}
	return env;
}

function activate(ctx) {
	const settings = path.join(ctx.dataDirectory, "settings.json");
	let executablePath = "";
	let status = { state: "checking", executablePath };
	let probe, currentExecutable;
	const check = () => {
		if (probe) return probe;
		probe = (async () => {
			const desktop = process.platform === "linux" && process.env.LH_DESKTOP_SERVER === "1";
			const executable = desktop && findExecutable(executablePath);
			let state = desktop ? "missing" : "unsupported";
			if (executable) {
				state = await new Promise(resolve => {
					execFile(executable, ["--learnharness-status"], { timeout: 2000, maxBuffer: 4096, env: desktopEnv(), signal: ctx.signal }, (error, stdout) => {
						const match = !error && /^gos-learnharness-v1 (true|false)$/.exec(stdout.trim());
						resolve(match ? match[1] === "true" ? "ready" : "disabled" : "incompatible");
					});
				});
			}
			currentExecutable = state === "ready" ? executable : undefined;
			return status = { state, executablePath, ...(executable ? { detectedPath: executable } : {}) };
		})().finally(() => { probe = undefined; });
		return probe;
	};
	const bridge = createGosBridge({ launch(port, token) {
		return new Promise((resolve, reject) => {
			const child = spawn(currentExecutable, ["--learnharness", String(port), token], { detached: true, stdio: "ignore", env: desktopEnv() });
			child.once("spawn", () => { child.unref(); resolve(); });
			child.once("error", () => reject(new Error("Could not open Go's. Check its executable in plugin settings.")));
		});
	} });
	const canPose = () => status.state === "ready";
	ctx.cleanup(ctx.registerQuestionType({ ...type, showThinking: true,
		questionSchema: { ...payload, required: [...payload.required, "modelSolution"], properties: { ...payload.properties, modelSolution: { type: "string", pattern: "\\S" } } },
		answerSchema: code,
		teach: { toolName: "gos_exercise", description: "Offer a short Go implementation, completion, or repair exercise when writing code reinforces the current lesson. Supply starterCode and a committed Markdown modelSolution. The learner submits from Go's; review their code and reasoning. No automatic test run." },
	}, { canPose }));
	ctx.cleanup(ctx.registerProblemType({ ...type, problemSchema: payload, submissionSchema: code,
		tool: { toolName: "gos_practice", description: "Pose a single-file Go exercise to implement, complete, or repair in Go's. Supply starterCode and commit modelSolution. Review each submitted attempt without automatic tests; use conclude when finished." },
	}, { canPose }));
	ctx.cleanup(ctx.handle("status", async () => { await initialization; return check(); }));
	ctx.cleanup(ctx.handle("configure", async (input) => {
		await initialization;
		if (process.platform !== "linux" || process.env.LH_DESKTOP_SERVER !== "1") throw new Error("This plugin requires the Linux desktop app.");
		const value = typeof input?.path === "string" ? input.path.trim() : null;
		if (value === null || value.length > 4096 || value.includes("\0") || (value && !path.isAbsolute(value))) throw new Error("Use an absolute executable path, or leave it blank for automatic detection.");
		await fs.writeFile(settings, JSON.stringify({ executablePath: value }), { mode: 0o600 });
		executablePath = value;
		await probe;
		return check();
	}));
	ctx.cleanup(ctx.handle("open", async input => {
		await initialization;
		if ((await check()).state !== "ready" || ctx.signal.aborted) throw new Error("Go's is unavailable. Check the plugin settings.");
		if (typeof input?.owner !== "string" || !/^[a-f0-9-]{36}$/.test(input.owner)) throw new Error("Invalid editor identity.");
		await bridge.open(input.owner, input.exercise);
		return null;
	}));
	ctx.cleanup(ctx.handle("take", input => bridge.take(input?.owner, input?.key)));
	ctx.cleanup(ctx.handle("settle", input => {
		bridge.settle(input?.owner, input?.key, input?.id, input?.status);
		return null;
	}));
	const initialization = (async () => {
		try { executablePath = (JSON.parse(await fs.readFile(settings, "utf8")).executablePath || ""); }
		catch (error) { if (error.code !== "ENOENT") throw error; }
		await check();
	})().catch(() => { status = { state: "incompatible", executablePath }; });
	const timer = setInterval(() => { void check().catch(() => {}); }, 10000);
	timer.unref();
	ctx.cleanup(() => { clearInterval(timer); bridge.close(); });
}

exports.activate = activate;
