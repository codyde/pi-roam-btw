// An aside's conversation in Durable: a fork of the one it is asked in, owned by a background task of that conversation,
// so the thread's Stop and idle waits never reach it. It is not registered as a subagent: the main agent neither lists
// it nor hears its answers. A fork keeps its parent's model, prompt and tools, so the provider's prompt cache holds.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	AssistantEntry,
	type ConversationId,
	defineTask,
	type EntryId,
	type EntryRecord,
	type Harness,
	ToolResultEntry,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { titleOf } from "./command.ts";
import { type Aside, ForkedInto } from "./contract.ts";
import { btwPlugin } from "./plugin.ts";
import { rowsOf } from "./rows.ts";

/** An aside's owner: done at once, it stays while the conversation it owns has work. */
export const AsideAnchor = defineTask<null, { phase: "done" }, null>({
	name: btwPlugin.id("anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_anchor, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_anchor, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** The entry an aside starts with: what tells its agent where it is. */
export const NOTE_ENTRY = btwPlugin.id("note");

/** What the aside's agent reads right before the first question. */
export const NOTE = `<aside>
The person opened an aside with /btw: a side chat that starts from a copy of the conversation above and shows beside it.
Another copy of you carries on with the work above; it never sees what is said here, and an unanswered message above is
its to answer. Answer the questions that follow, briefly, from what you already know. Look something up only when the
answer needs it. Do not continue the work above, and change nothing (files, settings, running programs) unless you are
asked to here.
</aside>`;

/** How many entries or conversations one read takes. */
const PAGE = 50;

/** Starts an aside from conversation `from`, in one commit. */
export function startAside(durable: Harness, from: ConversationKey, context: Context): Promise<Aside> {
	const parent = conversationId(from);
	return durable.commit(async (tx) => {
		const at = await forkPoint(tx, parent);
		const anchor = await tx.createTask(AsideAnchor, null, {
			ownership: { kind: "conversation" },
			conversationId: parent,
			background: true,
		});
		const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
		const aside =
			at === undefined ? await tx.createConversation(ownership) : await tx.forkConversation(parent, at, ownership);
		await tx.appendEntry(aside.id, {
			kind: NOTE_ENTRY,
			model: [{ role: "user", content: [{ type: "text", text: NOTE }], timestamp: Date.now() }],
		});
		return { conversation: conversationKey(aside.id), after: at ?? 0 };
	}, context);
}

/** The newest aside started from conversation `from`, but those that became sessions of their own. */
export function latestAside(durable: Harness, from: ConversationKey, context: Context): Promise<Aside | null> {
	return durable.commit(async (tx) => {
		const query = { ownerConversationId: conversationId(from), order: "descending" } as const;
		let page = await tx.scanConversations(query, PAGE);
		for (;;) {
			for (const { id, owner, parent } of page.items) {
				// A subagent is owned by a task of the thread too: the task's kind tells them apart.
				if (owner === undefined || (await tx.task(owner.taskId))?.kind !== AsideAnchor.definition.name) continue;
				if (ForkedInto.is((await tx.scanEntries({ conversationId: id }, 1)).items[0])) continue;
				return { conversation: conversationKey(id), after: parent?.at ?? 0 };
			}
			if (page.next === undefined) return null;
			page = await tx.scanConversations(query, PAGE, page.next);
		}
	}, context);
}

/** Conversation `key` as an aside; `null` when it isn't one. */
export function asideOf(durable: Harness, key: ConversationKey, context: Context): Promise<Aside | null> {
	return durable.commit(async (tx) => {
		const record = await tx.conversation(conversationId(key));
		if (record?.owner === undefined) return null;
		if ((await tx.task(record.owner.taskId))?.kind !== AsideAnchor.definition.name) return null;
		return { conversation: key, after: record.parent?.at ?? 0 };
	}, context);
}

/** The question `aside` started with, as its title; empty before it has one. */
export async function firstQuestion(durable: Harness, aside: Aside, context: Context): Promise<string> {
	const conversation = await durable.conversation(conversationId(aside.conversation), context);
	const page = await conversation?.entries(
		{ order: "ascending", minEntryId: (aside.after + 1) as EntryId },
		PAGE,
		undefined,
		context,
	);
	const first = rowsOf(page?.items ?? [], aside.after).find(({ kind }) => kind === "question");
	return first?.kind === "question" ? titleOf(first.text) : "";
}

/**
 * The newest entry of `conversation` a fork may end at: its newest, unless that is inside a round of tool calls still
 * running. No provider takes a call without its result, so the fork then ends right before that round.
 */
async function forkPoint(tx: Tx, conversation: ConversationId): Promise<EntryId | undefined> {
	const query = { conversationId: conversation };
	const answered = new Set<string>();
	let page = await tx.scanEntries(query, PAGE);
	const newest = page.items[0]?.id;
	let open = false;
	for (;;) {
		for (const entry of page.items) {
			// The entry right before the open round, whatever it is.
			if (open) return entry.id;
			if (ToolResultEntry.is(entry)) for (const id of resultsOf(entry)) answered.add(id);
			else if (AssistantEntry.is(entry)) {
				if (callsOf(entry).every((id) => answered.has(id))) return newest;
				open = true;
			}
		}
		if (page.next === undefined) return open ? undefined : newest;
		page = await tx.scanEntries(query, PAGE, page.next);
	}
}

/** The ids of the tool calls `entry`'s results answer. */
function resultsOf(entry: Pick<EntryRecord, "model">): string[] {
	return (entry.model ?? []).flatMap((message) => (message.role === "toolResult" ? [message.toolCallId] : []));
}

/** The ids of the tool calls `entry` makes. */
function callsOf(entry: Pick<EntryRecord, "model">): string[] {
	return (entry.model ?? []).flatMap((message) =>
		message.role === "assistant"
			? message.content.flatMap((part) => (part.type === "toolCall" ? [part.id] : []))
			: [],
	);
}
