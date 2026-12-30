CREATE TABLE IF NOT EXISTS dashboard_preferences (
    user_id CHAR(36) NOT NULL PRIMARY KEY,
    layout JSON NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS workspace_capacity (
    workspace_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    daily_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 480,
    PRIMARY KEY (workspace_id,user_id),
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CHECK (daily_minutes <= 1440)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
