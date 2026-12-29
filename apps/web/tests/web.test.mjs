import test from "node:test";
import assert from "node:assert/strict";
import { parseProposal } from "../src/proposal.ts";
const people = [{ id: "7", type: "agent", name: "Mira AI" }];
test("assignment proposal resolves authorized exact name and date", () => {
  const r = parseProposal(
    "Assign Draft the email to Mira AI due 2027-01-08",
    people,
  );
  assert.equal(r.assignee, "agent:7");
  assert.equal(r.title, "Draft the email");
  assert.equal(r.date, "2027-01-08");
});
test("ambiguous name remains unresolved", () =>
  assert.equal(
    parseProposal("Assign Copy to Mira AI", [...people, ...people]).assignee,
    "",
  ));
test("unknown name does not infer assignment", () =>
  assert.equal(parseProposal("Assign Copy to Mira", people).assignee, ""));
test("invalid date is not silently changed", () =>
  assert.equal(
    parseProposal("Assign Copy to Mira AI due 2027-02-31", people).date,
    "",
  ));
test("generic text stays an editable proposal", () =>
  assert.deepEqual(parseProposal("Write an update", people), {
    title: "Write an update",
    assignee: "",
    date: "",
    hint: "",
  }));
