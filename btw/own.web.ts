// The page's names: the aside's tab, and the question on its way into it.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { QuestionPart } from "./command.ts";
import type { Aside } from "./contract.ts";

const btwWeb = plugin("dearkland.btw");

/** An aside's tab beside the chat, a tab per aside. */
export const AsidePane = btwWeb.sidePart<Aside>("pane");

/** A question asked with `/btw`, until its aside has it. */
export type Question = {
	readonly parts: readonly QuestionPart[];
	readonly requestId: string;
	readonly state: "new" | "sent";
};

/** The question on its way into an aside, by the aside's conversation. */
export const FirstQuestion = btwWeb.pageSlot<Question | undefined>("first-question", { initial: undefined });
