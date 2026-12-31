// Reads `/btw [question]` out of a composer's value: text, and chips the transcript plugin made (their shapes are read
// as data, since it exports no type for them).

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";

import { NAME_MAX, TITLE_MAX } from "./contract.ts";

/** One part of a question, as a send carries it: words or a mention, whose subject is JSON. */
export type QuestionPart = string | (Omit<MentionPart, "subject"> & { readonly subject: JsonValue });

/** A title for an aside asked with `text`: its first line, cut short. */
export function titleOf(text: string): string {
	const line = text.trim().split("\n")[0]?.trim() ?? "";
	return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

/** The command as typed. */
export const COMMAND = "btw";

/** The command that makes a side chat a session of its own, with the new session's name after it if given. */
export const FORK_COMMAND = "fork-btw";

const FORK = new RegExp(`^\\s*/${FORK_COMMAND}(?:\\s+([\\s\\S]*))?$`);

/** The name `text` gives the session it asks for (`""`: none given); `undefined` when it isn't the command. */
export function forkAsked(text: string): string | undefined {
	const found = FORK.exec(text);
	if (found === null) return undefined;
	return (found[1] ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

/** A chip in the composer, as far as a question reads it. */
type Chip = { readonly kind: string; readonly text?: unknown };

/** What a composer's value asks: an aside with `parts` (none: the last aside), or a question whose files aren't there yet. */
export type Asked = { readonly kind: "ask"; readonly parts: readonly QuestionPart[] } | { readonly kind: "uploading" };

const START = new RegExp(`^\\s*/${COMMAND}(?:\\s+|$)`);

/** What `value` asks; `undefined` when it isn't the command. */
export function asked(value: readonly unknown[]): Asked | undefined {
	const [first, ...rest] = value;
	if (typeof first !== "string" || !START.test(first)) return undefined;
	const parts: QuestionPart[] = [];
	const say = (text: string) => {
		const last = parts.at(-1);
		if (typeof last === "string") parts[parts.length - 1] = last + text;
		else if (text !== "") parts.push(text);
	};
	say(first.replace(START, ""));
	for (const segment of rest) {
		if (typeof segment === "string") {
			say(segment);
			continue;
		}
		const chip = segment as Chip;
		if (chip.kind === "upload") return { kind: "uploading" };
		if (chip.kind === "mention") {
			// The composer's own chip: a send's mention with an id beside it.
			const { type, subject, label } = segment as Exclude<QuestionPart, string>;
			parts.push({ kind: "mention", type, subject, label });
		} else if (typeof chip.text === "string") say(chip.kind === "quote" ? quoted(chip.text) : chip.text);
	}
	const blank = parts.every((part) => typeof part === "string" && part.trim() === "");
	return { kind: "ask", parts: blank ? [] : parts };
}

/** `text` as a Markdown quote in a paragraph of its own. */
function quoted(text: string): string {
	return `\n\n${text.replace(/^/gm, "> ")}\n\n`;
}

/** The words of `parts`, a mention as `@<label>`. */
export function wordsOf(parts: readonly QuestionPart[]): string {
	return parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join("");
}
