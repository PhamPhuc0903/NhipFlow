CREATE TABLE IF NOT EXISTS tm_api_tokens (
    id CHAR(36) PRIMARY KEY,
    workspace_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    name VARCHAR(100) NOT NULL,
    token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    scope ENUM('read','write') NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    last_used_at DATETIME(3) NULL,
    revoked_at DATETIME(3) NULL,
    KEY idx_token_owner (workspace_id,user_id,created_at),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_integrations (
    id CHAR(36) PRIMARY KEY,
    workspace_id CHAR(36) NOT NULL,
    configured_by CHAR(36) NOT NULL,
    repo VARCHAR(150) NOT NULL,
    secret_salt CHAR(64) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    auto_status BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_github_repo (workspace_id,repo),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (configured_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_ticket_links (
    id CHAR(36) PRIMARY KEY,
    integration_id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    actor_id CHAR(36) NOT NULL,
    UNIQUE KEY uq_github_ticket (integration_id,ticket_id),
    FOREIGN KEY (integration_id) REFERENCES github_integrations(id) ON DELETE CASCADE,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_artifacts (
    link_id CHAR(36) NOT NULL,
    kind ENUM('branch','commit','pull_request') NOT NULL,
    external_key CHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    ref VARCHAR(255) NOT NULL,
    url VARCHAR(1024) NOT NULL,
    state VARCHAR(32) NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (link_id,kind,external_key),
    FOREIGN KEY (link_id) REFERENCES github_ticket_links(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_deliveries (
    integration_id CHAR(36) NOT NULL,
    delivery_id CHAR(36) NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    matched INT NOT NULL,
    moved INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (integration_id,delivery_id),
    KEY idx_github_delivery (integration_id,created_at),
    FOREIGN KEY (integration_id) REFERENCES github_integrations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS automation_executions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    workspace_id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    rule_id CHAR(36) NOT NULL,
    rule_name VARCHAR(80) NOT NULL,
    trigger_type VARCHAR(32) NOT NULL,
    action_type VARCHAR(32) NOT NULL,
    result VARCHAR(32) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_automation_space (workspace_id,id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
