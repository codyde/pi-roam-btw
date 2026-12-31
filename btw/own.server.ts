// The store of the sessions' side chats, for the server's own code. It checks no caller: `Subchats` does.

import { int, method, obj, queries, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Subchat, TITLE_MAX } from "./contract.ts";
import { btwPlugin } from "./plugin.ts";

export const SubchatStore = btwPlugin.local("subchat-store", {
	version: 1,
	params: {},
	members: {
		/** A session's listed side chats, the newest first. */
		rows: queries(Subchat, { ofSession: obj({ session: SessionId }) }),
		/** Lists one; one listed already stays as it is. */
		add: method(
			obj({
				session: SessionId,
				conversation: ConversationKey,
				after: int({ min: 0 }),
				title: str({ max: TITLE_MAX }),
			}),
		),
		hide: method(obj({ session: SessionId, conversation: ConversationKey })),
		/** Everything of a session deleted for good. */
		forget: method(obj({ session: SessionId })),
	},
});
