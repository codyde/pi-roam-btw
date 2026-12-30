// An aside on a real session's worker with a scripted model: it knows the thread, the thread never hears of it, and it
// can start while the thread's agent is inside a round of tool calls.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type Message,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { latestAside, NOTE_ENTRY, startAside } from "../fork.ts";
import { rowsOf } from "../rows.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAIN = conversationKey(ROOT_CONVERSATION_ID);
const AUTHOR = { kind: "person", person: "p" as never, name: "Ann" } as const;

let server: TestServer;
let h: TestHarness;
beforeEach(async () => {
	server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(server, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	await h?.close(context);
	await server?.close(context);
});

async function ask(conversation: ConversationKey, text: string) {
	const open = await h.harness(context);
	const id = await open.submit(conversation, { text, requestId: uuidv7(), author: AUTHOR }, context);
	return (await open.durable.submission(id, context))!.wait(context);
}

async function entriesOf(conversation: ConversationKey) {
	const open = await h.harness(context);
	const found = (await open.durable.conversation(conversationId(conversation), context))!;
	return (await found.entries({ order: "ascending" }, 100, undefined, context)).items;
}

const textIn = (messages: readonly Message[]) => JSON.stringify(messages);

it("answers from the thread, keeps its own talk to itself, and is found again", async () => {
	h.respond([fauxAssistantMessage([fauxText("We chose Postgres.")])]);
	assert.equal((await h.ask("Which database?", context)).status, "done");
	const before = await entriesOf(MAIN);
	const { durable } = await h.harness(context);
	assert.equal(await latestAside(durable, MAIN, context), null);

	const aside = await startAside(durable, MAIN, context);
	let seen: readonly Message[] = [];
	h.respond([
		(request) => {
			seen = request.messages;
			return fauxAssistantMessage([fauxText("For its JSON columns.")]);
		},
	]);
	assert.equal((await ask(aside.conversation, "Why that one?")).status, "done");
	assert.match(textIn(seen), /We chose Postgres/, "it reads the thread");
	assert.match(textIn(seen), /<aside>/, "and knows it is an aside");

	const entries = await entriesOf(aside.conversation);
	assert.deepEqual(
		rowsOf(entries, aside.after).map((row) => (row.kind === "tools" ? row.names : row.text)),
		["Why that one?", "For its JSON columns."],
		"it shows what came after the fork alone",
	);
	assert.deepEqual(await entriesOf(MAIN), before, "the thread is as it was");
	assert.deepEqual(await latestAside(durable, MAIN, context), aside);
	const second = await startAside(durable, MAIN, context);
	assert.deepEqual(await latestAside(durable, MAIN, context), second, "the newest one");

	// The thread goes on, never hearing of it.
	h.respond([
		(request) => {
			seen = request.messages;
			return fauxAssistantMessage([fauxText("Done.")]);
		},
	]);
	assert.equal((await h.ask("Set it up.", context)).status, "done");
	assert.doesNotMatch(textIn(seen), /Why that one|<aside>/);
});

it("starts while the thread's agent is inside a round of tool calls, without the open round", async () => {
	const { durable } = await h.harness(context);
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	await h.ask("Hi", context);
	// A script that never ends, until the thread is stopped below.
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: "while (true) await null;" })], { stopReason: "toolUse" }),
	]);
	const open = await h.harness(context);
	await open.submit(MAIN, { text: "Work", requestId: uuidv7(), author: AUTHOR }, context);
	// The round is open once the answer with its call is committed.
	for (;;) {
		const last = (await entriesOf(MAIN)).at(-1);
		if (last?.model?.[0]?.role === "assistant" && JSON.stringify(last.model).includes("toolCall")) break;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const aside = await startAside(durable, MAIN, context);
	let seen: readonly Message[] = [];
	h.respond([
		(request) => {
			seen = request.messages;
			return fauxAssistantMessage([fauxText("Still going.")]);
		},
	]);
	assert.equal((await ask(aside.conversation, "How is it going?")).status, "done");
	assert.doesNotMatch(textIn(seen), /while \(true\)/, "no call without its result");
	assert.match(textIn(seen), /Work/, "but what was asked");
	const main = (await durable.conversation(ROOT_CONVERSATION_ID, context))!;
	await main.abort(context);
});

it("starts from an empty thread", async () => {
	const { durable } = await h.harness(context);
	const aside = await startAside(durable, MAIN, context);
	h.respond([fauxAssistantMessage([fauxText("Hi.")])]);
	assert.equal((await ask(aside.conversation, "Anyone?")).status, "done");
	const entries = await entriesOf(aside.conversation);
	assert.equal(entries.filter(({ kind }) => kind === NOTE_ENTRY).length, 1);
	assert.equal(rowsOf(entries, aside.after).length, 2);
});
