// Used ONLY inside the isolated recovery clone, never against the live database.
// SQL is constant; no user input or database names are interpolated.
export const baseChecks = [
    "SELECT COUNT(*) AS tickets FROM tickets",
    "SELECT COUNT(*) AS users FROM users",
    "SELECT can_view_ticket(NULL,NULL) AS ticket_access, can_view_page(NULL,NULL) AS page_access",
];

export function recoveryPlan(tables, features) {
    const mutations = [
        [
            "user_sessions",
            "UPDATE user_sessions SET revoked_at=NOW(3) WHERE revoked_at IS NULL",
            "revoked_at IS NULL",
        ],
        [
            "auth_tokens",
            "UPDATE auth_tokens SET used_at=NOW(3) WHERE used_at IS NULL",
            "used_at IS NULL",
        ],
        [
            "calendar_connections",
            "UPDATE calendar_connections SET access_token_enc=NULL,refresh_token_enc=NULL,sync_token=NULL,deleted_at=NOW(3) WHERE deleted_at IS NULL AND provider='google'",
            "deleted_at IS NULL AND provider='google'",
        ],
        [
            "email_outbox",
            "UPDATE email_outbox SET status='failed',last_error='Recovery clone: delivery disabled' WHERE status='pending'",
            "status='pending'",
        ],
    ];
    const optional = [
        [
            "tm_api_tokens",
            "UPDATE tm_api_tokens SET revoked_at=NOW(3) WHERE revoked_at IS NULL",
            "revoked_at IS NULL",
        ],
        ["github_integrations", "UPDATE github_integrations SET enabled=FALSE", "enabled=TRUE"],
        [
            "portal_invites",
            "UPDATE portal_invites SET revoked_at=NOW(3) WHERE revoked_at IS NULL AND accepted_at IS NULL",
            "revoked_at IS NULL AND accepted_at IS NULL",
        ],
        [
            "portal_events",
            "UPDATE portal_events SET email_state='skipped' WHERE email_state='pending'",
            "email_state='pending'",
        ],
        ["workflow_recurring", "UPDATE workflow_recurring SET enabled=FALSE", "enabled=TRUE"],
        ["account_mfa_challenges", "DELETE FROM account_mfa_challenges", "TRUE"],
        [
            "account_mfa",
            "UPDATE account_mfa SET setup_session_hash=NULL,setup_expires_at=NULL",
            "setup_session_hash IS NOT NULL OR setup_expires_at IS NOT NULL",
        ],
    ];
    mutations.push(...optional.filter(([table]) => tables.has(table)));
    const statements = mutations.map(([, sql]) => sql);
    const verify = mutations.map(([table, , condition]) => ({
        table,
        sql: `SELECT COUNT(*) FROM ${table} WHERE ${condition}`,
    }));
    const checks = [...baseChecks];
    if (features.has("organizations_v1")) {
        checks.push(
            "SELECT tm_can_view_ticket(NULL,NULL) AS tenant_ticket_access, tm_can_view_page(NULL,NULL) AS tenant_page_access",
        );
    }
    if (features.has("enterprise_security_v1")) {
        for (const table of [
            "account_mfa",
            "account_recovery_codes",
            "account_mfa_challenges",
            "account_security_events",
            "organization_security_policies",
            "organization_security_events",
        ]) {
            if (!tables.has(table))
                throw new Error(
                    "Recovery is missing a required enterprise security table: " + table,
                );
        }
        checks.push("SELECT last_seen_at FROM user_sessions LIMIT 0");
    }
    return { statements, checks, verify };
}
