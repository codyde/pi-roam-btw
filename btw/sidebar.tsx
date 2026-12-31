// A session's side chats below its row in the sidebar. The rail has no slot for rows under a session, so a section of
// it that takes no room looks for the sessions' rows by their markers (`data-coding-item`, `data-coding-pinned-item`)
// and draws below each one, through a portal into an element of its own at the row's end. So they show wherever the
// session does: the tree, Pinned, another plugin's section. Without the markers nothing shows, and nothing breaks.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	CloseSmallIcon,
	createPortal,
	ErrorLine,
	ForumIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect, useRef, useState } from "react";
import { type Subchat, Subchats } from "./contract.ts";
import { messages } from "./messages.ts";
import { AsidePane } from "./own.web.ts";
import { asideRoute } from "./pane.tsx";
import { btwPlugin } from "./plugin.ts";
import styles from "./sidebar.module.css";

/** A session's row in the rail, and the element its side chats draw in. */
type Place = { readonly key: number; readonly session: SessionId; readonly element: HTMLElement };

const ROWS = '[data-coding-item-of="session"], [data-coding-pinned-item]';

/** How many side chats show below a session before the rest are asked for. */
const FIRST = 3;

export const SUBCHATS: CodingRailSection = {
	slot: "body",
	part: btwPlugin.id("subchats"),
	order: 95,
	component: SubchatsBelowSessions,
};

function SubchatsBelowSessions() {
	const mark = useRef<HTMLSpanElement>(null);
	const [places, setPlaces] = useState<readonly Place[]>([]);
	useLayoutEffect(() => {
		// The section's own box, which the rail leaves out only while it is empty.
		const section = mark.current?.parentElement;
		const rail = section?.parentElement;
		if (section === null || section === undefined || rail === null || rail === undefined) return;
		section.style.display = "none";
		const made = new Map<Element, Place>();
		let last = 0;
		const look = () => {
			const rows = new Set(rail.querySelectorAll<HTMLElement>(ROWS));
			let changed = false;
			for (const [row, { element }] of made) {
				if (rows.has(row as HTMLElement)) continue;
				element.remove();
				made.delete(row);
				changed = true;
			}
			for (const row of rows) {
				const session = row.dataset.codingItem ?? row.dataset.codingPinnedItem;
				if (session === undefined || made.has(row)) continue;
				const element = document.createElement("div");
				row.append(element);
				// The rail marks the row as a session's: its workspace id is the session's.
				made.set(row, { key: last++, session: session as SessionId, element });
				changed = true;
			}
			if (changed) setPlaces([...made.values()]);
		};
		look();
		const observer = new MutationObserver(look);
		observer.observe(rail, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			section.style.display = "";
			for (const { element } of made.values()) element.remove();
		};
	}, []);
	return (
		<>
			<span hidden ref={mark} />
			{places.map(({ key, session, element }) => createPortal(<Below session={session} />, element, key))}
		</>
	);
}

const ROWS_READ = ["rows"] as const;

/** Session `session`'s side chats; nothing while it has none, or the reader may not see them. */
function Below({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Subchats, { session }, ROWS_READ);
	const { overlap, error } = useAction(hold.kind === "ready" ? hold.held : undefined);
	const [all, setAll] = useState(false);
	const shown = useShown(session);
	if (hold.kind !== "ready") return null;
	const { rows } = hold.held.data;
	if (rows.length === 0) return null;
	const hide = hold.held.can.write;
	// The one that shows is always among them.
	const listed = all ? rows : rows.filter((row, index) => index < FIRST || row.conversation === shown);
	return (
		<>
			<ul aria-label={t("sideChats")} className={styles.list} data-btw-subchats={session}>
				{listed.map((subchat) => (
					<Row
						key={subchat.conversation}
						onHide={
							hide === undefined
								? undefined
								: () => void overlap((ctx) => hide.hide({ conversation: subchat.conversation }, ctx))
						}
						session={session}
						shown={subchat.conversation === shown}
						subchat={subchat}
					/>
				))}
				{rows.length <= FIRST ? null : (
					<li>
						<button className={styles.more} onClick={() => setAll(!all)} type="button">
							{all ? t("showFewer") : t("showAll", rows.length)}
						</button>
					</li>
				)}
			</ul>
			<ErrorLine text={error} />
		</>
	);
}

function Row(props: {
	readonly session: SessionId;
	readonly subchat: Subchat;
	readonly shown: boolean;
	readonly onHide: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { session, subchat, shown, onHide } = props;
	const title = subchat.title === "" ? t("untitled") : subchat.title;
	// The coding app shows a view of a session's area named by its part, then the view's own piece.
	const piece = ["~side", AsidePane.part, ...asideRoute.format(subchat)];
	return (
		<li className={styles.row} data-btw-subchat={subchat.conversation}>
			<a
				aria-current={shown ? "page" : undefined}
				className={styles.link}
				href={links.href({ kind: "workspace", workspace: session }, { kind: "piece", piece })}
				title={title}
			>
				<ForumIcon />
				<span className={styles.title}>{title}</span>
			</a>
			{onHide === undefined ? null : (
				<IconButton
					aria-label={t("hide", title)}
					className={styles.hide}
					density="compact"
					hierarchy="tertiary"
					onClick={onHide}
				>
					<CloseSmallIcon />
				</IconButton>
			)}
		</li>
	);
}

/** The side chat of `session` the address shows. */
function useShown(session: SessionId): string | undefined {
	const route = useRoute();
	if (route.kind !== "target" || route.target.kind !== "workspace" || route.target.workspace !== session)
		return undefined;
	const [side, part, conversation] = route.piece;
	return side === "~side" && part === AsidePane.part ? conversation : undefined;
}
