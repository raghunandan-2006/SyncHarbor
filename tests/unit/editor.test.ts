import { test, expect, afterEach } from "vitest";
import * as Y from "yjs";
import {
  bodyField,
  bodySchema,
  bodyLimits,
  validBody,
  safeLink,
} from "@syncharbor/editor";
import {
  prosemirrorToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
  ySyncPlugin,
  yUndoPlugin,
  ySyncPluginKey,
  yUndoPluginKey,
} from "@tiptap/y-tiptap";
import { EditorState } from "@tiptap/pm/state";

const schema = bodySchema();
const remote = Symbol("remote update");
const documents: Y.Doc[] = [];
function replica() {
  const doc = new Y.Doc();
  // Fixed independent client IDs make the seeded schedules reproducible.
  doc.clientID = documents.length + 1;
  documents.push(doc);
  return doc;
}
afterEach(() => {
  for (const doc of documents.splice(0)) doc.destroy();
});
function seed(value = "A collaborative synthetic paragraph") {
  const doc = replica();
  const node = schema.node("doc", null, [
    schema.node("paragraph", null, schema.text(value)),
  ]);
  prosemirrorToYXmlFragment(node, doc.getXmlFragment(bodyField));
  return doc;
}
function clone(source: Y.Doc) {
  const target = replica();
  Y.applyUpdate(target, Y.encodeStateAsUpdate(source), remote);
  return target;
}
function text(doc: Y.Doc) {
  const paragraph = doc.getXmlFragment(bodyField).get(0) as Y.XmlElement;
  return paragraph.get(0) as Y.XmlText;
}
function body(doc: Y.Doc) {
  return yXmlFragmentToProseMirrorRootNode(
    doc.getXmlFragment(bodyField),
    schema,
  );
}
function diff(from: Y.Doc, to: Y.Doc) {
  return Y.encodeStateAsUpdate(from, Y.encodeStateVector(to));
}
function equivalent(a: Y.Doc, b: Y.Doc, label = "replicas") {
  expect(body(a).eq(body(b)), label).toBe(true);
  expect(validBody(body(a)), label).toBe(true);
  expect(Y.equalSnapshots(Y.snapshot(a), Y.snapshot(b)), label).toBe(true);
}

test("fixed schema round trips supported rich text into a named Yjs fragment", () => {
  const input = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Launch" }],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Plan",
            marks: [
              { type: "bold" },
              { type: "italic" },
              { type: "underline" },
              { type: "strike" },
              { type: "link", attrs: { href: "https://example.invalid/plan" } },
            ],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Outline" }],
              },
            ],
          },
        ],
      },
      {
        type: "orderedList",
        content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph" }],
          },
        ],
      },
      { type: "blockquote", content: [{ type: "paragraph" }] },
      {
        type: "codeBlock",
        content: [{ type: "text", text: "const value = 1" }],
      },
    ],
  });
  const doc = replica();
  prosemirrorToYXmlFragment(input, doc.getXmlFragment(bodyField));
  expect(validBody(input)).toBe(true);
  expect(body(doc).eq(input)).toBe(true);
  equivalent(doc, clone(doc));
  expect(Object.keys(schema.nodes).sort()).toEqual([
    "blockquote",
    "bulletList",
    "codeBlock",
    "doc",
    "hardBreak",
    "heading",
    "listItem",
    "orderedList",
    "paragraph",
    "taskItem",
    "taskList",
    "text",
  ]);
  expect(Object.keys(schema.marks).sort()).toEqual([
    "bold",
    "italic",
    "link",
    "strike",
    "underline",
  ]);
});

