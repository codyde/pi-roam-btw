// The texts people read.

import { btwPlugin } from "./plugin.ts";

export const messages = btwPlugin.messages({
	en: {
		paneTitle: "Aside",
		suggestions: "Aside",
		hint: "Ask on the side, without interrupting this chat",
		about: "Knows this chat up to where you asked. Nothing here goes back to it.",
		placeholder: "Ask a follow-up…",
		empty: "Ask anything about this chat.",
		opening: "Opening the aside…",
		nothingYet: "Type a question after /btw.",
		uploading: "Wait for the files to upload, then send again.",
		thinking: "Thinking…",
		working: "Working…",
		usedTools: (names: string) => `Used ${names}`,
		stopped: "Stopped.",
		failed: "The answer failed.",
		sideChats: "Side chats",
		untitled: "Side chat",
		hide: (title: string) => `Take “${title}” off the sidebar`,
		showAll: (count: number) => `Show all ${count}`,
		showFewer: "Show fewer",
		unavailable: "This aside isn't available.",
	},
});
