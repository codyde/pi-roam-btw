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
import { markForked, readAside, writeCopy } from "../copy.ts";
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
		rowsOf(entries, aside.after).map((row) => ("text" in row ? row.text : row.kind)),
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

/** Aside `conversation` of `h` copied into a new session's worker, page by page. */
async function copied(conversation: ConversationKey): Promise<TestHarness> {
	const { durable } = await h.harness(context);
	const entries: unknown[] = [];
	let from: number | null = 0;
	while (from !== null) {
		const page: Awaited<ReturnType<typeof readAside>> = await readAside(durable, conversation, from, context);
		// As they cross to the other worker: JSON.
		entries.push(...JSON.parse(JSON.stringify(page.entries)));
		from = page.next;
	}
	const next = await testHarness(server, { plugins: [ROOT] }, context);
	const target = await next.harness(context);
	await writeCopy(target.durable, MAIN, entries, { session: h.session, name: "Old" }, context);
	return next;
}

it("goes on as a session of its own, knowing the thread and the aside, free of the aside's limits", async () => {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: "return 41 + 1" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("We chose Postgres.")]),
		fauxAssistantMessage([fauxText("For its JSON columns.")]),
	]);
	await h.ask("Which database?", context);
	const { durable } = await h.harness(context);
	const aside = await startAside(durable, MAIN, context);
	await ask(aside.conversation, "Why that one?");
	const next = await copied(aside.conversation);
	try {
		let seen: readonly Message[] = [];
		next.respond([
			(request) => {
				seen = request.messages;
				return fauxAssistantMessage([fauxText("Sure.")]);
			},
		]);
		assert.equal((await next.ask("Go on, then.", context)).status, "done");
		const text = textIn(seen);
		for (const known of [/Which database/, /41 \+ 1/, /"42"/, /We chose Postgres/, /Why that one/, /JSON columns/])
			assert.match(text, known);
		assert.doesNotMatch(text, /<aside>/, "the aside's note stayed behind");
		assert.match(text, /<forked>/);
		// It takes one history, once, and only while it is empty.
		const target = await next.harness(context);
		await assert.rejects(writeCopy(target.durable, MAIN, [], { session: h.session, name: "Old" }, context));
	} finally {
		await next.close(context);
	}
	// What became a session is no longer the thread's last aside, until someone writes in it again.
	await markForked(durable, aside.conversation, h.session, "New", context);
	assert.equal(await latestAside(durable, MAIN, context), null);
	h.respond([fauxAssistantMessage([fauxText("Yes.")])]);
	await ask(aside.conversation, "Still here?");
	assert.deepEqual(await latestAside(durable, MAIN, context), aside);
});

it("takes a compacted conversation along as its agent reads it", async () => {
	const { durable } = await h.harness(context);
	const long = "All about the old days. ".repeat(6000);
	h.respond([fauxAssistantMessage([fauxText(long)]), fauxAssistantMessage([fauxText("Recent answer.")])]);
	await h.ask("Long ago?", context);
	await h.ask("Lately?", context);
	const aside = await startAside(durable, MAIN, context);
	h.respond([fauxAssistantMessage([fauxText("SUMMARY OF OLD")]), fauxAssistantMessage([fauxText("SUMMARY OF OLD")])]);
	const conversation = (await durable.conversation(conversationId(aside.conversation), context))!;
	const task = await conversation.compact(undefined, context);
	const { outcome } = (await durable.waitForTask(task, context)).state;
	assert.equal(outcome.status, "completed");
	await conversation.waitForIdle(context);
	assert.ok(
		(await entriesOf(aside.conversation)).some(({ head }) => head !== undefined),
		"compacted",
	);
	let own: readonly Message[] = [];
	h.respond([
		(request) => {
			own = request.messages;
			return fauxAssistantMessage([fauxText("Aside answer.")]);
		},
	]);
	await ask(aside.conversation, "And now?");
	const next = await copied(aside.conversation);
	try {
		let seen: readonly Message[] = [];
		next.respond([
			(request) => {
				seen = request.messages;
				return fauxAssistantMessage([fauxText("Sure.")]);
			},
		]);
		assert.equal((await next.ask("Go on.", context)).status, "done");
		// The same messages the aside's own agent read, but the aside's note; then what came after them.
		const kept = own.filter((message) => !textIn([message]).includes("<aside>"));
		assert.deepEqual(JSON.parse(textIn(seen.slice(0, kept.length))), JSON.parse(textIn(kept)));
		assert.match(textIn(kept), /SUMMARY OF OLD/);
		assert.doesNotMatch(textIn(seen), /Long ago/, "what the summary replaced stays out");
		assert.match(textIn(seen.slice(kept.length)), /Aside answer/);
	} finally {
		await next.close(context);
	}
});

it("refuses an aside whose agent works, and a conversation that is none", async () => {
	const { durable } = await h.harness(context);
	await assert.rejects(readAside(durable, MAIN, 0, context), /no side chat/);
	const aside = await startAside(durable, MAIN, context);
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: "while (true) await null;" })], { stopReason: "toolUse" }),
	]);
	const open = await h.harness(context);
	await open.submit(aside.conversation, { text: "Spin", requestId: uuidv7(), author: AUTHOR }, context);
	await assert.rejects(readAside(durable, aside.conversation, 0, context), /working/);
	await (await durable.conversation(conversationId(aside.conversation), context))!.abort(context);
});
