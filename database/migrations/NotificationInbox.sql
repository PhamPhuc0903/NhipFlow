-- Run once in the same MySQL database as notifications. Safe to run again.
-- Keep notifications.deleted_at for the existing ticket/page/user cascades.
CREATE TABLE IF NOT EXISTS notification_inbox (
                                                  notification_id CHAR(36) NOT NULL,
    clear_batch_id  CHAR(36) NULL,
    trashed_at      DATETIME(3) NULL,
    PRIMARY KEY (notification_id),
    KEY idx_inbox_batch (clear_batch_id),
    CONSTRAINT fk_inbox_notification FOREIGN KEY (notification_id)
    REFERENCES notifications(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
