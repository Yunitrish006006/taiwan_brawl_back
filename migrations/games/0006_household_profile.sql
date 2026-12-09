CREATE TABLE household_profiles (
  owner_id INTEGER PRIMARY KEY,
  profile_json TEXT NOT NULL,
  revision INTEGER NOT NULL
) STRICT;
CREATE TRIGGER guard_household_profile_insert BEFORE INSERT ON household_profiles
WHEN EXISTS (SELECT 1 FROM account_tombstones WHERE user_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'ACCOUNT_INACTIVE'); END;
