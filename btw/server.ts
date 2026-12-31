// The plugin on the server: the list of each session's side chats (`Subchats`), kept with the session: an archived one
// keeps its rows, a deleted one's go.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	defineFacet,
	deny,
	EpochMs,
	epochNow,
	eq,
	int,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { Subchats } from "./contract.ts";
import { SubchatStore } from "./own.server.ts";
import { btwPlugin } from "./plugin.ts";

/** One row per listed side chat. */
const Rows = btwPlugin.table("subchats", {
	version: 1,
	columns: { session: SessionId, conversation: str<ConversationKey>(), after: int(), title: str(), at: EpochMs },
	key: ["session", "conversation"],
	indexes: { by_session: ["session", "at"] },
});

/** How many side chats of a session the sidebar gets at most. */
const LISTED = 50;

type Ticks = { readonly granted: ("read" | "record" | "write")[] };

export default defineFacet((host, self) => {
	host.serve(SubchatStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{
					map: ({ conversation, after, title }) => ({ conversation, after, title }),
					reads: ["conversation", "after", "title"],
				},
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Rows)
							.where((row) => eq(row.session, session))
							.orderBy((row) => row.at, "desc"),
				},
			),
			add: ({ session, ...subchat }, ctx) =>
				self.tx(async (tx) => {
					const { conversation } = subchat;
					if ((await tx.get(rows, { session, conversation })) === undefined)
						tx.put(rows, { session, ...subchat, at: epochNow() });
					return null;
				}, ctx),
			hide: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { session, conversation });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		Subchats,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(SubchatStore, {});
			const listed = self.liveQuery(store.rows.ofSession, { session }, { first: LISTED });
			return {
				rows: () => self.derive([listed], ([{ rows }]) => [...rows]),
				add: (subchat, ctx) => store.add({ session, ...subchat }, ctx),
				hide: ({ conversation }, ctx) => store.hide({ session, conversation }, ctx),
			};
		},
		{ admit: admitSubchats },
	);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SubchatStore, {})).forget({ session }, ctx);
	});
});

const NONE: Admission<never> = deny("btw: no access to this session");
const ALL: Admission<Ticks> = allow({ granted: ["read", "record", "write"] });
const WORKER: Admission<Ticks> = allow({ granted: ["record"] });
const READER: Admission<Ticks> = allow({ granted: ["read"] });
const WRITER: Admission<Ticks> = allow({ granted: ["read", "write"] });

/** The session's own worker lists; a person reads what they may read in the session, and hides where they may write. */
function admitSubchats(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Ticks>> {
	switch (principal.kind) {
		case "server":
			return constant(ALL);
		case "worker":
			return constant(principal.session === session ? WORKER : NONE);
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) => {
				if (given === null) return NONE;
				return given.ticks.includes("send") ? WRITER : READER;
			});
		}
	}
}
