// The plugin on the page: `/btw` in the composer, and the asides' tabs in a session's area.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { btwCommand } from "./capture.tsx";
import { messages } from "./messages.ts";
import { AsidePane } from "./own.web.ts";
import { AsideTabName, AsideView, asideRoute } from "./pane.tsx";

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
	self.contribute(Translations, messages.translations);
});
