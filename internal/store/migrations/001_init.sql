-- 001_init.sql：AI 产物工作台首版数据库结构
CREATE TABLE IF NOT EXISTS folders (
    id                       TEXT PRIMARY KEY,
    parent_id                TEXT REFERENCES folders(id),
    name                     TEXT NOT NULL,
    icon                     TEXT NOT NULL DEFAULT 'folder',
    color                    TEXT NOT NULL DEFAULT '#0B7268',
    linked_directory_path    TEXT NOT NULL DEFAULT '',
    sort_order               INTEGER NOT NULL DEFAULT 0,
    created_at               INTEGER NOT NULL,
    updated_at               INTEGER NOT NULL,
    deleted_at               INTEGER,
    deletion_batch_id        TEXT,
    original_parent_id       TEXT,
    original_path_snapshot   TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_folders_sibling_name
    ON folders(COALESCE(parent_id, ''), name COLLATE NOCASE)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_folders_parent ON folders(parent_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS ix_folders_batch ON folders(deletion_batch_id);

CREATE TABLE IF NOT EXISTS items (
    id                              TEXT PRIMARY KEY,
    folder_id                       TEXT REFERENCES folders(id),
    name                            TEXT NOT NULL,
    kind                            TEXT NOT NULL CHECK(kind IN ('file', 'command')),
    subtype                         TEXT NOT NULL DEFAULT '',
    file_path                       TEXT NOT NULL DEFAULT '',
    path_key                        TEXT NOT NULL DEFAULT '',
    command                         TEXT NOT NULL DEFAULT '',
    working_directory               TEXT NOT NULL DEFAULT '',
    shell                           TEXT NOT NULL DEFAULT 'cmd',
    run_mode                        TEXT NOT NULL DEFAULT 'in_app',
    keep_window_open                INTEGER NOT NULL DEFAULT 0,
    launch_arguments                TEXT NOT NULL DEFAULT '',
    env_json                        TEXT NOT NULL DEFAULT '{}',
    icon                            TEXT NOT NULL DEFAULT '',
    icon_kind                       TEXT NOT NULL DEFAULT 'auto',
    color                           TEXT NOT NULL DEFAULT '',
    description                     TEXT NOT NULL DEFAULT '',
    tags_json                       TEXT NOT NULL DEFAULT '[]',
    favorite                        INTEGER NOT NULL DEFAULT 0,
    auto_launch                     INTEGER NOT NULL DEFAULT 0,
    auto_launch_delay_seconds       INTEGER NOT NULL DEFAULT 3,
    allow_concurrent                INTEGER NOT NULL DEFAULT 0,
    sort_order                      INTEGER NOT NULL DEFAULT 0,
    source_type                     TEXT NOT NULL DEFAULT 'manual',
    source_client                   TEXT NOT NULL DEFAULT 'manual',
    external_id                     TEXT NOT NULL DEFAULT '',
    last_launched_at                INTEGER,
    launch_count                    INTEGER NOT NULL DEFAULT 0,
    created_at                      INTEGER NOT NULL,
    updated_at                      INTEGER NOT NULL,
    deleted_at                      INTEGER,
    deletion_batch_id               TEXT,
    original_folder_id              TEXT,
    original_folder_path_snapshot   TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS ix_items_folder ON items(folder_id, deleted_at, sort_order);
CREATE INDEX IF NOT EXISTS ix_items_pathkey ON items(path_key) WHERE deleted_at IS NULL AND path_key <> '';
CREATE INDEX IF NOT EXISTS ix_items_batch ON items(deletion_batch_id);
CREATE INDEX IF NOT EXISTS ix_items_recent ON items(last_launched_at DESC);
CREATE INDEX IF NOT EXISTS ix_items_external ON items(source_client, external_id) WHERE external_id <> '';

CREATE TABLE IF NOT EXISTS run_history (
    id             TEXT PRIMARY KEY,
    item_id        TEXT NOT NULL,
    item_name      TEXT NOT NULL,
    run_mode       TEXT NOT NULL,
    pid            INTEGER,
    started_at     INTEGER NOT NULL,
    ended_at       INTEGER,
    exit_code      INTEGER,
    status         TEXT NOT NULL,
    error_message  TEXT NOT NULL DEFAULT '',
    initiated_by   TEXT NOT NULL DEFAULT 'user'
);
CREATE INDEX IF NOT EXISTS ix_run_history_item ON run_history(item_id, started_at DESC);

CREATE TABLE IF NOT EXISTS activity_log (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    actor              TEXT NOT NULL,
    source_client_key  TEXT NOT NULL DEFAULT 'manual',
    action             TEXT NOT NULL,
    target_id          TEXT,
    target_kind        TEXT NOT NULL DEFAULT 'system',
    target_name        TEXT NOT NULL DEFAULT '',
    folder_id          TEXT,
    summary            TEXT NOT NULL DEFAULT '',
    created_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_activity_created ON activity_log(created_at DESC);

CREATE TABLE IF NOT EXISTS settings_kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
