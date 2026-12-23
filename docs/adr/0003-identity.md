# ADR 3: Identity

Status: accepted. Answers the identity questions.

- How is an enrollment number verified? It is not. It is a validated text field used for duplicate detection and the sheet. There is no official API to check it against. Volunteers compare the college ID card when the ticket asks for it.
- Can one student have multiple institutional identities? Attendees are identified per event by email. Organizers can see likely duplicates (same enrollment, phone or name).
- Do non-USAR users need accounts? No attendee needs an account, from any college.
- Should event attendees require accounts at all? No. A signed link (kept in the URL fragment, so it is not logged) lets them view, edit, RSVP, show the ticket, export and delete.
- What happens after graduation? Nothing to migrate: there is no student account. Data follows the event's retention period.
- Password, magic link or SSO? All three for staff. Accounts are created only for a proven email: a mailed link, a verified OIDC email, or the server operator's command. This stops someone pre-registering another person's address with a password.
- Account recovery? Sign in by mailed link and set a new password. Without SMTP the operator runs `formsette login-link EMAIL`.

Passwords use argon2id (64 MB, 1 pass, 4 lanes). Sessions are random tokens stored hashed. Cross-site requests are refused by `http.CrossOriginProtection` and SameSite cookies. OIDC is generic authorization code with PKCE, state and nonce.
