import {ParsedType, isLink, parse, renderAsText, summarize} from "@welshman/content"
import type {Parsed, SummaryName} from "@welshman/content"
import type {TrustedEvent} from "@welshman/util"
import {parseImetas} from "@welshman/domain"
import {profiles} from "@app/core/plugins"

const summaryName: SummaryName = parsed =>
  parsed.type === ParsedType.Profile ? profiles.get().display(parsed.value.pubkey).get() : undefined

const renderSummary = (parsed: Parsed[]) =>
  renderAsText(summarize(parsed, summaryName)).toString().trim()

export const renderEventAsText = (event: TrustedEvent) => renderSummary(parse(event))

const splitLines = (parsed: Parsed[]) => {
  const lines: Parsed[][] = [[]]

  for (const node of parsed) {
    if (node.type === ParsedType.Newline) {
      lines.push([])
    } else {
      lines[lines.length - 1].push(node)
    }
  }

  return lines.filter(line => line.length > 0)
}

const hasProse = (line: Parsed[]) =>
  line.some(node => node.type === ParsedType.Text && node.value.trim().length > 0)

// A reply prepends the message it answers, so the first line with words of its own is the summary.
export const renderEventAsSummary = (event: TrustedEvent) => {
  const lines = splitLines(parse(event))

  return renderSummary(lines.find(hasProse) || lines[0] || [])
}

// A file rides along as a link its imeta names, which leaves nothing to read.
export const hasReadableText = (event: TrustedEvent) => {
  const fileUrls = parseImetas(event.tags).map(imeta => imeta.url)

  return parse(event).some(
    parsed => parsed.raw.trim() && !(isLink(parsed) && fileUrls.includes(parsed.raw)),
  )
}
