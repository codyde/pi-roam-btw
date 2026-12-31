// An aside's history on its way into a new session's main conversation. Only what its agent still reads goes along:
// everything from the newest compaction's kept part on. The entries are stored ones, copied as they are (their images,
// tool results and prompt changes too), but for their ids, which each session gives anew: what names another entry (a
// compaction's start, an edit's target) is mapped. The aside's own note stays behind, as it bids the agent to touch
// nothing; the new session gets one of its own.

import { type Context, invalid, type JsonValue, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	type ContextEdit,
	type EntryDraft,
	type EntryId,
	type EntryRecord,
	type Harness,
	LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { ForkedFrom, ForkedInto } from "./contract.ts";
import { asideOf, NOTE_ENTRY } from "./fork.ts";
import { messages } from "./messages.ts";

/** How many entries one storage read takes, and about how much JSON one page carries. */
const READ = 50;
const PAGE_CHARS = 1_000_000;

/** How long a run may take to end before its side chat counts as working. */
const ENDING_MS = 1_500;

/** A copied entry on its way: a stored one without what the new session decides itself. */
type Copied = Pick<EntryRecord, "id" | "kind" | "model" | "data" | "head" | "edits">;

/** What the new session's agent reads where the copied history ends. */
const FORK_NOTE = `<forked>
This conversation was a side chat of another session. It is now a session of its own, and you are its main agent. The
history above came along. Any limit it had as a side chat no longer holds. Work asked for above, before the side chat
began, stays with the other session's agent: do not continue it unless you are asked to here. That session keeps what is
its own, such as its terminals, subagents and documents, and its agent may still be changing the same files: read a file
again before you rely on what is said about it above.
</forked>`;

/** Refuses an aside that can't be copied now: its agent works, or nothing was asked in it. */
export async function checkSettled(durable: Harness, conversation: ConversationKey, context: Context): Promise<void> {
	const id = conversationId(conversation);
	const working = async () => (await durable.snapshot(LiveDoc, id, context))?.run !== undefined;
	if (!(await working())) return;
	// A run ends a moment after its answer shows: one that is only ending is waited for.
	const ended = withAbortSignal(AbortSignal.timeout(ENDING_MS), context);
	await (await durable.conversation(id, context))?.waitForIdle(ended).catch(() => {});
	if (await working())
		throw invalid("args", "btw: this side chat's agent is working", { message: messages.message("stillWorking") });
}

/** A page of aside `key`'s history from entry `from` on (see `AsideCopy.read`). */
export async function readAside(durable: Harness, key: ConversationKey, from: number, context: Context) {
	if ((await asideOf(durable, key, context)) === null) throw invalid("args", `btw: ${key} is no side chat`);
	await checkSettled(durable, key, context);
	const id = conversationId(key);
	const marker = await durable.commit((tx) => tx.latestHeadMarker(id), context);
	const conversation = (await durable.conversation(id, context))!;
	const entries: Copied[] = [];
	let at = Math.max(from, marker?.head ?? 0);
	let chars = 0;
	for (;;) {
		const page = await conversation.entries(
			{ order: "ascending", minEntryId: at as EntryId },
			READ,
			undefined,
			context,
		);
		for (const entry of page.items) {
			at = entry.id + 1;
			const { kind, model, data, head, edits } = entry;
			// An older compaction's marker says nothing any more, and its start isn't in the copy.
			if (kind === NOTE_ENTRY || kind === ForkedInto.kind || (head !== undefined && entry.id !== marker?.id))
				continue;
			const copied: Copied = {
				id: entry.id,
				kind,
				...(model === undefined ? {} : { model }),
				...(data === undefined ? {} : { data }),
				...(head === undefined ? {} : { head }),
				...(edits === undefined ? {} : { edits }),
			};
			entries.push(copied);
			chars += JSON.stringify(copied).length;
			if (chars >= PAGE_CHARS) return { entries, next: at };
		}
		if (page.next === undefined) return { entries, next: null };
	}
}

/** Writes `copied` into conversation `main` of `durable`, which has none yet, in one commit (see `AsideCopy.write`). */
export async function writeCopy(
	durable: Harness,
	main: ConversationKey,
	copied: readonly unknown[],
	from: { readonly session: SessionId; readonly name: string },
	context: Context,
): Promise<void> {
	const id = conversationId(main);
	await durable.commit(async (tx) => {
		if ((await tx.latestEntryId(id)) !== undefined)
			throw invalid("args", "btw: a side chat's history only goes into a new session");
		const ids = new Map<EntryId, EntryId>();
		// Read by this plugin on the other session's worker, handed over by the server.
		for (const { id: old, head, edits, ...entry } of copied as readonly Copied[]) {
			const mapped = edits?.flatMap((edit): ContextEdit[] => {
				const target = ids.get(edit.target);
				return target === undefined ? [] : [{ ...edit, target }];
			});
			const start = head === old ? "self" : head === undefined ? undefined : ids.get(head);
			const draft: EntryDraft = {
				...entry,
				...(start === undefined ? {} : { head: start }),
				...(mapped === undefined || mapped.length === 0 ? {} : { edits: mapped }),
			};
			ids.set(old, (await tx.appendEntry(id, draft)).id);
		}
		await tx.appendEntry(id, {
			kind: ForkedFrom.kind,
			data: { session: from.session, name: from.name } satisfies JsonValue,
			model: [{ role: "user", content: [{ type: "text", text: FORK_NOTE }], timestamp: Date.now() }],
		});
	}, context);
}

/** Says at the end of aside `key` that it became session `to`, named `name`. */
export async function markForked(
	durable: Harness,
	key: ConversationKey,
	to: SessionId,
	name: string,
	context: Context,
): Promise<void> {
	await durable.commit(async (tx) => {
		await tx.appendEntry(conversationId(key), { kind: ForkedInto.kind, data: { session: to, name } });
	}, context);
}
