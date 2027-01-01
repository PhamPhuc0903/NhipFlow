import type { PoolConnection } from "mysql2/promise";

export async function recordAudit(
    db: PoolConnection,
    space: string,
    actor: string,
    action:
        | "space_created"
        | "space_renamed"
        | "space_deleted"
        | "member_added"
        | "role_changed"
        | "member_removed"
        | "capacity_changed"
        | "organization_adopted"
        | "workflow_published"
        | "request_form_created"
        | "request_form_updated"
        | "portal_customer_access"
        | "portal_form_publication"
        | "portal_article_created"
        | "portal_article_updated"
        | "portal_invitation_created"
        | "portal_invitation_revoked"
        | "portal_invitation_accepted"
        | "service_routing_updated"
        | "incident_case_created"
        | "incident_case_updated"
        | "incident_case_status"
        | "incident_postmortem_saved"
        | "inventory_created"
        | "inventory_updated"
        | "inventory_status"
        | "inventory_maintenance"
        | "change_record_updated"
        | "change_record_status"
        | "release_record_updated"
        | "release_record_status"
        | "release_deployment_recorded"
        | "knowledge_published"
        | "knowledge_archived"
        | "portfolio_project_changed"
        | "resource_allocation_changed",
    target: string | null = null,
    details: Record<string, string | number> = {},
) {
    await db.execute(
        "INSERT INTO workspace_audit_log (workspace_id,actor_id,target_user_id,action,details) VALUES (?,?,?,?,?)",
        [space, actor, target, action, JSON.stringify(details)],
    );
}
