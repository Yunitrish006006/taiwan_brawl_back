CREATE TABLE household_players (
  owner_id INTEGER PRIMARY KEY,
  home_json TEXT NOT NULL,
  revision INTEGER NOT NULL,
  write_token TEXT NOT NULL
) STRICT;
CREATE TABLE household_characters (
  owner_id INTEGER NOT NULL REFERENCES household_players(owner_id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  PRIMARY KEY (owner_id, character_id)
) STRICT;
CREATE TRIGGER guard_household_player_insert BEFORE INSERT ON household_players
WHEN EXISTS (SELECT 1 FROM account_tombstones WHERE user_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'ACCOUNT_INACTIVE'); END;
