CREATE TABLE IF NOT EXISTS workspace_audit_log (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    workspace_id CHAR(36) NOT NULL,
    actor_id CHAR(36) NULL,
    target_user_id CHAR(36) NULL,
    action VARCHAR(50) NOT NULL,
    details JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_audit_workspace (workspace_id,id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS ticket_import_batches (
    user_id CHAR(36) NOT NULL,
    request_id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    csv_hash CHAR(64) NOT NULL,
    ticket_count INT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id,request_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
