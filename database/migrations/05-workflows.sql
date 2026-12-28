CREATE TABLE IF NOT EXISTS workflow_templates (
    id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    draft JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_workflow_template_name (workspace_id,name),
    CONSTRAINT fk_workflow_template_space FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS workflow_recurring (
    id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    draft JSON NOT NULL,
    cadence ENUM('daily','weekly','monthly') NOT NULL,
    next_date DATE NOT NULL,
    anchor_day TINYINT UNSIGNED NOT NULL,
    due_days SMALLINT UNSIGNED NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    revision INT UNSIGNED NOT NULL DEFAULT 0,
    last_run_date DATE NULL,
    last_ticket_id CHAR(36) NULL,
    last_error VARCHAR(250) NULL,
    run_count INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_workflow_recurring_name (workspace_id,user_id,name),
    KEY idx_workflow_recurring_due (enabled,next_date,id),
    KEY idx_workflow_recurring_ticket (last_ticket_id),
    CONSTRAINT fk_workflow_recurring_space FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    CONSTRAINT fk_workflow_recurring_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_workflow_recurring_ticket FOREIGN KEY (last_ticket_id) REFERENCES tickets(id) ON DELETE SET NULL,
    CHECK (anchor_day BETWEEN 1 AND 31),
    CHECK (due_days IS NULL OR due_days <= 365)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS workflow_rules (
    id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    trigger_type ENUM('created','status_changed') NOT NULL,
    target_status VARCHAR(20) NULL,
    rule_action JSON NOT NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    run_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
    last_run_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_workflow_rule_name (workspace_id,name),
    KEY idx_workflow_rules_trigger (workspace_id,enabled,trigger_type,target_status),
    CONSTRAINT fk_workflow_rule_space FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
