package app

type mailMsg struct {
	OrgID, EventID, RegID, To, Subject, Body, ICS string
}

func queueMail(q execer, m mailMsg) error {
	var reg any
	if m.RegID != "" {
		reg = m.RegID
	}
	_, err := q.Exec("INSERT INTO outbox(id,kind,org_id,event_id,reg_id,target,subject,body,ics,next_at,created_at) VALUES(?,'mail',?,?,?,?,?,?,?,?,?)",
		newID(), m.OrgID, m.EventID, reg, m.To, m.Subject, m.Body, m.ICS, now(), now())
	return err
}
