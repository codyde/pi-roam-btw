// `/btw` in the whole page: Chrome on a real server, the session's worker a process of its own, a scripted model. The
// question typed in the thread's composer opens an aside beside it, answered there; the thread's transcript stays as
// it was, and the aside takes a follow-up in its own composer.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The thread's composer, outside any aside. */
const THREAD = `[...document.querySelectorAll("[data-message]")].find((el) => el.closest("[data-btw-pane]") === null)`;
const FIELD = `[data-message]:not([data-btw-pane] *)`;
const ASIDE = `[data-btw-pane] [data-message]`;
const PANE_TEXT = `document.querySelector("[data-btw-pane]")?.innerText ?? ""`;

/** The answers in turn, picked by how many the conversation has: a fork goes on from its thread's count. */
const SCRIPT = [
	"We went with **Postgres**, on Railway.",
	"For its JSON columns:\n\n```sql\nselect data->>'id' from events;\n```",
	"Yes, SQLite would do for a single writer.",
];

async function onSession(viewport: Viewport, run: (page: OpenedPage, browser: Browser) => Promise<void>) {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	try {
		const { server } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script: SCRIPT }, context);
		const session = await server.host.root(async (ctx) => {
			const { workspace } = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace: pi,
					name: "Pick a database",
					input: { model: { provider, model: "faux-1" as ModelId, thinking: "off" }, location: null },
					by: { kind: "person", person: page.as.person },
				},
				ctx,
			);
			return workspace as WorkspaceId;
		}, context);
		await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }));
		await page.browser.wait(`${THREAD} !== undefined`);
		await page.browser.type(FIELD, "Which database did we pick?");
		await sendFrom(page.browser, viewport);
		await page.browser.wait(`document.body.innerText.includes("on Railway")`);
		await run(page, page.browser);
	} finally {
		await page.close(context);
	}
}

/** Sends what the thread's composer holds: Enter, or on a phone its Send button. */
function sendFrom(browser: Browser, { phone }: Viewport): Promise<void> {
	return phone ? browser.click("[data-composer-send]") : browser.enter();
}

it("opens an aside beside the chat, answers there and leaves the chat alone", { skip: BROWSER_SKIP }, async () => {
	await onSession(DESKTOP, async (_page, browser) => {
		await browser.type(FIELD, "/bt");
		await browser.wait(`document.body.innerText.includes("without interrupting this chat")`);
		await browser.screenshot(join(SHOTS, "btw-list.png"));
		// The list's pick writes the command, then the question goes after it.
		await browser.enter();
		await browser.wait(`${THREAD}.innerText.includes("/btw")`);
		await browser.type(FIELD, "why that one?");
		await browser.enter();
		await browser.wait(`(${PANE_TEXT}).includes("For its JSON columns")`);
		assert.match(await browser.evaluate<string>(PANE_TEXT), /why that one\?/);
		assert.doesNotMatch(
			await browser.evaluate<string>(PANE_TEXT),
			/on Railway/,
			"the thread's history isn't repeated",
		);
		assert.equal(await browser.evaluate<string>(`${THREAD}.innerText.trim()`), "", "the thread's field is empty");
		assert.equal(
			await browser.evaluate<number>(
				`document.querySelectorAll("[data-transcript-markdown]:not([data-btw-pane] *)").length`,
			),
			1,
			"the thread has its one answer",
		);
		// A follow-up in the aside's own composer.
		await browser.type(ASIDE, "Would SQLite do?");
		await browser.enter();
		await browser.wait(`(${PANE_TEXT}).includes("single writer")`);
		await browser.screenshot(join(SHOTS, "btw-aside.png"));
		// `/btw` alone shows the last aside again, no new one.
		await browser.type(FIELD, "/btw ");
		await browser.enter();
		await browser.wait(`${THREAD}.innerText.trim() === ""`);
		assert.equal(await browser.evaluate<number>(`document.querySelectorAll("[data-btw-pane]").length`), 1);
		// A page load comes back with the aside whole.
		await browser.reload();
		await browser.wait(`(${PANE_TEXT}).includes("single writer") && (${PANE_TEXT}).includes("why that one?")`);
	});
});

it("opens from the Send button on a phone", { skip: BROWSER_SKIP }, async () => {
	await onSession(PHONE, async (_page, browser) => {
		await browser.type(FIELD, "/btw why that one?");
		await sendFrom(browser, PHONE);
		await browser.wait(`(${PANE_TEXT}).includes("For its JSON columns")`);
		await browser.screenshot(join(SHOTS, "btw-phone.png"));
	});
});
