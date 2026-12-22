import * as Y from "yjs";
import { bodyField, validReplica } from "@syncharbor/editor";
import { limits } from "@syncharbor/contracts/collaboration";

export function seedRoom() {
  const doc = new Y.Doc();
  doc.getXmlFragment(bodyField).insert(0, [new Y.XmlElement("paragraph")]);
  if (!validReplica(doc)) {
    doc.destroy();
    throw Error("invalid empty generation seed");
  }
  return doc;
}

// Bound both live content and accumulated CRDT history. The pinned Yjs store
// exposes unresolved structs and delete ranges separately.
export function inspectUpdate(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > limits.update) throw Error("update size");
  let decoder: Y.UpdateDecoderV1["restDecoder"] | undefined;
  class ExactDecoder extends Y.UpdateDecoderV1 {
    constructor(input: ConstructorParameters<typeof Y.UpdateDecoderV1>[0]) {
      super(input);
      decoder = this.restDecoder;
    }
  }
  const { structs, ds } = Y.decodeUpdateV2(bytes, ExactDecoder);
  if (decoder?.pos !== bytes.length) throw Error("trailing update bytes");
  if (structs.length > 20_000 || ds.clients.size > 512)
    throw Error("update complexity");
  let clocks = 0;
  for (const struct of structs) {
    clocks += struct.length;
    if (
      !Number.isSafeInteger(struct.id.clock) ||
      struct.id.clock + struct.length > 1_000_000 ||
      clocks > 500_000
    )
      throw Error("update clock limit");
    if (!(struct instanceof Y.Item)) continue;
    if (
      typeof struct.parent === "string" &&
      (struct.parent !== bodyField || struct.parentSub !== null)
    )
      throw Error("shared root");
    const c = struct.content;
    if (c instanceof Y.ContentType) {
      if (!(c.type instanceof Y.XmlElement || c.type instanceof Y.XmlText))
        throw Error("shared type");
    } else if (!(
      c instanceof Y.ContentString ||
      c instanceof Y.ContentFormat ||
      c instanceof Y.ContentAny ||
      c instanceof Y.ContentDeleted
    )) {
      throw Error("unsupported content");
    }
    if (
      c instanceof Y.ContentAny &&
      (c.arr.length !== 1 ||
        (!["boolean", "number", "string"].includes(typeof c.arr[0]) &&
          c.arr[0] !== null))
    )
      throw Error("unsupported attribute");
  }
  let ranges = 0;
  for (const items of ds.clients.values()) {
    ranges += items.length;
    if (
      ranges > 20_000 ||
      items.some((item) => item.clock + item.len > 1_000_000)
    )
      throw Error("delete range limit");
  }
}

export function prepareCandidate(current: Y.Doc, updates: Uint8Array[]) {
  const candidate = new Y.Doc();
  try {
    candidate.getXmlFragment(bodyField);
    Y.applyUpdate(candidate, Y.encodeStateAsUpdate(current));
    for (const bytes of updates) {
      inspectUpdate(bytes);
      Y.applyUpdate(candidate, bytes);
    }
    if (candidate.store.pendingStructs || candidate.store.pendingDs) {
      candidate.destroy();
      return null;
    }
    if (
      candidate.store.clients.size > 512 ||
      !validReplica(candidate) ||
      Y.encodeStateAsUpdate(candidate).length > limits.state ||
      [...candidate.store.clients.values()].reduce(
        (count, items) => count + items.length,
        0,
      ) > 20_000
    )
      throw Error("invalid body");
    return candidate;
  } catch (error) {
    candidate.destroy();
    throw error;
  }
}
