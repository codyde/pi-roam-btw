// The plugin on a session's worker: serves `Asides`, lists each aside in the sidebar, and installs the asides' owner task, so asides at work resume
// after a restart.

import {
	type Admission,
	allow,
	type Context,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type PiRoamPrincipal,
	type RegistryValue,
	reportError,
	until,
} from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Aside, AsideCopy, Asides, Subchats } from "./contract.ts";
import { checkSettled, markForked, readAside, writeCopy } from "./copy.ts";
import { AsideAnchor, asideOf, firstQuestion, latestAside, startAside } from "./fork.ts";
import { btwPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, btwPlugin.id("tasks"), (self) => {
		self.contribute(HarnessPlugins, [defineExtension({ name: btwPlugin.id("tasks"), tasks: [AsideAnchor] })]);
	});
	host.serve(
		Asides,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const opened = (ctx: Context) => openOf(harness, ctx);
			const known = (ctx: Context) => knownOf(settings, ctx);
			// Listed for the sidebar. A list that fails takes no aside down with it: it opens all the same.
			const listed = async (aside: Aside, title: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
				try {
					await (await ctx.get(Subchats, { session })).add?.({ ...aside, title }, ctx);
				} catch (error) {
					reportError("btw: a side chat isn't listed in the sidebar", error, ctx);
				}
			};
			return {
				start: async ({ conversation, title }, ctx) => {
					const aside = await startAside((await opened(ctx)).durable, conversation, ctx);
					await listed(aside, title, ctx);
					return aside;
				},
				latest: async ({ conversation }, ctx) => {
					const { durable } = await opened(ctx);
					const aside = await latestAside(durable, conversation, ctx);
					if (aside !== null) await listed(aside, await firstQuestion(durable, aside, ctx), ctx);
					return aside;
				},
				forkable: async ({ conversation }, ctx) => {
					const open = await opened(ctx);
					const { durable } = open;
					const aside =
						(await asideOf(durable, conversation, ctx)) ?? (await latestAside(durable, conversation, ctx));
					if (aside === null) return null;
					await checkSettled(durable, aside.conversation, ctx);
					const now = await known(ctx);
					return {
						aside,
						title: await firstQuestion(durable, aside, ctx),
						model: now.conversations.get(now.main)?.model ?? now.model,
						location: (await open.location(aside.conversation, ctx)) ?? null,
					};
				},
			};
		},
		{ admit: admitBySessionAccess(Asides) },
	);
	host.serve(
		AsideCopy,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const opened = (ctx: Context) => openOf(harness, ctx);
			/** The pages of the copy under way; another copy's start drops them (this session takes one, once). */
			let taking: { readonly copy: string; readonly entries: unknown[] } | undefined;
			return {
				read: async ({ conversation, from }, ctx) =>
					readAside((await opened(ctx)).durable, conversation, from, ctx),
				write: async ({ copy, entries, last, from }, ctx) => {
					if (taking?.copy !== copy) taking = { copy, entries: [] };
					taking.entries.push(...entries);
					if (!last) return null;
					const { entries: all } = taking;
					taking = undefined;
					const { durable } = await opened(ctx);
					await writeCopy(durable, (await knownOf(settings, ctx)).main, all, from, ctx);
					return null;
				},
				forked: async ({ conversation, to, name }, ctx) => {
					await markForked((await opened(ctx)).durable, conversation, to, name, ctx);
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : SERVER_ONLY) },
	);
});

const SERVER_ONLY: Admission<never> = deny("btw: the server only copies a side chat");

/**
 * The session's harness, which may still be opening (a worker just started); ready first, as a commit resumes the
 * scheduler.
 */
async function openOf(harness: RegistryValue<OpenHarness | undefined>, ctx: Context): Promise<OpenHarness> {
	const open = (await until(harness, (found) => found !== undefined, ctx))!;
	await open.ready(ctx);
	if (open.closing) throw forbidden("btw: this session's work ended");
	return open;
}

/** The session's settings, once known. */
async function knownOf(
	settings: RegistryValue<SessionSettings | undefined | null>,
	ctx: Context,
): Promise<KnownSettings> {
	// `until` resolves with a value its test passed.
	return (await until(settings, (now) => now?.known === true, ctx)) as KnownSettings;
}
