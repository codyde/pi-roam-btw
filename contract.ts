// The plugin's objects. `Asides`, on a session's worker, starts an aside and finds the last one. `Subchats`, on the
// server, lists a session's asides for the sidebar, so showing them never starts a worker. Data only: every facet
// imports it. `AsideCopy`, on a session's worker for the server alone, carries an aside's history into a new session.
// An aside is a conversation of the same session, forked from the one it was asked in. Its own messages go through the
// sessions plugin's `AgentConversation`, as any conversation's.

import {
	arr,
	bool,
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
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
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

/** An aside about to become a session of its own: its title, and the model and folder its thread works with. */
export const Forkable = obj({
	aside: Aside,
	title: str({ max: TITLE_MAX }),
	model: union([ModelChoice, nul()]),
	location: union([Location, nul()]),
});

/** What an aside's last row says once it became a session: which. A chat message after it makes it a live aside again. */
export const ForkedInto = btwPlugin.entry<{ session: string; name: string }>("forked-into");

/** What a session made from an aside says where the copied history ends: the session it came from. */
export const ForkedFrom = btwPlugin.entry<{ session: string; name: string }>("forked-from");

/** The longest name `/fork-btw` takes for the new session. */
export const NAME_MAX = 100;

/** The asides of session `session`: whoever may send in it may start one. */
export const Asides = btwPlugin.remote("asides", {
	version: 3,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Forks `conversation` as it is now, also while its agent works, into a new aside listed as `title`. */
		start: method(obj({ conversation: ConversationKey, title: str({ max: TITLE_MAX }) }), Aside),
		/** The newest aside started from `conversation`, listed again if it wasn't; `null` without one. */
		latest: method(obj({ conversation: ConversationKey }), union([Aside, nul()])),
		/**
		 * What `/fork-btw` in `conversation` takes: that aside itself, or a thread's newest one. `null` without one;
		 * refused while its agent works, or before it has a question.
		 */
		forkable: method(obj({ conversation: ConversationKey }), union([Forkable, nul()])),
	},
	// Named as the session's agent thing's ticks, which admit the caller (`admitBySessionAccess`).
	ticks: { send: { gives: ["start", "latest", "forkable"] } },
});

/** Session `session`'s side chats in the sidebar, the newest first. */
export const Subchats = btwPlugin.remote("subchats", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { rows: arr(Subchat) },
	methods: {
		/** Lists an aside; one listed already stays as it is. */
		add: method(Subchat),
		/** Takes one off the list. The aside itself stays. */
		hide: method(obj({ conversation: ConversationKey })),
		/**
		 * Copies an aside's history into `to`, a session the caller just made and may write in, and takes the aside off
		 * the list. Refused when `to` has messages already.
		 */
		fork: method(obj({ conversation: ConversationKey, to: SessionId })),
	},
	ticks: {
		/** Whoever sees the session. */
		read: { gives: ["rows"] },
		/** The session's own worker. */
		record: { gives: ["add"] },
		/** Whoever may write in the session. */
		write: { gives: ["hide", "fork"] },
	},
});

/** Both ends of an aside's way into a session of its own, for the server, which decided who may. */
export const AsideCopy = btwPlugin.remote("aside-copy", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** A page of aside `conversation`'s history from entry `from` on, as stored; `next`: where the next one starts. */
		read: method(
			obj({ conversation: ConversationKey, from: int({ min: 0 }) }),
			obj({ entries: arr(unknown()), next: union([int({ min: 1 }), nul()]) }),
		),
		/** Takes a page into this session's empty main conversation; all pages of `copy` land in one commit, at the `last`. */
		write: method(
			obj({
				copy: str({ max: 200 }),
				entries: arr(unknown()),
				last: bool(),
				from: obj({ session: SessionId, name: str() }),
			}),
		),
		/** Says at the end of aside `conversation` which session it became. */
		forked: method(obj({ conversation: ConversationKey, to: SessionId, name: str() })),
	},
});
