import {isCode, isNewline, isText} from "@welshman/content"
import {isMarkdownLeaf, isMarkdownNode, parseMarkdown} from "@welshman/content/markdown"
import type {MarkdownLeaf, MarkdownNode} from "@welshman/content/markdown"

const INLINE_TYPES = ["strong", "em", "strike", "anchor", "html"]

const leafToText = (leaf: MarkdownLeaf) => {
  if (isNewline(leaf)) {
    return " "
  }

  return isText(leaf) || isCode(leaf) ? leaf.value : leaf.raw
}

// Markdown syntax reads as punctuation in a preview, so a body comes down to its prose. An entity stays as written, for the note renderer to read.
const toText = (node: MarkdownNode): string =>
  node.children
    .map(child => {
      if (isMarkdownNode(child) && INLINE_TYPES.includes(child.type)) {
        return toText(child)
      }

      if (isMarkdownNode(child) && child.type !== "fence" && child.type !== "image") {
        return toText(child) + " "
      }

      if (isMarkdownLeaf(child)) {
        return leafToText(child)
      }

      return ""
    })
    .join("")

export const markdownToText = (markdown: string) =>
  toText(parseMarkdown({content: markdown}))
    .replace(/\s+/g, " ")
    .trim()
