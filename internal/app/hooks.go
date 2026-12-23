package app

func queueHooks(q interface {
	execer
}, orgID, eventID, kind string, data map[string]any) error {
	return nil
}
