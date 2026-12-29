CREATE TABLE IF NOT EXISTS realtime_ticket_versions (
    ticket_id CHAR(36) NOT NULL PRIMARY KEY,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS realtime_space_versions (
    workspace_id CHAR(36) NOT NULL PRIMARY KEY,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sprint_tracking (
    sprint_id CHAR(36) NOT NULL PRIMARY KEY,
    tracked_from DATE NOT NULL,
    FOREIGN KEY (sprint_id) REFERENCES agile_sprints(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sprint_tracking_events (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    sprint_id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    event_date DATE NOT NULL,
    baseline BOOLEAN NOT NULL DEFAULT FALSE,
    included BOOLEAN NOT NULL,
    status ENUM('open','in_progress','review','done','completed') NOT NULL,
    estimate_minutes INT UNSIGNED NULL,
    KEY idx_tracking_sprint (sprint_id,event_date,id),
    FOREIGN KEY (sprint_id) REFERENCES sprint_tracking(sprint_id) ON DELETE CASCADE,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
