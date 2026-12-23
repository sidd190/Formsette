package app

func (s *Server) routes() []route {
	const org = "/api/orgs/{org}"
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
	}
}
