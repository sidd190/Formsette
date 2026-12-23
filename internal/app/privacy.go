package app

import "database/sql"

// erase removes everything personal and leaves an anonymous row so counts stay right.
func erase(tx *sql.Tx, regID string) error {
	for _, q := range []string{
		"DELETE FROM files WHERE reg_id=?",
		"DELETE FROM reviews WHERE reg_id=?",
		"DELETE FROM history WHERE reg_id=?",
		"DELETE FROM outbox WHERE reg_id=?",
		"UPDATE attendance SET reason='' WHERE reg_id=?",
		"UPDATE registrations SET name='Erased',email='',enrollment='',phone='',answers='{}',idem=NULL,state=CASE WHEN EXISTS(SELECT 1 FROM attendance a WHERE a.reg_id=registrations.id AND a.in_at>0) THEN state ELSE 'cancelled' END WHERE id=?",
	} {
		if _, err := tx.Exec(q, regID); err != nil {
			return err
		}
	}
	return nil
}
