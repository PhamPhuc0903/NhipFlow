CREATE TABLE IF NOT EXISTS agile_sprints (
    id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    name VARCHAR(150) NOT NULL,
    goal VARCHAR(2000) NOT NULL DEFAULT '',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status ENUM('planned','active','closed') NOT NULL DEFAULT 'planned',
    started_at DATETIME(3) NULL,
    closed_at DATETIME(3) NULL,
    active_workspace CHAR(36) GENERATED ALWAYS AS (CASE WHEN status='active' THEN workspace_id ELSE NULL END) VIRTUAL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_agile_active_space (active_workspace),
    KEY idx_agile_sprints_workspace (workspace_id,status),
    CONSTRAINT fk_agile_sprints_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
    CONSTRAINT chk_agile_sprint_dates CHECK (start_date <= end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agile_sprint_tickets (
    sprint_id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    closed_at DATETIME(3) NULL,
    final_completed TINYINT(1) NULL,
    final_estimate_minutes INT UNSIGNED NULL,
    active_ticket CHAR(36) GENERATED ALWAYS AS (CASE WHEN closed_at IS NULL THEN ticket_id ELSE NULL END) VIRTUAL,
    PRIMARY KEY (sprint_id,ticket_id),
    UNIQUE KEY uq_agile_ticket_sprint (active_ticket),
    KEY idx_agile_membership_ticket (ticket_id),
    CONSTRAINT fk_agile_membership_sprint FOREIGN KEY (sprint_id) REFERENCES agile_sprints(id) ON DELETE CASCADE,
    CONSTRAINT fk_agile_membership_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agile_checklist_items (
    id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    title VARCHAR(500) NOT NULL,
    is_done TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_agile_checklist_ticket (ticket_id,created_at),
    CONSTRAINT fk_agile_checklist_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agile_worklogs (
    id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    work_date DATE NOT NULL,
    minutes INT UNSIGNED NOT NULL,
    note VARCHAR(1000) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_agile_worklogs_ticket (ticket_id,work_date),
    CONSTRAINT fk_agile_worklogs_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT fk_agile_worklogs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT chk_agile_worklog_minutes CHECK (minutes BETWEEN 1 AND 1440)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agile_dependencies (
    ticket_id CHAR(36) NOT NULL,
    blocker_id CHAR(36) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (ticket_id,blocker_id),
    KEY idx_agile_blocker (blocker_id),
    CONSTRAINT fk_agile_dependency_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT fk_agile_dependency_blocker FOREIGN KEY (blocker_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT chk_agile_dependency_self CHECK (ticket_id <> blocker_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
