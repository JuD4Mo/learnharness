const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createGosBridge } = require("../plugins/gos-companion/src/bridge.cjs");

test("Go's deliveries are scoped, consumed once, and acknowledged only on save", { skip: process.platform !== "linux" }, async (t) => {
	let port, token;
	const bridge = createGosBridge({ launch: (p, k) => { port = p; token = k; } });
	t.after(() => bridge.close());
	const exercise = { key: "chat/exercise/1", mode: "lesson", statement: "Complete main", starterCode: "package main\n" };
	await bridge.open(17, exercise);
	const url = `http://127.0.0.1:${port}/exercise`;
	const get = async () => (await fetch(url, { headers: { Authorization: `Bearer ${token}` } })).json();
	assert.equal((await fetch(url)).status, 404);
	assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${token}`, Origin: "http://localhost" } })).status, 404);
	assert.equal((await get()).starterCode, exercise.starterCode);
	const id = "a".repeat(32);
	const input = { id, code: "package main\nfunc main() {}", thinking: "No output" };
	const post = (body) => fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
	assert.equal((await (await post(input)).json()).status, "waiting");
	assert.equal(bridge.take(18, exercise.key), null);
	assert.deepEqual(bridge.take(17, exercise.key), input);
	assert.equal(bridge.take(17, exercise.key), null);
	assert.equal((await (await post(input)).json()).status, "processing");
	assert.equal(bridge.settle(17, exercise.key, id, "saved"), true);
	assert.equal((await (await post(input)).json()).status, "saved");
	assert.equal((await post({ ...input, id: "b".repeat(32) })).status, 409);
	assert.equal((await get()).closed, true);

	const practice = { ...exercise, key: "chat/exercise/2", mode: "practice" };
	await bridge.open(17, practice);
	assert.equal((await (await post(input)).json()).status, "waiting");
	assert.deepEqual(bridge.take(17, practice.key), input);
	assert.equal(bridge.settle(17, practice.key, id, "saved"), false);
	assert.equal((await get()).closed, false);
	assert.equal((await (await post({ ...input, id: "b".repeat(32) })).json()).status, "waiting");
});
