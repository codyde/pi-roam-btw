// `Asides`, served on a session's worker: starts an aside, and finds the last one. Data only: every facet imports it.
// An aside is a conversation of the same session, forked from the one it was asked in. Its own messages go through the
// sessions plugin's `AgentConversation`, as any conversation's.

import { int, method, nul, obj, Session, SessionId, type Static, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { btwPlugin } from "./plugin.ts";

/** An aside: its conversation, and the entry it was forked at (0: at none): everything after it is the aside's own. */
export const Aside = obj({ conversation: ConversationKey, after: int({ min: 0 }) });

/** An aside (see `Aside`). */
export type Aside = Static<typeof Aside>;

/** The asides of session `session`: whoever may send in it may start one. */
export const Asides = btwPlugin.remote("asides", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Forks `conversation` as it is now, also while its agent works, into a new aside. */
		start: method(obj({ conversation: ConversationKey }), Aside),
		/** The newest aside started from `conversation`; `null` without one. */
		latest: method(obj({ conversation: ConversationKey }), union([Aside, nul()])),
	},
	// Named as the session's agent thing's ticks, which admit the caller (`admitBySessionAccess`).
	ticks: { send: { gives: ["start", "latest"] } },
});
