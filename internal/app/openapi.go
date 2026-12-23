package app

import (
	"regexp"
	"strings"
)

// routeDocs describes every route; a test fails if one is missing.
var routeDocs = map[string]string{
	"GET /api/me":                                                "The signed-in user, their organizations, and which sign-in methods exist",
	"POST /api/auth/link":                                        "Mail a one-time sign-in link. Body: {email}",
	"POST /api/auth/use":                                         "Trade a sign-in link token for a session. Body: {token}",
	"POST /api/auth/login":                                       "Password sign-in. Body: {email, password}",
	"POST /api/auth/logout":                                      "End the session",
	"GET /api/auth/oidc/start":                                   "Begin single sign-on",
	"GET /api/auth/oidc/callback":                                "Single sign-on return address",
	"POST /api/me":                                               "Change name or password. Body: {name, password}",
	"POST /api/orgs":                                             "Create an organization (server admin). Body: {name}",
	"GET /api/orgs/{org}":                                        "Organization and your role",
	"PUT /api/orgs/{org}":                                        "Rename and set event defaults. Body: {name, defaults}",
	"GET /api/orgs/{org}/members":                                "List members",
	"PUT /api/orgs/{org}/members":                                "Add or change a member. Body: {email, role, events}",
	"DELETE /api/orgs/{org}/members/{user}":                      "Remove a member",
	"GET /api/orgs/{org}/tokens":                                 "List API tokens",
	"POST /api/orgs/{org}/tokens":                                "Create an API token, shown once. Body: {name}",
	"DELETE /api/orgs/{org}/tokens/{token}":                      "Revoke an API token",
	"GET /api/orgs/{org}/audit":                                  "Latest audit entries",
	"GET /api/orgs/{org}/events":                                 "List events",
	"POST /api/orgs/{org}/events":                                "Create a draft event. Body: event fields",
	"GET /api/orgs/{org}/events/{event}":                         "Event with settings and form draft",
	"PUT /api/orgs/{org}/events/{event}":                         "Update event, settings and status",
	"DELETE /api/orgs/{org}/events/{event}":                      "Delete the event and its data",
	"PUT /api/orgs/{org}/events/{event}/draft":                   "Save the form draft",
	"POST /api/orgs/{org}/events/{event}/publish-form":           "Make the draft the live form, as a new version",
	"POST /api/orgs/{org}/import/google-form":                    "Convert a Google Forms API forms.get JSON into a form",
	"GET /api/orgs/{org}/events/{event}/templates":               "Message templates",
	"POST /api/orgs/{org}/events/{event}/templates":              "Save a template. Body: {name, subject, body}",
	"DELETE /api/orgs/{org}/events/{event}/templates/{template}": "Delete a template",
	"POST /api/orgs/{org}/events/{event}/messages/preview":       "Render messages without sending. Body: {ids, subject, body}",
	"POST /api/orgs/{org}/events/{event}/messages":               "Queue mail. Body: {ids, subject, body, calendar}",
	"GET /api/orgs/{org}/events/{event}/messages":                "Delivery state per recipient",
	"POST /api/orgs/{org}/events/{event}/messages/retry":         "Retry everything unsent",
	"GET /api/orgs/{org}/webhooks":                               "List webhooks",
	"POST /api/orgs/{org}/webhooks":                              "Add a webhook; returns its signing secret. Body: {url}",
	"DELETE /api/orgs/{org}/webhooks/{hook}":                     "Remove a webhook",
	"GET /api/orgs/{org}/events/{event}/checkin/roster":          "Offline roster for a gate phone",
	"POST /api/orgs/{org}/events/{event}/checkin/sync":           "Apply gate operations. Body: {gate, ops}. Safe to retry",
	"GET /api/orgs/{org}/events/{event}/stats":                   "Counts and arrivals for the door and report",
	"GET /api/orgs/{org}/events/{event}/attendance":              "Attendance with the rule applied",
	"PUT /api/orgs/{org}/events/{event}/attendance/{reg}":        "Correct attendance. Body: {override, reason}",
	"GET /api/orgs/{org}/events/{event}/export":                  "CSV or XLSX. Query: scope=attendance|responses, format=csv|xlsx",
	"GET /api/orgs/{org}/events/{event}/responses":               "All responses with scores and duplicate flags",
	"GET /api/orgs/{org}/events/{event}/responses/{reg}":         "Reviews, history and files of one response",
	"PUT /api/orgs/{org}/events/{event}/responses/{reg}/review":  "Score a response. Body: {scores, note, recommend}",
	"PUT /api/orgs/{org}/events/{event}/responses/{reg}":         "Correct a registration. Body: {name, enrollment, phone, answers, reason}",
	"DELETE /api/orgs/{org}/events/{event}/responses/{reg}":      "Erase a person's data",
	"POST /api/orgs/{org}/events/{event}/states":                 "Move responses. Body: {ids, state, note}",
	"GET /api/orgs/{org}/events/{event}/files/{file}":            "Download an uploaded file",
	"GET /api/public/clubs/{slug}":                               "A club's published upcoming events",
	"GET /api/public/events/{slug}":                              "Public event page data",
	"POST /api/public/events/{slug}/register":                    "Register. JSON, or multipart with a data part and file parts. Needs idempotencyKey",
	"GET /api/r":            "Your registration (X-Ticket header holds the link token)",
	"PUT /api/r":            "Edit your registration",
	"POST /api/r/rsvp":      "Answer the RSVP. Body: {rsvp}",
	"POST /api/r/cancel":    "Cancel",
	"GET /api/r/calendar":   "Calendar file",
	"GET /api/r/export":     "Download your data",
	"POST /api/r/erase":     "Delete your data",
	"GET /api/openapi.json": "This description",
}

var pathParam = regexp.MustCompile(`\{(\w+)\}`)

var permNames = map[perm]string{pPublic: "public", pUser: "signed in", pMember: "any member", pRead: "owner, admin, organizer, reviewer",
	pEdit: "owner, admin, organizer", pCheckin: "owner, admin, organizer, volunteer", pManage: "owner, admin"}

func (s *Server) handleOpenAPI(c *Ctx) (any, error) {
	paths := map[string]map[string]any{}
	for _, rt := range s.routes() {
		method, p, _ := strings.Cut(rt.Pattern, " ")
		params := []any{}
		for _, m := range pathParam.FindAllStringSubmatch(p, -1) {
			params = append(params, map[string]any{"name": m[1], "in": "path", "required": true, "schema": map[string]string{"type": "string"}})
		}
		op := map[string]any{"summary": routeDocs[rt.Pattern], "description": "Who may call it: " + permNames[rt.Perm], "parameters": params,
			"responses": map[string]any{"200": map[string]string{"description": "OK"}}}
		if rt.Perm != pPublic {
			op["security"] = []any{map[string][]string{"token": {}}, map[string][]string{"session": {}}}
		}
		if paths[p] == nil {
			paths[p] = map[string]any{}
		}
		paths[p][strings.ToLower(method)] = op
	}
	return map[string]any{"openapi": "3.1.0", "info": map[string]string{"title": "Formsette API", "version": "1"}, "paths": paths,
		"components": map[string]any{"securitySchemes": map[string]any{
			"token":   map[string]string{"type": "http", "scheme": "bearer"},
			"session": map[string]string{"type": "apiKey", "in": "cookie", "name": sessionCookie}}}}, nil
}
