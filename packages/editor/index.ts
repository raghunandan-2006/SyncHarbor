import { Extension, getSchema, type Editor } from "@tiptap/core";
import {
  yUndoPluginKey,
  yXmlFragmentToProseMirrorRootNode,
} from "@tiptap/y-tiptap";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Plugin } from "@tiptap/pm/state";
import type { Node } from "@tiptap/pm/model";
import { XmlElement, XmlText, type Doc } from "yjs";

export const bodyField = "body";
export const schemaVersion = 1;
export const bodyLimits = { size: 250_000, nodes: 5000, depth: 16 };
export const clipboardLimit = 1_000_000;

export function safeLink(value: string): boolean {
  if (
    !/^https?:\/\//i.test(value) ||
    value.length > 2048 ||
    /\s/u.test(value) ||
    [...value].some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

// Keep the schema independent of the editor, React, and the transport.
export function bodyExtensions() {
  return [
    StarterKit.configure({
      undoRedo: false,
      trailingNode: false,
      horizontalRule: false,
      code: false,
      heading: { levels: [2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: false,
        isAllowedUri: safeLink,
        HTMLAttributes: {
          target: "_blank",
          rel: "noopener noreferrer nofollow",
          class: null,
        },
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
  ];
}

export function bodySchema() {
  return getSchema(bodyExtensions());
}

export function bodyUndoManager(editor: Editor) {
  return yUndoPluginKey.getState(editor.state)!.undoManager;
}

/** Validate the structured body after parsing and before a local edit. */
export function validBody(doc: Node): boolean {
  if (doc.type.name !== "doc" || doc.content.size > bodyLimits.size)
    return false;
  let nodes = 0;
  function visit(node: Node, depth: number): boolean {
    if (++nodes > bodyLimits.nodes || depth > bodyLimits.depth) return false;
    if (node.type.name === "heading" && ![2, 3, 4].includes(node.attrs.level))
      return false;
    if (
      node.type.name === "orderedList" &&
      (!Number.isSafeInteger(node.attrs.start) ||
        node.attrs.start < 1 ||
        node.attrs.start > 10000 ||
        node.attrs.type !== null)
    )
      return false;
    if (
      node.type.name === "taskItem" &&
      typeof node.attrs.checked !== "boolean"
    )
      return false;
    if (node.type.name === "codeBlock" && node.attrs.language !== null)
      return false;
    for (const mark of node.marks) {
      if (
        mark.type.name === "link" &&
        (typeof mark.attrs.href !== "string" ||
          !safeLink(mark.attrs.href) ||
          mark.attrs.target !== "_blank" ||
          mark.attrs.rel !== "noopener noreferrer nofollow" ||
          mark.attrs.class !== null ||
          mark.attrs.title !== null)
      )
        return false;
    }
    for (let i = 0; i < node.childCount; i++) {
      if (!visit(node.child(i), depth + 1)) return false;
    }
    return true;
  }
  if (!visit(doc, 0)) return false;
  try {
    doc.check();
    return true;
  } catch {
    return false;
  }
}

let validationSchema: ReturnType<typeof bodySchema> | undefined;
// Inspect the original XML before conversion, which can normalize attributes.
export function validReplica(doc: Doc): boolean {
  const schema = (validationSchema ??= bodySchema());
  const fragment = doc.getXmlFragment(bodyField);
  if (doc.share.size !== 1 || !doc.share.has(bodyField) || fragment._map.size)
    return false;
  let count = 0;
  function visit(value: unknown, depth: number): boolean {
    if (++count > bodyLimits.nodes * 2 || depth > bodyLimits.depth)
      return false;
    if (value instanceof XmlText) {
      if (value._map.size) return false;
      return value
        .toDelta()
        .every(
          (part: {
            insert?: unknown;
            attributes?: Record<string, unknown>;
          }) => {
            if (typeof part.insert !== "string") return false;
            return Object.entries(part.attributes ?? {}).every(
              ([key, attrs]) => {
                const mark = schema.marks[key.split("--")[0]!];
                return (
                  !!mark &&
                  !!attrs &&
                  typeof attrs === "object" &&
                  !Array.isArray(attrs) &&
                  Object.keys(attrs).every((attr) =>
                    Object.hasOwn(mark.spec.attrs ?? {}, attr),
                  )
                );
              },
            );
          },
        );
    }
    if (!(value instanceof XmlElement)) return false;
    const node = schema.nodes[value.nodeName];
    if (!node || value.nodeName === "doc" || value.nodeName === "text")
      return false;
    if (
      ![...value._map.keys()].every((key) =>
        Object.hasOwn(node.spec.attrs ?? {}, key),
      )
    )
      return false;
    return value.toArray().every((child) => visit(child, depth + 1));
  }
  try {
    return (
      fragment.toArray().every((child) => visit(child, 1)) &&
      validBody(yXmlFragmentToProseMirrorRootNode(fragment, schema))
    );
  } catch {
    return false;
  }
}

export function collaborativeExtensions(doc: Doc, rejected: () => void) {
  return [
    ...bodyExtensions(),
    Collaboration.configure({ document: doc, field: bodyField }),
    Extension.create({
      name: "bodyLimits",
      addProseMirrorPlugins() {
        return [
          new Plugin({
            filterTransaction(transaction) {
              if (!transaction.docChanged || validBody(transaction.doc))
                return true;
              rejected();
              return false;
            },
          }),
        ];
      },
    }),
  ];
}
