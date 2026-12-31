// `/btw` in the whole page: Chrome on a real server, the session's worker a process of its own, a scripted model. The
// question typed in the thread's composer opens an aside beside it, answered there; the thread's transcript stays as
// it was, and the aside takes a follow-up in its own composer.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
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

import { SubchatStore } from "../own.server.ts";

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

type OnSession = OpenedPage & { readonly pi: WorkspaceId; readonly session: WorkspaceId; readonly address: string };

async function onSession(
	viewport: Viewport,
	run: (page: OnSession, browser: Browser) => Promise<void>,
	input: { readonly shared?: boolean } = {},
) {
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
					input: { model: { provider, model: "faux-1" as ModelId, thinking: "off" }, location: null, ...input },
					by: { kind: "person", person: page.as.person },
				},
				ctx,
			);
			return workspace as WorkspaceId;
		}, context);
		const path = targetPath([pi, session], { kind: "workspace", workspace: session });
		await page.open(path);
		await page.browser.wait(`${THREAD} !== undefined`);
		await page.browser.type(FIELD, "Which database did we pick?");
		await sendFrom(page.browser, viewport);
		await page.browser.wait(`document.body.innerText.includes("on Railway")`);
		await run({ ...page, pi, session, address: `${page.origin}${path}` }, page.browser);
	} finally {
		await page.close(context);
	}
}

/** Sends what the thread's composer holds: Enter, or on a phone its Send button. */
function sendFrom(browser: Browser, { phone }: Viewport): Promise<void> {
	return phone ? browser.click("[data-composer-send]") : browser.enter();
}

it("opens an aside beside the chat, answers there and leaves the chat alone", { skip: BROWSER_SKIP }, async () => {
	await onSession(DESKTOP, async (page, browser) => {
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
		// The aside is listed below its session in the sidebar, once, and marked as the one shown.
		const listed = (session: string) =>
			`[...document.querySelectorAll('[data-coding-item="${session}"] [data-btw-subchat]')]`;
		const rows = listed(page.session);
		await browser.wait(`${rows}.length === 1`);
		assert.equal(await browser.evaluate<string>(`${rows}[0].innerText.trim()`), "why that one?");
		await browser.wait(`${rows}[0].querySelector("[aria-current]") !== null`);
		await browser.screenshot(join(SHOTS, "btw-sidebar.png"));
		// Closed, its row opens it again.
		await browser.open(page.address);
		await browser.wait(`${rows}.length === 1`);
		await browser.click("[data-btw-subchat] a");
		await browser.wait(`(${PANE_TEXT}).includes("single writer")`);
		// A page load comes back with the aside whole.
		await browser.reload();
		await browser.wait(`(${PANE_TEXT}).includes("single writer") && (${PANE_TEXT}).includes("why that one?")`);
		// A pinned session keeps its side chats below it.
		await browser.click(`[data-coding-item="${page.session}"] [data-coding-more]`);
		await browser.wait(`document.querySelector('[data-coding-action="pi.coding.pin"]') !== null`);
		await browser.click(`[data-coding-action="pi.coding.pin"]`);
		await browser.wait(`document.querySelector("[data-coding-pinned-item] [data-btw-subchat]") !== null`);
		await browser.screenshot(join(SHOTS, "btw-pinned.png"));
		await browser.click(`[data-coding-pinned-item] [data-coding-more]`);
		await browser.wait(`document.querySelector('[data-coding-action="pi.coding.unpin"]') !== null`);
		await browser.click(`[data-coding-action="pi.coding.unpin"]`);
		await browser.wait(`${rows}.length === 1`);
		// Taken off the sidebar, the aside itself stays, and `/btw` lists it again.
		await browser.click("[data-btw-subchat] button");
		await browser.wait(`${rows}.length === 0`);
		await browser.type(FIELD, "/btw ");
		await browser.enter();
		await browser.wait(`${rows}.length === 1`);
		assert.equal(await browser.evaluate<string>(`${rows}[0].innerText.trim()`), "why that one?");
		// A session deleted for good takes its rows along.
		await page.server.host.root(async (ctx) => {
			await (await ctx.get(Things, {})).pi({}, ctx);
			const store = await ctx.get(SubchatStore, {});
			const session = page.session as SessionId;
			assert.equal((await store.rows.ofSession.page({ session }, 10, ctx)).items.length, 1);
			const parent = withTicks(await ctx.get(Workspace, { workspace: page.pi }), "move");
			await parent?.removeWorkspace({ workspace: session }, ctx);
			for (;;) {
				if ((await store.rows.ofSession.page({ session }, 10, ctx)).items.length === 0) break;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		}, context);
	});
});

it("opens from the Send button on a phone", { skip: BROWSER_SKIP }, async () => {
	await onSession(PHONE, async (page, browser) => {
		await browser.type(FIELD, "/btw why that one?");
		await sendFrom(browser, PHONE);
		await browser.wait(`(${PANE_TEXT}).includes("For its JSON columns")`);
		await browser.screenshot(join(SHOTS, "btw-phone.png"));
		// From the sidebar's drawer, its row shows it and closes the drawer.
		await browser.open(page.address);
		await browser.wait(`${THREAD} !== undefined`);
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`document.querySelector("[data-btw-subchat]") !== null`);
		await browser.settled("[data-btw-subchat]");
		await browser.screenshot(join(SHOTS, "btw-phone-sidebar.png"));
		await browser.click("[data-btw-subchat] a");
		await browser.wait(`(${PANE_TEXT}).includes("For its JSON columns")`);
	});
});

