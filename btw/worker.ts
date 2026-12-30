// The plugin on a session's worker: serves `Asides`, and installs the asides' owner task, so asides at work resume
// after a restart.

import { type Context, contribute, defineFacet, forbidden, until } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Asides } from "./contract.ts";
import { AsideAnchor, latestAside, startAside } from "./fork.ts";
import { btwPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, btwPlugin.id("tasks"), (self) => {
		self.contribute(HarnessPlugins, [defineExtension({ name: btwPlugin.id("tasks"), tasks: [AsideAnchor] })]);
	});
	host.serve(
		Asides,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			// The harness may still be opening (a worker just started). Ready first: a commit resumes the scheduler.
			const opened = async (ctx: Context): Promise<OpenHarness> => {
				const open = (await until(harness, (found) => found !== undefined, ctx))!;
				await open.ready(ctx);
				if (open.closing) throw forbidden("btw: this session's work ended");
				return open;
			};
			return {
				start: async ({ conversation }, ctx) => startAside((await opened(ctx)).durable, conversation, ctx),
				latest: async ({ conversation }, ctx) => latestAside((await opened(ctx)).durable, conversation, ctx),
			};
		},
		{ admit: admitBySessionAccess(Asides) },
	);
});
