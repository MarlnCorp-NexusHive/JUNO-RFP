/**
 * Workspace folder tree + cascade helpers.
 */
import { describe, it, expect } from "vitest";
import {
  buildFolderTree,
  flattenFolderTree,
  listDescendantFolderIds,
} from "./proposalManagerStorage.js";

const sample = [
  { id: "a", name: "Past Performance", parentId: null },
  { id: "b", name: "Federal", parentId: "a" },
  { id: "c", name: "State", parentId: "a" },
  { id: "d", name: "DoD", parentId: "b" },
  { id: "e", name: "Templates", parentId: null },
];

describe("workspace folders", () => {
  it("builds a nested tree with depths", () => {
    const tree = buildFolderTree(sample);
    expect(tree.map((n) => n.id).sort()).toEqual(["a", "e"]);
    const past = tree.find((n) => n.id === "a");
    expect(past.children.map((c) => c.id).sort()).toEqual(["b", "c"]);
    const federal = past.children.find((c) => c.id === "b");
    expect(federal.depth).toBe(1);
    expect(federal.children[0].id).toBe("d");
    expect(federal.children[0].depth).toBe(2);
  });

  it("flattens tree in depth-first order", () => {
    const rows = flattenFolderTree(buildFolderTree(sample));
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "d", "c", "e"]);
  });

  it("lists all descendant folder ids for cascade delete", () => {
    const ids = listDescendantFolderIds("a", sample).sort();
    expect(ids).toEqual(["b", "c", "d"]);
    expect(listDescendantFolderIds("e", sample)).toEqual([]);
  });
});
