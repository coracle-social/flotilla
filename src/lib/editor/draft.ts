import type {Entity} from "./entities"

// A file in the message. It has an imeta tag, holding its URL, once it's uploaded, or an error if its upload failed.
export type Attachment = {id: string; name: string; mime: string; imeta?: string[]; error?: string}

// What a composer holds between visits: the text with its entities, and the files they refer to.
export type Draft = {text: string; entities: Entity[]; attachments: Attachment[]}

export const emptyDraft: Draft = {text: "", entities: [], attachments: []}

// The files whose labels are in the text. One whose label was deleted is no longer sent.
const getAttached = ({entities, attachments}: Pick<Draft, "entities" | "attachments">) =>
  attachments.filter(({id}) =>
    entities.some(entity => entity.type === "attachment" && entity.value.id === id),
  )

// A file in the text with neither an imeta tag nor an error is still uploading, so the text isn't ready to send.
export const isUploading = (draft: Pick<Draft, "entities" | "attachments">) =>
  getAttached(draft).some(({imeta, error}) => !imeta && !error)

// A file in the text whose upload failed has to come out before the text can be sent.
export const hasFailedUpload = (draft: Pick<Draft, "entities" | "attachments">) =>
  getAttached(draft).some(({error}) => error)