/** The sessions in the sidebar, by name. */
const SESSIONS = `[...document.querySelectorAll('[data-coding-item-of="session"] [data-coding-row-name]')].map((el) => el.textContent)`;

it("makes an aside a session of its own, from the chat and from the aside", { skip: BROWSER_SKIP }, async () => {
	await onSession(
		DESKTOP,
		async (page, browser) => {
			// Without an aside it says so and keeps the text.
			await browser.type(FIELD, "/fork-btw ");
			await browser.enter();
			await browser.wait(`document.body.innerText.includes("There is no side chat here yet")`);
			assert.match(await browser.evaluate<string>(`${THREAD}.innerText`), /fork-btw/);
			await browser.evaluate(
				`(${THREAD}.focus(), document.execCommand("selectAll"), document.execCommand("delete"))`,
			);
			await browser.type(FIELD, "/btw why that one?");
			await browser.enter();
			await browser.wait(`(${PANE_TEXT}).includes("For its JSON columns")`);
			await browser.type(FIELD, "/fork-btw ");
			await browser.enter();
			// The new session opens, named after the question, with the whole history and where it came from.
			await browser.wait(`(${SESSIONS}).includes("why that one?")`);
			await browser.wait(`document.body.innerText.includes("Forked from Pick a database")`);
			assert.notEqual(await browser.evaluate<string>("location.pathname"), page.address.slice(page.origin.length));
			const shown = await browser.evaluate<string>("document.body.innerText");
			for (const known of [/Which database did we pick/, /on Railway/, /why that one\?/, /JSON columns/])
				assert.match(shown, known);
			assert.match(shown, /Forked from Pick a database/);
			assert.doesNotMatch(shown, /<aside>|<forked>/);
			assert.equal(await browser.evaluate<number>(`document.querySelectorAll("[data-btw-subchat]").length`), 0);
			await browser.screenshot(join(SHOTS, "btw-forked.png"));
			// Private, as the session it came from.
			const made = (await browser.evaluate<string>("location.pathname")).split("/").at(-1) as WorkspaceId;
			await page.server.host.root(async (ctx) => {
				for (const workspace of [page.session, made]) {
					const info = (await ctx.get(Workspace, { workspace })).info.value;
					assert.ok(info.present && info.private, `${info.name} is Private`);
				}
			}, context);
			// It answers as any session.
			await browser.type(FIELD, "Would SQLite do?");
			await browser.enter();
			await browser.wait(`document.body.innerText.includes("single writer")`);
			// Back in the thread, the aside says what it became; from its own composer it takes a name.
			await browser.open(page.address);
			await browser.wait(`(${PANE_TEXT}).includes("Now a session of its own: why that one?")`);
			await browser.screenshot(join(SHOTS, "btw-forked-aside.png"));
			await browser.type(ASIDE, "/fork-btw Second try");
			await browser.enter();
			await browser.wait(`(${SESSIONS}).includes("Second try")`);
			await browser.wait(`document.body.innerText.includes("Forked from Pick a database")`);
			assert.equal((await browser.evaluate<string[]>(SESSIONS)).length, 3);
		},
		{ shared: false },
	);
});
