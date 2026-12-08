import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toolOnly } from "./meter";

// D119.1: the current models answer a forced tool_choice ("tool" or "any") with a 400. Every such call fell to its
// no-AI path in silence ("M8's AI isn't on" on Ask M8 for a list), so no source file may force a tool again.
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("tool_choice", () => {
  it("is never forced to one tool or any tool", () => {
    const bad = [...files("lib"), ...files("app")].filter((f) => /tool_choice:\s*\{\s*type:\s*["'](tool|any)["']/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("asks for the one call in words instead", () => {
    expect(toolOnly("make_list")).toBe("Answer only by calling the make_list tool, exactly once, with no text before or after it.");
    for (const f of ["lib/contacts/ask.ts", "lib/contacts/suggest-ai.ts", "lib/contacts/cleanup-ai.ts"]) expect(readFileSync(f, "utf8")).toContain("toolOnly(tool.name)");
  });
});
