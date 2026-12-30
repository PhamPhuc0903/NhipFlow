CREATE TABLE IF NOT EXISTS ticket_saved_views (
    id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NULL,
    scope_key CHAR(36) GENERATED ALWAYS AS (COALESCE(workspace_id,'all')) VIRTUAL,
    name VARCHAR(80) NOT NULL,
    view_query VARCHAR(4096) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_ticket_view_name (user_id,scope_key,name),
    KEY idx_ticket_views_workspace (workspace_id),
    CONSTRAINT fk_ticket_view_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_ticket_view_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
