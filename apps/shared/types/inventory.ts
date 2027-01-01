export const INVENTORY_KINDS = ["asset", "service"] as const;
export const ASSET_CATEGORIES = ["hardware", "software", "network", "cloud", "other"] as const;
export const SERVICE_CATEGORIES = [
    "application",
    "infrastructure",
    "data",
    "business",
    "other",
] as const;
export const INVENTORY_STATES = ["planned", "active", "maintenance", "retired"] as const;
export const INVENTORY_CRITICALITIES = ["low", "normal", "high", "critical"] as const;
export type InventoryKind = (typeof INVENTORY_KINDS)[number];
export type InventoryState = (typeof INVENTORY_STATES)[number];
export type InventoryCriticality = (typeof INVENTORY_CRITICALITIES)[number];
export interface InventoryFields {
    name: string;
    category: string;
    description: string;
    ownerId: string;
    criticality: InventoryCriticality;
    location: string;
    vendor: string;
    model: string;
    serial: string;
    warrantyUntil: string | null;
    maintenanceDue: string | null;
}
export interface InventorySummary {
    id: string;
    code: string;
    name: string;
    kind: InventoryKind;
    category: string;
    status: InventoryState;
    criticality: InventoryCriticality;
    ownerId: string | null;
    ownerName: string | null;
    maintenanceDue: string | null;
    warrantyUntil: string | null;
    revision: number;
    updatedAt: string;
}
export interface InventoryEvent {
    id: string;
    kind: string;
    body: string;
    actorName: string | null;
    createdAt: string;
}
export interface InventoryLink {
    id: string;
    title: string;
    status: string;
    kind: "ticket" | "incident" | "problem";
}
export interface InventoryDetail extends InventorySummary {
    description: string;
    location: string;
    vendor: string;
    model: string;
    serial: string;
    canWrite: boolean;
    dependsOn: InventorySummary[];
    dependedOnBy: InventorySummary[];
    impact: InventorySummary[];
    impactTotal: number;
    links: InventoryLink[];
    events: InventoryEvent[];
    eventsMore: boolean;
}
export interface InventoryList {
    items: InventorySummary[];
    total: number;
    canCreate: boolean;
    metrics: {
        active: number;
        critical: number;
        maintenanceDue: number;
        warrantyExpiring: number;
    };
}
