const { createHash, randomBytes } = require("node:crypto");
const { createServer } = require("node:http");

function createGosBridge({ launch }) {
	const tickets = new Map();
	const byToken = new Map();
	let server, listening;
	const json = (res, status, data) => {
		res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
		res.end(JSON.stringify(data));
	};
	async function handle(req, res) {
		const ticket = byToken.get(req.headers.authorization?.replace(/^Bearer /, ""));
		if (req.headers.origin || req.headers.host !== `127.0.0.1:${server.address().port}` || !ticket || req.url !== "/exercise") {
			return json(res, 404, { error: "Exercise connection expired. Open it again from LearnHarness." });
		}
		if (req.method === "GET") return json(res, 200, { ...ticket.exercise, closed: ticket.closed });
		if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return json(res, 405, {});
		let size = 0;
		const chunks = [];
		for await (const chunk of req) {
			size += chunk.length;
			if (size > 512 * 1024) return json(res, 413, { error: "Submission is too large." });
			chunks.push(chunk);
		}
		let input;
		try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return json(res, 400, {}); }
		if (!input || typeof input.id !== "string" || !/^[a-f0-9]{32}$/.test(input.id) ||
			typeof input.code !== "string" || !input.code.trim() || input.code.length > 65536 ||
			typeof input.thinking !== "string" || input.thinking.length > 8192) return json(res, 400, { error: "Invalid submission." });
		const digest = createHash("sha256").update(JSON.stringify([input.code, input.thinking])).digest("hex");
		const previous = ticket.attempts.get(input.id);
		if (previous) {
			return previous.digest === digest
				? json(res, 200, { status: previous.status }) : json(res, 409, { error: "Submission ID already used." });
		}
		if (ticket.closed || ticket.attempts.size >= 200) return json(res, 409, { error: "This exercise no longer accepts deliveries." });
		if (ticket.pending) return json(res, 409, { error: "Another delivery is still being processed." });
		const attempt = { id: input.id, code: input.code, thinking: input.thinking, digest, status: "waiting", expires: Date.now() + 12000 };
		ticket.attempts.set(attempt.id, attempt);
		ticket.pending = attempt;
		const timer = setTimeout(() => {
			if (attempt.status === "waiting") {
				attempt.status = "refused";
				delete attempt.code; delete attempt.thinking;
				ticket.pending = null;
			}
		}, 12000);
		timer.unref();
		return json(res, 200, { status: attempt.status });
	}
	return {
		async open(owner, input) {
			if (process.platform !== "linux") throw new Error("Go's integration is available on Linux.");
			if (!input || typeof input.key !== "string" || !input.key || input.key.length > 2048 ||
				!['lesson', 'practice'].includes(input.mode) || typeof input.statement !== "string" || !input.statement.trim() ||
				input.statement.length > 16384 || typeof input.starterCode !== "string" || input.starterCode.length > 65536) {
				throw new Error("Invalid Go exercise.");
			}
			if (!listening) {
				server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
					void handle(req, res).catch(() => { if (!res.headersSent && !res.destroyed) json(res, 400, {}); });
				});
				listening = new Promise((resolve, reject) => {
					server.once("error", reject);
					server.listen(0, "127.0.0.1", () => resolve(server.address().port));
				});
			}
			const port = await listening;
			let ticket = tickets.get(input.key);
			if (ticket && ticket.owner !== owner) {
				if (ticket.pending) throw new Error("Wait for the current delivery before reconnecting.");
				ticket.owner = owner;
			}
			if (!ticket) {
				if (tickets.size >= 256) throw new Error("Too many open exercise connections. Restart LearnHarness.");
				const token = randomBytes(32).toString("hex");
				const id = createHash("sha256").update(input.key).digest("hex");
				ticket = { owner, exercise: { id, mode: input.mode, statement: input.statement, starterCode: input.starterCode }, token, attempts: new Map(), pending: null, closed: false };
				tickets.set(input.key, ticket);
				byToken.set(token, ticket);
			}
			await launch(port, ticket.token);
		},
		take(owner, key) {
			const ticket = tickets.get(key), attempt = ticket?.pending;
			if (ticket?.owner !== owner || attempt?.status !== "waiting" || attempt.expires < Date.now()) return null;
			attempt.status = "processing";
			const { id, code, thinking } = attempt;
			delete attempt.code; delete attempt.thinking;
			return { id, code, thinking };
		},
		settle(owner, key, id, status) {
			const ticket = tickets.get(key), attempt = ticket?.pending;
			if (!ticket || ticket.owner !== owner || !attempt || attempt.id !== id || attempt.status !== "processing" ||
				!["saved", "refused", "uncertain"].includes(status)) return false;
			attempt.status = status;
			ticket.pending = null;
			if (status === "uncertain" || (status === "saved" && ticket.exercise.mode === "lesson")) ticket.closed = true;
			return status === "saved" && ticket.exercise.mode === "lesson";
		},
		close() { server?.close(); server?.closeAllConnections(); tickets.clear(); byToken.clear(); },
	};
}

module.exports = { createGosBridge };
