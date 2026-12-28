import type { FieldType } from "@ticket/shared";
export const FIELD_LABEL: Record<FieldType, string> = {
    text: "Text",
    number: "Number",
    date: "Date",
    select: "Single select",
    checkbox: "Yes / No",
};
export const FIELD_HELP: Record<FieldType, string> = {
    text: "Free-form text, up to 2,000 characters",
    number: "Numeric value, including decimal numbers",
    date: "Calendar date",
    select: "Choose one predefined option",
    checkbox: "Yes, No or unset",
};
