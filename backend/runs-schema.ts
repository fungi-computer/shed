/** SQL owned here; execution order and conditions stay with the caller. */
export const runsSchema = {
  dropIF: "DROP TABLE IF EXISTS shed_process_claims",
  createShedNativeProcessClaims:
    "CREATE TABLE IF NOT EXISTS shed_native_process_claims (requestKey TEXT PRIMARY KEY, computerId TEXT NOT NULL, command TEXT NOT NULL, cwd TEXT, processId TEXT, phase TEXT NOT NULL, startedAt INTEGER, exitCode INTEGER, logPath TEXT NOT NULL, gitAccess TEXT, port INTEGER, parentId TEXT, stoppedAt INTEGER)",
  alterShedNativeProcessClaims:
    "ALTER TABLE shed_native_process_claims ADD COLUMN port INTEGER",
  alterShedNativeProcessClaims2:
    "ALTER TABLE shed_native_process_claims ADD COLUMN parentId TEXT",
  alterShedNativeProcessClaims3:
    "ALTER TABLE shed_native_process_claims ADD COLUMN stoppedAt INTEGER",
  createShedRetiredClaimKeys:
    "CREATE TABLE IF NOT EXISTS shed_retired_claim_keys (requestKey TEXT PRIMARY KEY)",
  createShedClaimScope:
    "CREATE INDEX IF NOT EXISTS shed_claim_scope ON shed_native_process_claims (computerId, json_extract(requestKey,'$[0]'), json_extract(requestKey,'$[1]'), startedAt, processId)",
  createShedRetiredScope:
    "CREATE INDEX IF NOT EXISTS shed_retired_scope ON shed_retired_claim_keys (json_extract(requestKey,'$[0]'), json_extract(requestKey,'$[1]'))",
};
