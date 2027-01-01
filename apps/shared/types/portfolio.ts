export const PORTFOLIO_STATES = ["planned", "active", "on_hold", "completed", "archived"] as const;
export const PORTFOLIO_HEALTH = ["on_track", "at_risk", "off_track"] as const;
export const MILESTONE_STATES = ["planned", "in_progress", "blocked", "completed"] as const;
export type PortfolioState = (typeof PORTFOLIO_STATES)[number];
export type PortfolioHealth = (typeof PORTFOLIO_HEALTH)[number];
export type MilestoneState = (typeof MILESTONE_STATES)[number];
export interface PortfolioMember {
    id: string;
    fullName: string;
}
export interface PortfolioSpace {
    id: string;
    name: string;
    canManage: boolean;
    memberIds: string[];
}
export interface PortfolioFields {
    name: string;
    description: string;
    status: PortfolioState;
    health: PortfolioHealth;
    leadId: string | null;
    targetDate: string | null;
}
export interface ProjectProgress {
    total: number;
    completed: number;
    overdue: number;
}
export interface PortfolioSummary extends PortfolioFields, ProjectProgress {
    id: string;
    leadName: string | null;
    revision: number;
    projects: number;
    goals: number;
    achievedGoals: number;
    milestones: number;
    completedMilestones: number;
}
export interface GoalFields {
    title: string;
    unit: string;
    target: number;
    current: number;
    targetDate: string | null;
}
export interface Goal extends GoalFields {
    id: string;
}
export interface MilestoneFields {
    title: string;
    dueDate: string;
    status: MilestoneState;
}
export interface Milestone extends MilestoneFields {
    id: string;
}
export interface PortfolioProject extends ProjectProgress {
    id: string;
    name: string;
    canManage: boolean;
}
export interface PortfolioEvent {
    id: string;
    event: string;
    actorName: string | null;
    createdAt: string;
}
export interface PortfolioDetail extends Omit<
    PortfolioSummary,
    "projects" | "goals" | "milestones"
> {
    projects: PortfolioProject[];
    goals: Goal[];
    milestones: Milestone[];
    events: PortfolioEvent[];
    eventsMore: boolean;
}
export interface PortfolioIndex {
    canManage: boolean;
    members: PortfolioMember[];
    spaces: PortfolioSpace[];
    portfolios: PortfolioSummary[];
}
export interface AllocationFields {
    spaceId: string;
    memberId: string;
    startDate: string;
    endDate: string;
    dailyMinutes: number;
    note: string;
}
export interface ResourceAllocation extends AllocationFields {
    id: string;
    revision: number;
    spaceName: string;
    fullName: string;
    active: boolean;
    canManage: boolean;
}
export interface ResourceRow extends PortfolioMember {
    dailyCapacity: number;
    capacityRevision: number;
    capacity: number[];
    allocated: number[];
    estimated: number[];
}
export interface PortfolioResources {
    start: string;
    dates: string[];
    canManage: boolean;
    spaces: PortfolioSpace[];
    rows: ResourceRow[];
    allocations: ResourceAllocation[];
    unassignedEstimated: number;
}
