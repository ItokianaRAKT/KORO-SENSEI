-- The assistant is named Koro-sensei: align the actor already stored in the audit log.
UPDATE "audit_log" SET "actor" = 'koro' WHERE "actor" = 'kuro';
