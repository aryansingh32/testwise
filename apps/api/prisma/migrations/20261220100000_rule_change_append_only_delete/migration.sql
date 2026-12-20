-- Enforce append-only on TournamentRuleChange for both UPDATE and DELETE.
DROP TRIGGER IF EXISTS rule_change_append_only ON "TournamentRuleChange";
CREATE TRIGGER rule_change_append_only
  BEFORE UPDATE OR DELETE ON "TournamentRuleChange"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
