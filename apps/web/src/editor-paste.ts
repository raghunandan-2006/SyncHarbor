import { clipboardLimit, safeLink } from "@syncharbor/editor";

const discard =
  "script,style,iframe,object,embed,svg,math,img,video,audio,source,link,meta,base,form,input,button,textarea,select,template";

// Parsing inside an inert template keeps pasted resource URLs and event
// handlers from becoming live DOM. ProseMirror subsequently parses the schema.
export function cleanClipboardHTML(html: string, rejected: () => void): string {
  if (html.length > clipboardLimit) {
    rejected();
    return "";
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content
    .querySelectorAll(discard)
    .forEach((element) => element.remove());
  for (const element of template.content.querySelectorAll("*")) {
    const tag = element.localName;
    for (const attribute of [...element.attributes]) {
      const { name, value } = attribute;
      const allowed =
        (tag === "a" && name === "href" && safeLink(value)) ||
        (tag === "ol" &&
          name === "start" &&
          /^(?:[1-9]\d{0,3}|10000)$/.test(value)) ||
        (tag === "ul" && name === "data-type" && value === "taskList") ||
        (tag === "li" && name === "data-type" && value === "taskItem") ||
        (tag === "li" &&
          name === "data-checked" &&
          ["true", "false"].includes(value));
      if (!allowed) element.removeAttribute(name);
    }
  }
  return template.innerHTML;
}
