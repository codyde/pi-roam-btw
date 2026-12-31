// An aside's tab: a small chat of its own beside the thread, showing only what was said in it (what it knows of the
// thread stays out of sight), over the usual composer.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Message, Text } from "@earendil-works/elanor-react";
import { checkValue, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConversationTranscript,
	type ConversationView,
	type EntryRecord,
	ErrorLine,
	type LiveState,
	type RouteShape,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import {
	Composer,
	type ComposerProps,
	type EntryRendererProps,
	type SidePartProps,
	type SideTabNameProps,
	TranscriptDock,
	WorkingMark,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { forkAsked, wordsOf } from "./command.ts";
import type { Aside } from "./contract.ts";
import { InAside, useForkOut } from "./fork-out.ts";
import { messages } from "./messages.ts";
import { FirstQuestion } from "./own.web.ts";
import styles from "./pane.module.css";
import { liveOf, queuedOf, type Row, rowsOf } from "./rows.ts";

/** The tab's piece of the address: the aside's conversation and the entry it starts after. */
export const asideRoute: RouteShape<Aside> = {
	parse: ([key, after, ...inner]) => {
		if (key === undefined || after === undefined || !/^\d{1,15}$/.test(after)) return undefined;
		if (checkValue(ConversationKey, key) !== undefined) return undefined;
		return { value: { conversation: key as ConversationKey, after: Number(after) }, inner };
	},
	format: ({ conversation, after }) => [conversation, String(after)],
};

const VIEW = ["view"] as const;

/** The parts of the composer an aside takes: no `/btw` in it (its `controls`), one aside is enough. */
const SLOTS: ComposerProps["slots"] = ["suggestions", "attach"];

/** The tab of the aside `route.value`. */
export function AsideView({ session, route }: SidePartProps<Aside>) {
	const { t } = useMessages(messages);
	const { conversation } = route.value;
	const hold = useHeld(AgentConversation, { session, conversation }, VIEW);
	switch (hold.kind) {
		case "loading":
			return <Skeleton />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("unavailable")} />;
		case "ready": {
			// Durable's view, `unknown` in the contract; `null` for a conversation the session doesn't have.
			const view = hold.held.data.view as ConversationView | null;
			if (view === null) return <ErrorLine text={t("unavailable")} />;
			return <Chat aside={route.value} feed={hold.held} key={conversation} session={session} view={view} />;
		}
	}
}

type Feed = Extract<ReturnType<typeof useFeed>, { kind: "ready" }>["held"];
function useFeed(session: SessionId, conversation: ConversationKey) {
	return useHeld(AgentConversation, { session, conversation }, VIEW);
}

function Chat(props: {
	readonly session: SessionId;
	readonly aside: Aside;
	readonly feed: Feed;
	readonly view: ConversationView;
}) {
	const { t } = useMessages(messages);
	const { session, feed, view } = props;
	const { conversation, after } = props.aside;
	const { overlap, error } = useAction(feed);
	const { send, stop } = feed.can;
	const entries = useEntries(feed, view, after);
	const rows = useMemo(() => rowsOf(entries, after), [entries, after]);
	const { busy, writing, calling, failure } = liveOf(view.docs["pi.live"] as LiveState | undefined);

	// The question `/btw` came with, sent once by whoever shows the aside first; the worker drops a repeat of its id.
	const [first, setFirst] = usePageSlot(FirstQuestion, conversation);
	const ask = useEffectEvent(() => {
		if (first?.state !== "new" || send === undefined) return;
		setFirst({ ...first, state: "sent" });
		const { parts, requestId } = first;
		void overlap((ctx) => send.submit({ parts: [...parts], whenBusy: "steer", requestId }, ctx)).then((result) => {
			if (result.kind === "failed") setFirst(undefined);
		});
	});
	const asking = first?.state === "new" && send !== undefined;
	useEffect(() => {
		if (asking) ask();
	}, [asking]);
	const queued = queuedOf(view.docs["pi.inbox"]);
	const placed = queued.length > 0 || rows.some(({ kind }) => kind === "question");
	const pending = first === undefined || placed ? undefined : wordsOf(first.parts);

	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const fork = useForkOut(session);
	const submit = useCallback<ComposerProps["send"]>(
		async (parts, { whenBusy }, ctx) => {
			const name = parts.every((part) => typeof part === "string") ? forkAsked(parts.join("")) : undefined;
			// A refusal puts the text back with its words, as any send's.
			if (name !== undefined) return (await fork(conversation, name, ctx))();
			return send?.submit({ parts: [...parts], whenBusy, requestId: uuidv7() }, ctx);
		},
		[send, fork, conversation],
	);
	const list = useRef<HTMLDivElement>(null);
	useStickToEnd(list, `${rows.length} ${queued.length} ${writing.length} ${busy} ${pending ?? ""}`);
	const waiting = busy || pending !== undefined;

	return (
		<div className={styles.pane} data-btw-pane={conversation}>
			<div className={styles.list} data-btw-list="" ref={list}>
				<div className={styles.rows}>
					<Text className={styles.about}>{t("about")}</Text>
					{rows.map((row) => (
						<RowView key={row.key} row={row} />
					))}
					{pending === undefined ? null : <Question pending text={pending} />}
					{queued.map(({ id, text }) => (
						<Question key={id} pending text={text} />
					))}
					{rows.length === 0 && !waiting ? <Text className={styles.about}>{t("empty")}</Text> : null}
					{writing === "" ? null : <Markdown breaks text={writing} writing />}
					{waiting && writing === "" ? (
						<output className={styles.working}>
							<WorkingMark working />
							<Text>{t(calling ? "working" : "thinking")}</Text>
						</output>
					) : null}
					{waiting || failure === undefined ? null : failure.reason === "aborted" ? (
						<Text className={styles.about}>{t("stopped")}</Text>
					) : (
						<ErrorLine text={failure.detail ?? t("failed")} />
					)}
					<ErrorLine text={error} />
				</div>
			</div>
			{send === undefined ? null : (
				<TranscriptDock>
					<InAside value={true}>
						<Composer
							draft={`${session}/${conversation}`}
							placeholder={t("placeholder")}
							send={submit}
							slots={SLOTS}
							stop={busy ? stop?.abort : undefined}
							where={where}
						/>
					</InAside>
				</TranscriptDock>
			)}
		</div>
	);
}

function RowView({ row }: { readonly row: Row }) {
	const { t } = useMessages(messages);
	switch (row.kind) {
		case "question":
			return <Question text={row.text} />;
		case "answer":
			return (
				<div data-btw-answer="">
					<Markdown breaks text={row.text} />
				</div>
			);
		case "tools":
			return <Text className={styles.about}>{t("usedTools", row.names.join(", "))}</Text>;
		case "forked":
			return <SessionLine name={row.name} session={row.session} text={t("forkedInto")} />;
	}
}

/** The line a new session's transcript has where the copied history ends (`ForkedFrom`). */
export function ForkedFromLine({ entry }: EntryRendererProps<{ session: string; name: string }>) {
	const { t } = useMessages(messages);
	return <SessionLine name={entry.data.name} session={entry.data.session} text={t("forkedFrom")} />;
}

/** `text`, then the session it names as a link. */
function SessionLine(props: { readonly text: string; readonly session: string; readonly name: string }) {
	const links = useLinks();
	// Written by this plugin's own code, from a session's id.
	const target = { kind: "workspace", workspace: props.session as SessionId } as const;
	return (
		<Text className={styles.about} data-btw-forked={props.session}>
			{props.text} <a href={links.href(target)}>{props.name}</a>
		</Text>
	);
}

function Question({ text, pending = false }: { readonly text: string; readonly pending?: boolean }) {
	return (
		<Message.Root align="end" data-btw-question="" pending={pending}>
			<Message.Bubble>
				<Message.Text>{text}</Message.Text>
			</Message.Bubble>
		</Message.Root>
	);
}

function Skeleton() {
	return (
		<div aria-busy="true" className={styles.rows}>
			<Message.Skeleton align="end" lines={1} />
			<Message.Skeleton lines={3} />
		</div>
	);
}

/**
 * Every entry of the aside: the view is a window over the newest ones, so what leaves it is kept, and what a reopened
 * tab lacks between the fork and the window is loaded.
 */
function useEntries(feed: Feed, view: ConversationView, after: number): readonly EntryRecord[] {
	const { overlap } = useAction(feed);
	const read = feed.can.read;
	const [transcript] = useState(
		() =>
			new ConversationTranscript(async (query, limit, context) => {
				const { order = "descending", minEntryId, maxEntryId } = query;
				const page = await read!.entries(
					{
						order,
						limit,
						...(minEntryId === undefined ? {} : { minEntry: minEntryId }),
						...(maxEntryId === undefined ? {} : { maxEntry: maxEntryId }),
					},
					context,
				);
				const items = page.items as readonly EntryRecord[];
				// The feed answers oldest first, Durable's loader in the query's order. `next` only says there are more.
				return { items: order === "descending" ? [...items].reverse() : items, ...(page.more ? { next: {} } : {}) };
			}),
	);
	const [loads, setLoads] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a load adds items to the same view.
	const { items } = useMemo(() => transcript.merge(view), [transcript, view, loads]);
	const entries = useMemo(() => items.flatMap((item) => (item.kind === "entry" ? [item.entry] : [])), [items]);
	const gap = items.find((item) => item.kind === "gap" && item.upTo > after);
	const earlier = items[0]?.kind === "earlier" && (entries[0]?.id ?? 0) > after + 1;
	const load = useEffectEvent(() =>
		overlap(async (ctx) => {
			if (gap?.kind === "gap") await transcript.fillGap(gap, ctx);
			else if (earlier) await transcript.loadEarlier(ctx);
		}).then((result) => {
			if (result.kind === "done") setLoads((count) => count + 1);
		}),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: again after each load, until nothing of the aside is missing.
	useEffect(() => {
		if (gap !== undefined || earlier) void load();
	}, [gap, earlier, loads]);
	return entries;
}

/** Keeps `list` at its end as `content` grows, unless the reader scrolled up. */
function useStickToEnd(list: React.RefObject<HTMLDivElement | null>, content: string): void {
	const stuck = useRef(true);
	useEffect(() => {
		const element = list.current;
		if (element === null) return;
		const scrolled = () => {
			stuck.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
		};
		element.addEventListener("scroll", scrolled, { passive: true });
		return () => element.removeEventListener("scroll", scrolled);
	}, [list]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `content` is what makes it grow.
	useLayoutEffect(() => {
		const element = list.current;
		if (element !== null && stuck.current) element.scrollTop = element.scrollHeight;
	}, [list, content]);
}

/** The tab's name: the aside's first question, cut short. */
export function AsideTabName({ session, value, onName }: SideTabNameProps<Aside>) {
	const { conversation, after } = value;
	const hold = useFeed(session, conversation);
	const [first] = usePageSlot(FirstQuestion, conversation);
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const asked = view === null ? undefined : rowsOf(view.entries, after).find(({ kind }) => kind === "question");
	const text = asked?.kind === "question" ? asked.text : first === undefined ? undefined : wordsOf(first.parts);
	const line = text?.trim().split("\n")[0];
	const name =
		line === undefined || line === "" ? undefined : line.length > 32 ? `${line.slice(0, 31).trimEnd()}…` : line;
	// Once named, it stays: the first question can leave the view's window in a long aside.
	useEffect(() => {
		if (name !== undefined) onName(name);
	}, [name, onName]);
	return null;
}