test("concurrent insertions, deletions and formatting merge through differential exchange", () => {
  const base = seed("abcdefghi");
  const a = clone(base);
  const b = clone(base);
  a.transact(() => {
    text(a).insert(2, "X");
    text(a).delete(5, 1);
    text(a).format(0, 2, { bold: {} });
  }, ySyncPluginKey);
  b.transact(() => {
    text(b).insert(2, "Y");
    text(b).delete(8, 1);
    text(b).format(3, 3, { italic: {} });
  }, ySyncPluginKey);
  const toA = diff(b, a);
  const toB = diff(a, b);
  Y.applyUpdate(a, toA, remote);
  Y.applyUpdate(b, toB, remote);
  equivalent(a, b);
  const merged = clone(base);
  Y.applyUpdate(merged, Y.mergeUpdates([toA, toB]), remote);
  equivalent(a, merged);
  expect(body(a).textContent).toMatch(/ab(?:XY|YX)c/);
  expect(body(a).textContent).not.toContain("h");
  expect(body(a).textContent).not.toContain("e");
  expect(
    body(a).rangeHasMark(1, body(a).content.size - 1, schema.marks.bold!),
  ).toBe(true);
  expect(
    body(a).rangeHasMark(1, body(a).content.size - 1, schema.marks.italic!),
  ).toBe(true);
  for (let i = 0; i < 1000; i++) Y.applyUpdate(a, toA, remote);
  equivalent(a, b);
  for (let i = 0; i < 5; i++) {
    Y.applyUpdate(a, diff(b, a), remote);
    Y.applyUpdate(b, diff(a, b), remote);
  }
  equivalent(a, b);
});

test("a delayed causal predecessor repairs reordered insert and delete updates", () => {
  const base = seed("base");
  const a = clone(base);
  const b = clone(base);
  const updates: Uint8Array[] = [];
  a.on("update", (update) => updates.push(update));
  text(a).insert(4, "xyz");
  text(a).delete(5, 1);
  text(a).format(4, 2, { underline: {} });
  Y.applyUpdate(b, updates[2]!, remote);
  Y.applyUpdate(b, updates[1]!, remote);
  expect(body(b).textContent).toBe("base");
  Y.applyUpdate(b, updates[0]!, remote);
  equivalent(a, b);
  expect(body(b).textContent).toBe("basexz");
});

test("100 seeded permutations of independent edits and delayed duplicate deliveries converge", () => {
  for (let seedNumber = 1; seedNumber <= 100; seedNumber++) {
    let random = seedNumber;
    const pick = (max: number) => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return random % max;
    };
    const base = seed();
    const peers = [clone(base), clone(base), clone(base)];
    const updates: Uint8Array[] = [];
    for (const peer of peers) {
      const listener = (update: Uint8Array) => updates.push(update);
      peer.on("update", listener);
      for (let step = 0; step < 10; step++) {
        const value = text(peer);
        const position = pick(value.length || 1);
        const operation = pick(3);
        if (operation === 0 || !value.length) value.insert(position, "x");
        else if (operation === 1) value.delete(position, 1);
        else value.format(position, 1, { bold: {} });
      }
      peer.off("update", listener);
    }
    for (const peer of peers) {
      const pending = [...updates, ...updates.slice(0, 5)];
      while (pending.length) {
        const [update] = pending.splice(pick(pending.length), 1);
        Y.applyUpdate(peer, update!, remote);
      }
    }
    // Integrating concurrent formatting can itself generate cleanup delete
    // ranges. Exchange differentials until that derived state is delivered.
    for (let repair = 0; repair < 5; repair++) {
      for (const from of peers)
        for (const to of peers)
          if (from !== to) Y.applyUpdate(to, diff(from, to), remote);
      if (
        peers.every((peer) =>
          Y.equalSnapshots(Y.snapshot(peers[0]!), Y.snapshot(peer)),
        )
      )
        break;
    }
    equivalent(peers[0]!, peers[1]!, `seed ${seedNumber}`);
    equivalent(peers[0]!, peers[2]!, `seed ${seedNumber}`);
    for (const doc of documents.splice(0)) doc.destroy();
  }
});

