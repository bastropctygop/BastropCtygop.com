import assert from "node:assert/strict";
import test from "node:test";
import { compactNames, groupSignupNames, officeOpenHint } from "./calendar-names.js";

test("signup names stay unique per person and skip blanks", () => {
  const grouped = groupSignupNames([
    { event_id: "e1", person_id: "p1", name: "Debra Wilson" },
    { event_id: "e1", person_id: "p1", user_id: "u1", name: "Debra Wilson" },
    { event_id: "e1", user_id: "u2", name: "James Page" },
    { event_id: "e1", name: "  " },
    { event_id: "e2", person_id: "p3", name: "Cliff Sparks" },
  ]);
  assert.deepEqual(grouped.get("e1"), ["Debra Wilson", "James Page"]);
  assert.deepEqual(grouped.get("e2"), ["Cliff Sparks"]);
});

test("compact names keep four people and put the rest in the tooltip", () => {
  const names = ["Ann A", "Bea B", "Cal C", "Dee D", "Eve E", "Fay F"];
  assert.deepEqual(compactNames(names.slice(0, 4)), {
    text: "Ann A, Bea B, Cal C, Dee D",
    title: "Ann A, Bea B, Cal C, Dee D",
  });
  assert.deepEqual(compactNames(names), {
    text: "Ann A, Bea B, Cal C, Dee D, +2 more",
    title: "Ann A, Bea B, Cal C, Dee D, Eve E, Fay F",
  });
  assert.deepEqual(compactNames([]), { text: "", title: "" });
});

test("office hint counts open spots and ignores filled or removed shifts", () => {
  assert.equal(officeOpenHint({ kind: "shift" }, [{ needed: 2, filled: 1 }]), "Needs 1");
  assert.equal(officeOpenHint({ kind: "shift" }, [{ needed: 1, filled: 1 }]), "");
  assert.equal(officeOpenHint({ kind: "event" }, [{ needed: 2, filled: 0 }]), "");
  assert.equal(officeOpenHint({ kind: "shift", struck: 1 }, [{ needed: 2, filled: 0 }]), "");
});
