export const PAGE_BLOCK_TYPES = [
    "paragraph",
    "heading_1",
    "heading_2",
    "bulleted_list_item",
    "numbered_list_item",
] as const;
export const PAGE_FONTS = ["Arial", "Georgia", "Courier New", "Inter"] as const;
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];
export interface NoteBlock {
    type: PageBlockType;
    text: string;
    font: (typeof PAGE_FONTS)[number];
    size: number;
    color: string;
    highlight: string | null;
    bold: boolean;
    italic: boolean;
    underline: boolean;
}
export interface NotePage {
    id: string;
    title: string;
    spaceId: string;
    spaceName: string;
    createdBy: string;
    canEdit: boolean;
    canDelete: boolean;
    visibility: "private" | "shared";
    version: string;
}
export interface NoteDetail extends NotePage {
    blocks: NoteBlock[];
}
