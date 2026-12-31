// The plugin's two objects. `Asides`, on a session's worker, starts an aside and finds the last one. `Subchats`, on the
// server, lists a session's asides for the sidebar, so showing them never starts a worker. Data only: every facet
// imports it.
// An aside is a conversation of the same session, forked from the one it was asked in. Its own messages go through the
// sessions plugin's `AgentConversation`, as any conversation's.

import {
	arr,
	int,
	method,
	nul,
	obj,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { btwPlugin } from "./plugin.ts";

/** An aside: its conversation, and the entry it was forked at (0: at none): everything after it is the aside's own. */
export const Aside = obj({ conversation: ConversationKey, after: int({ min: 0 }) });

/** An aside (see `Aside`). */
export type Aside = Static<typeof Aside>;

/** The longest title an aside is listed under. */
export const TITLE_MAX = 120;

/** A side chat as the sidebar lists it: its aside, and the question it started with. */
export const Subchat = obj({ conversation: ConversationKey, after: int({ min: 0 }), title: str({ max: TITLE_MAX }) });

/** A side chat as the sidebar lists it (see `Subchat`). */
export type Subchat = Static<typeof Subchat>;

/** The asides of session `session`: whoever may send in it may start one. */
export const Asides = btwPlugin.remote("asides", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Forks `conversation` as it is now, also while its agent works, into a new aside listed as `title`. */
		start: method(obj({ conversation: ConversationKey, title: str({ max: TITLE_MAX }) }), Aside),
		/** The newest aside started from `conversation`, listed again if it wasn't; `null` without one. */
		latest: method(obj({ conversation: ConversationKey }), union([Aside, nul()])),
	},
	// Named as the session's agent thing's ticks, which admit the caller (`admitBySessionAccess`).
	ticks: { send: { gives: ["start", "latest"] } },
});

/** Session `session`'s side chats in the sidebar, the newest first. */
export const Subchats = btwPlugin.remote("subchats", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { rows: arr(Subchat) },
	methods: {
		/** Lists an aside; one listed already stays as it is. */
		add: method(Subchat),
		/** Takes one off the list. The aside itself stays. */
		hide: method(obj({ conversation: ConversationKey })),
	},
	ticks: {
		/** Whoever sees the session. */
		read: { gives: ["rows"] },
		/** The session's own worker. */
		record: { gives: ["add"] },
		/** Whoever may write in the session. */
		write: { gives: ["hide"] },
	},
});
