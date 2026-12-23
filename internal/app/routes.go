package app

func (s *Server) routes() []route {
	const org = "/api/orgs/{org}"
	const ev = org + "/events/{event}"
	return []route{
		{"GET /api/me", pPublic, s.handleMe},
		{"POST /api/auth/link", pPublic, s.handleRequestLink},
		{"POST /api/auth/use", pPublic, s.handleUseLink},
		{"POST /api/auth/login", pPublic, s.handleLogin},
		{"POST /api/auth/logout", pPublic, s.handleLogout},
		{"GET /api/auth/oidc/start", pPublic, s.handleOIDCStart},
		{"GET /api/auth/oidc/callback", pPublic, s.handleOIDCCallback},
		{"POST /api/me", pUser, s.handleSetProfile},

		{"POST /api/orgs", pUser, s.handleCreateOrg},
		{"GET " + org, pMember, s.handleGetOrg},
		{"PUT " + org, pManage, s.handleUpdateOrg},
		{"GET " + org + "/members", pManage, s.handleListMembers},
		{"PUT " + org + "/members", pManage, s.handlePutMember},
		{"DELETE " + org + "/members/{user}", pManage, s.handleRemoveMember},
		{"GET " + org + "/tokens", pManage, s.handleListTokens},
		{"POST " + org + "/tokens", pManage, s.handleCreateToken},
		{"DELETE " + org + "/tokens/{token}", pManage, s.handleDeleteToken},
		{"GET " + org + "/audit", pManage, s.handleAudit},

		{"GET " + org + "/events", pMember, s.handleListEvents},
		{"POST " + org + "/events", pEdit, s.handleCreateEvent},
		{"GET " + ev, pMember, s.handleGetEvent},
		{"PUT " + ev, pEdit, s.handleUpdateEvent},
		{"DELETE " + ev, pEdit, s.handleDeleteEvent},
		{"PUT " + ev + "/draft", pEdit, s.handleSaveDraft},
		{"POST " + ev + "/publish-form", pEdit, s.handlePublishForm},
		{"POST " + org + "/import/google-form", pEdit, s.handleImportGForm},

		{"GET " + ev + "/checkin/roster", pCheckin, s.handleRoster},
		{"POST " + ev + "/checkin/sync", pCheckin, s.handleSync},
		{"GET " + ev + "/stats", pMember, s.handleStats},
		{"GET " + ev + "/attendance", pEdit, s.handleAttendance},
		{"PUT " + ev + "/attendance/{reg}", pEdit, s.handleCorrect},
		{"GET " + ev + "/export", pEdit, s.handleExport},

		{"GET " + ev + "/templates", pEdit, s.handleTemplates},
		{"POST " + ev + "/templates", pEdit, s.handleSaveTemplate},
		{"DELETE " + ev + "/templates/{template}", pEdit, s.handleDeleteTemplate},
		{"POST " + ev + "/messages/preview", pEdit, s.handlePreview},
		{"POST " + ev + "/messages", pEdit, s.handleSend},
		{"GET " + ev + "/messages", pEdit, s.handleOutbox},
		{"POST " + ev + "/messages/retry", pEdit, s.handleRetry},
		{"GET " + org + "/webhooks", pManage, s.handleHooks},
		{"POST " + org + "/webhooks", pManage, s.handleCreateHook},
		{"DELETE " + org + "/webhooks/{hook}", pManage, s.handleDeleteHook},

		{"GET " + ev + "/responses", pRead, s.handleResponses},
		{"GET " + ev + "/responses/{reg}", pRead, s.handleResponseDetail},
		{"PUT " + ev + "/responses/{reg}/review", pRead, s.handleReview},
		{"PUT " + ev + "/responses/{reg}", pEdit, s.handleEditResponse},
		{"DELETE " + ev + "/responses/{reg}", pEdit, s.handleDeleteResponse},
		{"POST " + ev + "/states", pRead, s.handleBulkState},
		{"GET " + ev + "/files/{file}", pRead, s.handleFile},

		{"GET /api/public/clubs/{slug}", pPublic, s.handlePublicClub},
		{"GET /api/public/events/{slug}", pPublic, s.handlePublicEvent},
		{"POST /api/public/events/{slug}/register", pPublic, s.handleRegister},
		{"GET /api/r", pPublic, s.handleMine},
		{"PUT /api/r", pPublic, s.handleMineUpdate},
		{"POST /api/r/rsvp", pPublic, s.handleMineRSVP},
		{"POST /api/r/cancel", pPublic, s.handleMineCancel},
		{"GET /api/r/calendar", pPublic, s.handleMineICS},
		{"GET /api/r/export", pPublic, s.handleMineExport},
		{"POST /api/r/erase", pPublic, s.handleMineErase},
		{"GET /api/openapi.json", pPublic, s.handleOpenAPI},
	}
}
