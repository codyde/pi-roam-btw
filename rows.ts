// What an aside shows of its conversation: what came after the fork, as few kinds of row as a small chat needs.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { AssistantMessage, EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";
import { ForkedInto } from "./contract.ts";

/** A row: a question, an answer's words, the tools used between them, or the session it became. */
export type Row = { readonly key: string } & (
	| { readonly kind: "question"; readonly text: string }
	| { readonly kind: "answer"; readonly text: string }
	| { readonly kind: "tools"; readonly names: readonly string[] }
	| { readonly kind: "forked"; readonly session: string; readonly name: string }
);

type Part = { readonly type: string; readonly text?: string };

/** The rows of `entries` newer than `after`. */
export function rowsOf(entries: readonly EntryRecord[], after: number): Row[] {
	const rows: Row[] = [];
	for (const entry of entries) {
		if (entry.id <= after) continue;
		const key = String(entry.id);
		if (ForkedInto.is(entry)) {
			rows.push({ kind: "forked", key, ...entry.data });
			continue;
		}
		const [message] = entry.model ?? [];
		if (inputAuthor(entry) !== undefined && message?.role === "user") {
			rows.push({ kind: "question", key, text: saidText(message.content as readonly Part[], entry) });
		} else if (message?.role === "assistant") {
			const text = answerText(message);
			if (text !== "") rows.push({ kind: "answer", key, text });
			const names = message.content.flatMap((part) => (part.type === "toolCall" ? [part.name] : []));
			if (names.length === 0) continue;
			const last = rows.at(-1);
			if (last?.kind !== "tools") rows.push({ kind: "tools", key: `${key}-tools`, names: [...new Set(names)] });
			else rows[rows.length - 1] = { ...last, names: [...new Set([...last.names, ...names])] };
		}
	}
	return rows;
}

/** The words of an answer, whole or still written. */
export function answerText(message: Pick<AssistantMessage, "content">): string {
	return message.content
		.flatMap((part) => (part.type === "text" ? [part.text] : []))
		.join("\n\n")
		.trim();
}

/** What an input's sender said, without what the harness puts around it for the agent. */
export function saidText(
	content: readonly Part[],
	entry: { readonly kind: string; readonly data?: JsonValue | undefined },
): string {
	return saidParts(content, entry)
		.flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : []))
		.join("\n\n");
}

/** What the agent does now: the words it writes, whether it works, and how its last run failed. */
export function liveOf(live: LiveState | undefined) {
	const message = live?.generation?.message;
	return {
		busy: live?.run !== undefined,
		writing: message === undefined ? "" : answerText(message),
		calling: (live?.tools?.length ?? 0) > 0,
		failure: live?.runFailure,
	};
}

/** The questions waiting for the agent's next step, from Durable's inbox document. */
export function queuedOf(inbox: unknown): { readonly id: number; readonly text: string }[] {
	type Item = {
		readonly id: number;
		readonly mode: string;
		readonly content?: readonly Part[];
		readonly entry?: { readonly kind: string; readonly data?: JsonValue };
	};
	const items = (inbox as { readonly items?: readonly Item[] } | undefined)?.items ?? [];
	return items.flatMap(({ id, mode, content, entry }) =>
		mode === "write" || entry === undefined || inputAuthor(entry) === undefined || !Array.isArray(content)
			? []
			: [{ id, text: saidText(content, entry) }],
	);
}
