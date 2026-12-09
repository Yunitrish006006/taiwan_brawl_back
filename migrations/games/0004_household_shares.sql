CREATE TABLE household_shares (
  owner_id INTEGER PRIMARY KEY,
  share_id TEXT NOT NULL UNIQUE,
  config_json TEXT NOT NULL,
  since_ms INTEGER NOT NULL,
  evaluated_ms INTEGER NOT NULL,
  result_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TRIGGER guard_household_share_insert BEFORE INSERT ON household_shares
WHEN EXISTS (SELECT 1 FROM account_tombstones WHERE user_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'ACCOUNT_INACTIVE'); END;

CREATE TRIGGER guard_household_share_update BEFORE UPDATE ON household_shares
WHEN EXISTS (SELECT 1 FROM account_tombstones WHERE user_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'ACCOUNT_INACTIVE'); END;
