CREATE TABLE IF NOT EXISTS ticket_attachments (
    id CHAR(36) NOT NULL,
    ticket_id CHAR(36) NOT NULL,
    uploaded_by CHAR(36) NULL,
    name VARCHAR(255) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    content MEDIUMBLOB NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_ticket_attachments_ticket (ticket_id,created_at),
    CONSTRAINT fk_ticket_attachment_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT fk_ticket_attachment_user FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
    CHECK (size_bytes BETWEEN 1 AND 5242880),
    CHECK (size_bytes = OCTET_LENGTH(content))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS workspace_custom_fields (
    id CHAR(36) NOT NULL,
    workspace_id CHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    field_type ENUM('text','number','date','select','checkbox') NOT NULL,
    field_options JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_workspace_custom_field_name (workspace_id,name),
    CONSTRAINT fk_workspace_custom_field_space FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS ticket_custom_values (
    ticket_id CHAR(36) NOT NULL,
    field_id CHAR(36) NOT NULL,
    field_value JSON NOT NULL,
    PRIMARY KEY (ticket_id,field_id),
    KEY idx_ticket_custom_value_field (field_id),
    CONSTRAINT fk_ticket_custom_value_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT fk_ticket_custom_value_field FOREIGN KEY (field_id) REFERENCES workspace_custom_fields(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
