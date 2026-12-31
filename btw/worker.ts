// The plugin on a session's worker: serves `Asides`, lists each aside in the sidebar, and installs the asides' owner task, so asides at work resume
// after a restart.

import {
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	forbidden,
	type PiRoamPrincipal,
	reportError,
	until,
} from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Aside, Asides, Subchats } from "./contract.ts";
import { AsideAnchor, firstQuestion, latestAside, startAside } from "./fork.ts";
import { btwPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, btwPlugin.id("tasks"), (self) => {
		self.contribute(HarnessPlugins, [defineExtension({ name: btwPlugin.id("tasks"), tasks: [AsideAnchor] })]);
	});
	host.serve(
		Asides,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			// The harness may still be opening (a worker just started). Ready first: a commit resumes the scheduler.
			const opened = async (ctx: Context): Promise<OpenHarness> => {
				const open = (await until(harness, (found) => found !== undefined, ctx))!;
				await open.ready(ctx);
				if (open.closing) throw forbidden("btw: this session's work ended");
				return open;
			};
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
			};
		},
		{ admit: admitBySessionAccess(Asides) },
	);
});
