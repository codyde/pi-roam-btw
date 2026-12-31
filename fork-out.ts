// `/fork-btw` on the page: makes a session beside the thread's, in the same place, with its model and folder, and has the
// server copy the aside's history into it. The page makes it, as the person, so what they may do there decides; the
// history never passes through the page.

import { type Context, type SessionId, sessionOf, Workspace } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, useCallback, useLayoutEffect, useRef } from "react";
import { Asides, NAME_MAX, Subchats } from "./contract.ts";
import { messages } from "./messages.ts";

/** Whether a composer is an aside's own. */
export const InAside = createContext(false);

const INFO = ["info"] as const;
const NO_READ = [] as const;

/** Makes the aside of a conversation a session named `name` (`""`: its first question); answers what opens it. */
export type ForkOut = (conversation: ConversationKey, name: string, context: Context) => Promise<() => void>;

/** `/fork-btw` in a composer of `session` (see the file's head). A refusal throws in the reader's words. */
export function useForkOut(session: SessionId | undefined): ForkOut {
	const { t } = useMessages(messages);
	const links = useLinks();
	const at = session === undefined ? undefined : { session };
	const here = useHeld(Workspace, session === undefined ? undefined : { workspace: session }, INFO);
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	const parent = info?.parent ?? undefined;
	const place = useHeld(Workspace, parent === undefined ? undefined : { workspace: parent }, NO_READ);
	const asides = useHeld(Asides, at, NO_READ);
	const list = useHeld(Subchats, at, NO_READ);
	const now = {
		// Unknown counts as Private: never shared by mistake.
		isPrivate: info?.present === true ? info.private : true,
		make: place.kind === "ready" ? place.held.can.make : undefined,
		move: place.kind === "ready" ? place.held.can.move : undefined,
		asides: asides.kind === "ready" ? asides.held.can.send : undefined,
		list: list.kind === "ready" ? list.held.can.write : undefined,
		links,
		t,
	};
	const latest = useRef(now);
	useLayoutEffect(() => {
		latest.current = now;
	});
	return useCallback<ForkOut>(async (conversation, name, context) => {
		const { isPrivate, make, move, asides, list, links, t } = latest.current;
		if (make === undefined || asides === undefined || list === undefined) throw new Error(t("cantMake"));
		const found = await asides.forkable({ conversation }, context);
		if (found === null) throw new Error(t("noAside"));
		const { aside, title, model, location } = found;
		const { workspace } = await make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: name || title.slice(0, NAME_MAX).trim() || t("untitled"),
				input: {
					model,
					...(isPrivate ? { shared: false } : {}),
					...(location === null ? {} : { location: { kind: "folder", location } }),
				},
			},
			context,
		);
		try {
			await list.fork({ conversation: aside.conversation, to: sessionOf(workspace) }, context);
		} catch (error) {
			// No empty session left behind; what went wrong is what the person hears.
			await move?.removeWorkspace({ workspace }, context).catch(() => {});
			throw error;
		}
		return () => links.open({ kind: "workspace", workspace });
	}, []);
}