test("the collaboration undo plugin tracks local origin but preserves independent peer edits", () => {
  const base = seed("abcd");
  const a = clone(base);
  const b = clone(base);
  const state = EditorState.create({
    schema,
    doc: body(a),
    plugins: [ySyncPlugin(a.getXmlFragment(bodyField)), yUndoPlugin()],
  });
  const manager = yUndoPluginKey.getState(state)!.undoManager;
  try {
    a.transact(() => text(a).insert(1, "L"), ySyncPluginKey);
    manager.stopCapturing();
    b.transact(() => text(b).insert(3, "R"), ySyncPluginKey);
    Y.applyUpdate(a, diff(b, a), remote);
    const merged = body(a).textContent;
    manager.undo();
    expect(body(a).textContent).toBe("abcRd");
    manager.redo();
    expect(body(a).textContent).toBe(merged);
    manager.stopCapturing();
    a.transact(() => text(a).delete(0, 1), ySyncPluginKey);
    manager.undo();
    expect(body(a).textContent).toBe(merged);
    manager.redo();
    expect(body(a).textContent).toBe(merged.slice(1));
    manager.stopCapturing();
    a.transact(() => text(a).format(0, 1, { italic: {} }), ySyncPluginKey);
    expect(body(a).rangeHasMark(1, 2, schema.marks.italic!)).toBe(true);
    manager.undo();
    expect(body(a).rangeHasMark(1, 2, schema.marks.italic!)).toBe(false);
    manager.redo();
    expect(body(a).rangeHasMark(1, 2, schema.marks.italic!)).toBe(true);
    Y.applyUpdate(b, diff(a, b), remote);
    equivalent(a, b);
  } finally {
    manager.destroy();
  }
});

test("independent document instances and destroyed resources have separate lifetimes", () => {
  const a = seed("first");
  const b = seed("second");
  let destroyed = 0;
  a.on("destroy", () => destroyed++);
  text(a).insert(0, "only in first ");
  expect(body(b).textContent).toBe("second");
  a.destroy();
  documents.splice(documents.indexOf(a), 1);
  expect(destroyed).toBe(1);
  expect(body(b).textContent).toBe("second");
});

test("reject unsafe URLs and invalid or excessive structured content", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "ftp://example.invalid",
    "//example.invalid",
    "https://user:pass@example.invalid",
    "https://example.invalid/\n",
    "file:///test",
    "https://",
  ])
    expect(safeLink(url)).toBe(false);
  expect(safeLink("https://example.invalid/path?q=one")).toBe(true);
  expect(safeLink("http://example.invalid")).toBe(true);
  const paragraph = (value: string) =>
    schema.node("doc", null, [
      schema.node("paragraph", null, schema.text(value)),
    ]);
  expect(validBody(paragraph("x".repeat(bodyLimits.size)))).toBe(false);
  expect(validBody(paragraph("valid"))).toBe(true);
  const invalidLink = schema.mark("link", { href: "javascript:alert(1)" });
  expect(
    validBody(
      schema.node("doc", null, [
        schema.node("paragraph", null, schema.text("bad", [invalidLink])),
      ]),
    ),
  ).toBe(false);
  const invalidTarget = schema.mark("link", {
    href: "https://example.invalid",
    target: "_self",
    rel: "opener",
  });
  expect(
    validBody(
      schema.node("doc", null, [
        schema.node("paragraph", null, schema.text("bad", [invalidTarget])),
      ]),
    ),
  ).toBe(false);
  expect(
    validBody(schema.node("doc", null, [schema.node("heading", { level: 6 })])),
  ).toBe(false);
  expect(validBody(schema.topNodeType.create())).toBe(false);
  expect(() =>
    schema.nodeFromJSON({
      type: "image",
      attrs: { src: "https://example.invalid" },
    }),
  ).toThrow();
  expect(
    validBody(
      schema.node(
        "doc",
        null,
        Array.from({ length: bodyLimits.nodes }, () =>
          schema.node("paragraph"),
        ),
      ),
    ),
  ).toBe(false);
});
