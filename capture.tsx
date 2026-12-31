// `/btw` and `/fork-btw` in the composer: offered in the `/` list, and taken at the send. The composer has no hook on its send, so a
// part inside it, drawing nothing at rest, listens on the composer's own element before the composer does: the Send
// and Queue keys, and a press of Send. A message that isn't the command goes on untouched.

import { Composer, Text } from "@earendil-works/elanor-react";
import { type FacetSelf, uuidv7 } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Command,
	ErrorLine,
	slotOf,
	useAction,
	useHeld,
	useHost,
	useKeyMatch,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ComposerButtonProps,
	composerPart,
	type TextSourceProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { asked, COMMAND, FORK_COMMAND, forkAsked, titleOf, wordsOf } from "./command.ts";
import { Asides } from "./contract.ts";
import { InAside, useForkOut } from "./fork-out.ts";
import { messages } from "./messages.ts";
import { AsidePane, FirstQuestion } from "./own.web.ts";
import { btwPlugin } from "./plugin.ts";

const NO_READ = [] as const;

/** The composer's own Send and Queue commands, by id: whatever keys the person gave them. */
const SEND: Command = { id: "pi.transcript.send" as Command["id"], title: messages.message("hint"), keys: ["enter"] };
const QUEUE: Command = {
	id: "pi.transcript.queue" as Command["id"],
	title: messages.message("hint"),
	keys: ["alt+enter"],
};

/** Contributes `/btw` to every session composer. */
export function btwCommand(self: FacetSelf): void {
	composerPart(self, { slot: "controls", part: btwPlugin.id("capture"), component: Capture });
	composerPart(self, {
		slot: "suggestions",
		part: btwPlugin.id("command"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("suggestions"), source: CommandSource },
	});
}

/** The commands in the list, where a session's area can show an aside. */
function CommandSource({ query, where, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const offered = side !== undefined && where.session !== undefined && where.conversation !== undefined;
	const inAside = useContext(InAside);
	const hint = t("hint");
	const forkHint = t("forkHint");
	useEffect(() => {
		const commands = [
			// An aside has no asides of its own.
			...(inAside ? [] : [{ command: COMMAND, hint }]),
			{ command: FORK_COMMAND, hint: forkHint },
		];
		const items = commands.flatMap(({ command, hint }) => {
			const score = offered ? rankLabel(query, command) : 0;
			return score > 0 ? [{ key: command, label: command, hint, score, insert: `/${command} ` }] : [];
		});
		report({ query, items, done: true });
	}, [query, report, offered, inAside, hint, forkHint]);
	return null;
}

function Capture({ where }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = where;
	const side = useSessionSide();
	const host = useHost();
	const composer = Composer.useActions();
	const asides = useHeld(Asides, session === undefined ? undefined : { session }, NO_READ);
	const send = asides.kind === "ready" ? asides.held.can.send : undefined;
	const { pending, run } = useAction(asides.kind === "ready" ? asides.held : undefined);
	const [problem, setProblem] = useState<string>();
	const isSend = useKeyMatch(SEND);
	const isQueue = useKeyMatch(QUEUE);
	const mark = useRef<HTMLSpanElement>(null);

	const fork = useForkOut(session);
	const [forking, setForking] = useState(false);

	/** Takes the message when it is one of the commands; whether it did. */
	const take = useEffectEvent((prompt: HTMLElement): boolean => {
		if (side === undefined || send === undefined || conversation === undefined) return false;
		const value = composer.getValue();
		const name = value.length === 1 && typeof value[0] === "string" ? forkAsked(value[0]) : undefined;
		if (name !== undefined) {
			if (pending) return true;
			setProblem(undefined);
			setForking(true);
			void run(async (ctx) => {
				const open = await fork(conversation, name, ctx);
				clear(prompt);
				open();
			}).then((result) => {
				setForking(false);
				if (result.kind === "failed") setProblem(result.error);
			});
			return true;
		}
		const question = asked(value);
		if (question === undefined) return false;
		if (pending) return true;
		if (question.kind === "uploading") {
			setProblem(t("uploading"));
			return true;
		}
		setProblem(undefined);
		const { parts } = question;
		void run((ctx) =>
			parts.length === 0
				? send.latest({ conversation }, ctx)
				: send.start({ conversation, title: titleOf(wordsOf(parts)) }, ctx),
		).then((result) => {
			// The text stays in the field until its aside is there, so a refusal loses nothing.
			if (result.kind === "busy") return;
			if (result.kind === "failed") return setProblem(result.error);
			if (result.value === null) return setProblem(t("nothingYet"));
			if (parts.length > 0)
				slotOf(host, FirstQuestion, result.value.conversation).set({ parts, requestId: uuidv7(), state: "new" });
			clear(prompt);
			side.open(AsidePane, result.value);
		});
		return true;
	});

	const onKey = useEffectEvent((event: KeyboardEvent) => {
		const prompt = promptOf(event.target);
		if (prompt === undefined || event.isComposing || event.keyCode === 229) return;
		// An open list at the caret takes Enter first; on a touch screen Enter adds a line.
		if (prompt.hasAttribute("data-popup-open")) return;
		const sends = isQueue(event) || (isSend(event) && !matchMedia("(pointer: coarse)").matches);
		if (!sends || !take(prompt)) return;
		event.preventDefault();
		event.stopPropagation();
	});
	const onPress = useEffectEvent((event: MouseEvent, root: HTMLElement) => {
		if (!(event.target instanceof Element) || event.target.closest("[data-composer-send]") === null) return;
		const prompt = root.querySelector<HTMLElement>("[data-message]");
		if (prompt === null || !take(prompt)) return;
		event.preventDefault();
		event.stopPropagation();
	});
	useEffect(() => {
		const root = mark.current?.closest<HTMLElement>("[data-composer]");
		if (root === null || root === undefined) return;
		const key = (event: KeyboardEvent) => onKey(event);
		const press = (event: MouseEvent) => onPress(event, root);
		root.addEventListener("keydown", key, true);
		root.addEventListener("click", press, true);
		return () => {
			root.removeEventListener("keydown", key, true);
			root.removeEventListener("click", press, true);
		};
	}, []);

	return (
		<>
			<span hidden ref={mark} />
			{pending ? <Text data-btw-opening="">{t(forking ? "forking" : "opening")}</Text> : null}
			{pending || problem === undefined ? null : <ErrorLine text={problem} />}
		</>
	);
}

/** The composer's text field `target` is in. */
function promptOf(target: EventTarget | null): HTMLElement | undefined {
	return target instanceof Element ? (target.closest<HTMLElement>("[data-message]") ?? undefined) : undefined;
}

/** Empties the composer's field as a person would, by selecting everything and deleting it: Undo brings it back. */
function clear(prompt: HTMLElement): void {
	prompt.focus();
	document.execCommand("selectAll");
	document.execCommand("delete");
}
