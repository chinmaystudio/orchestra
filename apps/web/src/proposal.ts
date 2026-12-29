export interface Candidate {
  id: string;
  type: "employee" | "agent";
  name: string;
}
/** Conservative deterministic parser: only proposes changes and never executes them. */
export function parseProposal(input: string, people: Candidate[]) {
  const plain = input.trim(),
    match =
      /^(?:assign|create(?: a)? task)\s+(.+?)\s+to\s+(.+?)(?:\s+due\s+(\d{4}-\d{2}-\d{2}))?[.!]?$/i.exec(
        plain,
      );
  if (!match) return { title: plain, assignee: "", date: "", hint: "" };
  const name = match[2]!.trim().toLocaleLowerCase(),
    same = people.filter((p) => p.name.trim().toLocaleLowerCase() === name);
  const date = match[3] || "",
    valid =
      !date ||
      (!Number.isNaN(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date);
  return {
    title: match[1]!.replace(/^['“"]|['”"]$/g, ""),
    assignee: same.length === 1 ? same[0]!.type + ":" + same[0]!.id : "",
    date: valid ? date : "",
    hint:
      same.length !== 1
        ? "Choose the intended assignee. The name was missing or ambiguous."
        : !valid
          ? "Choose a valid due date."
          : "Review the assignment before saving.",
  };
}
