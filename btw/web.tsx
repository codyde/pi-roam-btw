// The plugin on the page: the commands in the composer, the asides' tabs in a session's area, and their rows in the sidebar.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { btwCommand } from "./capture.tsx";
import { ForkedFrom } from "./contract.ts";
import { messages } from "./messages.ts";
import { AsidePane } from "./own.web.ts";
import { AsideTabName, AsideView, asideRoute, ForkedFromLine } from "./pane.tsx";
import { SUBCHATS } from "./sidebar.tsx";

export default defineFacet((_host, self) => {
	btwCommand(self);
	self.contribute(SessionParts, [
		sidePart({
			token: AsidePane,
			title: messages.message("paneTitle"),
			icon: ForumIcon,
			component: AsideView,
			route: asideRoute,
			opens: "open",
			tabs: "each",
			tabName: AsideTabName,
		}),
	]);
	entryRenderer(self, ForkedFrom, ForkedFromLine);
	self.contribute(CodingRailSections, [SUBCHATS]);
	self.contribute(Translations, messages.translations);
});
