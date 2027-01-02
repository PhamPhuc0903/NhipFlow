import type { PoolConnection } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { createReadiness } from "./Runtime";

async function checkSchema(connection: PoolConnection) {
    await connection.query({
        sql: "SELECT notification_id FROM notification_inbox LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT start_date FROM tickets LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM agile_sprints LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT ticket_id FROM agile_dependencies LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM ticket_saved_views LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM workflow_templates LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM workflow_recurring LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM workflow_rules LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM ticket_attachments LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT id FROM workspace_custom_fields LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT field_id FROM ticket_custom_values LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT revision FROM realtime_ticket_versions LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT revision FROM realtime_space_versions LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM sprint_tracking_events LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT layout FROM dashboard_preferences LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT daily_minutes FROM workspace_capacity LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM workspace_audit_log LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT request_id FROM ticket_import_batches LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT is_suppressed FROM notifications LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT comment_id FROM pending_comment_mentions LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM workspace_messages LIMIT 0", timeout: 3000 });
    await connection.query({ sql: "SELECT id FROM active_work_timers LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT following FROM ticket_follow_preferences LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT revision FROM personal_timer_versions LIMIT 0",
        timeout: 3000,
    });
    const [feature] = await connection.query<import("mysql2/promise").RowDataPacket[]>({
        sql: "SELECT feature FROM tm_schema_features WHERE feature IN ('advanced_collaboration_v1','integrations_v1','github_app_v1','organizations_v1','space_status_workflows_v1','github_issues_v1','request_forms_v1','request_governance_v1','service_desk_v1','customer_communication_v1','service_operations_v1','incident_management_v1','asset_inventory_v1','change_release_v1','portfolio_resources_v1','knowledge_management_v1','enterprise_security_v1')",
        timeout: 3000,
    });
    for (const sql of [
        "SELECT last_seen_at FROM user_sessions LIMIT 0",
        "SELECT enabled,last_step FROM account_mfa LIMIT 0",
        "SELECT code_hash,used_at FROM account_recovery_codes LIMIT 0",
        "SELECT token_hash,attempts FROM account_mfa_challenges LIMIT 0",
        "SELECT action FROM account_security_events LIMIT 0",
        "SELECT revision,api_mode FROM organization_security_policies LIMIT 0",
        "SELECT action,details FROM organization_security_events LIMIT 0",
        "SELECT state,current_version,revision FROM knowledge_articles LIMIT 0",
        "SELECT article_id,version FROM knowledge_versions LIMIT 0",
        "SELECT article_id,action FROM knowledge_events LIMIT 0",
        "SELECT article_id,user_id FROM knowledge_bookmarks LIMIT 0",
        "SELECT version,helpful FROM knowledge_feedback LIMIT 0",
        "SELECT portal_article_id FROM knowledge_portal_exports LIMIT 0",
        "SELECT revision,health FROM portfolio_records LIMIT 0",
        "SELECT workspace_id FROM portfolio_spaces LIMIT 0",
        "SELECT target_value,current_value FROM portfolio_goals LIMIT 0",
        "SELECT due_date,status FROM portfolio_milestones LIMIT 0",
        "SELECT id FROM portfolio_events LIMIT 0",
        "SELECT daily_minutes,revision FROM organization_resource_capacity LIMIT 0",
        "SELECT start_date,end_date,revision FROM resource_allocations LIMIT 0",
        "SELECT revision,start_ms FROM change_records LIMIT 0",
        "SELECT revision,commit_sha FROM release_records LIMIT 0",
        "SELECT change_id FROM release_change_links LIMIT 0",
        "SELECT item_id FROM change_inventory LIMIT 0",
        "SELECT ticket_id FROM change_tickets LIMIT 0",
        "SELECT case_id FROM change_cases LIMIT 0",
        "SELECT id FROM change_events LIMIT 0",
        "SELECT id FROM release_events LIMIT 0",
        "SELECT commit_sha FROM release_deployments LIMIT 0",
        "SELECT revision,maintenance_due FROM inventory_items LIMIT 0",
        "SELECT source_id,target_id FROM inventory_dependencies LIMIT 0",
        "SELECT id FROM inventory_events LIMIT 0",
        "SELECT ticket_id FROM inventory_tickets LIMIT 0",
        "SELECT case_id FROM inventory_cases LIMIT 0",
        "SELECT revision,postmortem FROM incident_cases LIMIT 0",
        "SELECT problem_id FROM incident_problem_links LIMIT 0",
        "SELECT id FROM incident_case_events LIMIT 0",
        "SELECT relation FROM incident_case_tickets LIMIT 0",
        "SELECT request_hash FROM incident_followup_keys LIMIT 0",
        "SELECT revision FROM service_routing_rules LIMIT 0",
        "SELECT reason FROM service_routing_results LIMIT 0",
        "SELECT state,due_ms FROM service_followups LIMIT 0",
    ])
        await connection.query({ sql, timeout: 3000 });
    if (feature.length !== 17) throw new Error("Missing schema migration");
    await connection.query({
        sql: "SELECT tm_can_view_ticket(NULL,NULL),tm_can_view_page(NULL,NULL)",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM tm_api_tokens LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT id,app_installation_id,verified_at FROM github_integrations LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT id FROM automation_executions LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT definition FROM space_status_workflows LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT workflow_stage_id FROM tickets LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT ticket_id,sync_hash FROM github_issue_links LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT revision,fields,governance_policy FROM request_forms LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT ticket_id,reviewed_at FROM request_submissions LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT request_id,approval_state,response_due_ms,resolution_due_ms FROM request_governance LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT revision FROM portal_articles LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT request_id,rating FROM portal_requests LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT request_id,author_kind FROM portal_replies LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT user_id,enabled FROM portal_customers LIMIT 0",
        timeout: 3000,
    });
    await connection.query({ sql: "SELECT form_id FROM portal_forms LIMIT 0", timeout: 3000 });
    await connection.query({
        sql: "SELECT id,token_hash FROM portal_invites LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT request_id,email_state FROM portal_events LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT request_id,content FROM portal_files LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT workspace_id,email_enabled FROM portal_preferences LIMIT 0",
        timeout: 3000,
    });
    await connection.query({
        sql: "SELECT workspace_id,revision FROM portal_templates LIMIT 0",
        timeout: 3000,
    });
}

export const readiness = createReadiness(async (signal) => {
    const connection = await pool.getConnection();
    if (signal.aborted) {
        connection.release();
        throw signal.reason;
    }
    const abort = () => connection.destroy();
    signal.addEventListener("abort", abort, { once: true });
    let failed = false;
    try {
        await checkSchema(connection);
    } catch (error) {
        failed = true;
        // A timed out query must never be returned to the pool with work still pending.
        connection.destroy();
        throw error;
    } finally {
        signal.removeEventListener("abort", abort);
        if (!failed && !signal.aborted) connection.release();
    }
});
