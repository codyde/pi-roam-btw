// The plugin on the server: the list of each session's side chats (`Subchats`), kept with the session: an archived one
// keeps its rows, a deleted one's go. And an aside's way into a session of its own (`Subchats.fork`): its history copied
// from the one session's worker to the other's.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	EpochMs,
	epochNow,
	eq,
	forbidden,
	int,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
	until,
	uuidv7,
	type Watchable,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AsideCopy, Subchats } from "./contract.ts";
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
			const runtime = self.registry(ServerRuntime);
			const listed = self.liveQuery(store.rows.ofSession, { session }, { first: LISTED });
			return {
				rows: () => self.derive([listed], ([{ rows }]) => [...rows]),
				add: (subchat, ctx) => store.add({ session, ...subchat }, ctx),
				hide: ({ conversation }, ctx) => store.hide({ session, conversation }, ctx),
				fork: async ({ conversation, to }, ctx) => {
					await mayWrite(to, ctx);
					// As the server: the sessions' workers copy for it alone.
					await runtime.value.host.root(async (root) => {
						const source = await root.get(AsideCopy, { session });
						const target = await root.get(AsideCopy, { session: to });
						const copy = uuidv7();
						const from = { session, name: await nameOf(session, root) };
						let at: number | null = 0;
						while (at !== null) {
							const page: Awaited<ReturnType<typeof source.read>> = await source.read(
								{ conversation, from: at },
								root,
							);
							at = page.next;
							await target.write({ copy, entries: page.entries, last: at === null, from }, root);
						}
						await source.forked({ conversation, to, name: await nameOf(to, root) }, root);
					}, ctx);
					return store.hide({ session, conversation }, ctx);
				},
			};
		},
		{ admit: admitSubchats },
	);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SubchatStore, {})).forget({ session }, ctx);
	});
});

/** Refuses a caller who may not write in session `to`: a person, by what they may do there now. */
async function mayWrite(to: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { principal } = ctx;
	if (principal?.kind !== "person") throw forbidden("btw: only a person makes a side chat a session");
	const { answer } = await ctx.get(SessionAccess, { session: to, callerKey: callerKey(principal) });
	if ((await until(answer, () => true, ctx))?.ticks.includes("send") !== true)
		throw forbidden("btw: you may not write in that session");
}

/** Session `session`'s name now. */
async function nameOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	return (await ctx.get(Workspace, { workspace: session })).info.value.name;
}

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
