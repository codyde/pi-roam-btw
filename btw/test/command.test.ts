// Reading `/btw` out of a composer's value.
import assert from "node:assert/strict";
import { it } from "node:test";
import { asked, forkAsked, titleOf } from "../command.ts";

it("takes the words after the command, and nothing that isn't the command", () => {
	assert.deepEqual(asked(["/btw why Postgres?"]), { kind: "ask", parts: ["why Postgres?"] });
	assert.deepEqual(asked(["/btw\nwhy?\nand how?"]), { kind: "ask", parts: ["why?\nand how?"] });
	assert.deepEqual(asked(["/btw"]), { kind: "ask", parts: [] });
	assert.deepEqual(asked(["/btw   "]), { kind: "ask", parts: [] });
	for (const text of ["/btwx hi", "say /btw hi", "btw hi", ""]) assert.equal(asked([text]), undefined, text);
	assert.equal(asked([]), undefined);
});

it("keeps mentions, unfolds pastes and quotes, and waits for uploads", () => {
	const mention = { kind: "mention", id: "1", type: "pi.files.file", subject: { path: "a.ts" }, label: "a.ts" };
	assert.deepEqual(asked(["/btw see ", mention, " and ", { kind: "paste", id: "2", text: "log" }]), {
		kind: "ask",
		parts: ["see ", { kind: "mention", type: "pi.files.file", subject: { path: "a.ts" }, label: "a.ts" }, " and log"],
	});
	assert.deepEqual(asked(["/btw ", { kind: "quote", id: "3", text: "a\nb" }]), {
		kind: "ask",
		parts: ["\n\n> a\n> b\n\n"],
	});
	assert.deepEqual(asked(["/btw ", { kind: "upload", id: "4", label: "x.png" }]), { kind: "uploading" });
});

it("titles an aside by its question's first line", () => {
	assert.equal(titleOf("  why?\nmore  "), "why?");
	assert.equal(titleOf(" \n "), "");
	assert.equal(titleOf("x".repeat(200)).length, 120);
});

it("reads /fork-btw and the name after it", () => {
	assert.equal(forkAsked("/fork-btw"), "");
	assert.equal(forkAsked(" /fork-btw  Pick a\n database "), "Pick a database");
	assert.equal(forkAsked(`/fork-btw ${"x".repeat(300)}`)?.length, 100);
	for (const text of ["/fork-btwx", "/btw x", "say /fork-btw"]) assert.equal(forkAsked(text), undefined, text);
	assert.equal(asked(["/fork-btw"]), undefined);
});
