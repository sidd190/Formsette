package app

import (
	"strings"
	"time"
)

var icsEscape = strings.NewReplacer("\\", "\\\\", ";", "\\;", ",", "\\,", "\r\n", "\\n", "\n", "\\n", "\r", "")

func icsFor(ev *Event, uid, link string) string {
	if ev.StartsAt == 0 {
		return ""
	}
	end := ev.EndsAt
	if end == 0 {
		end = ev.StartsAt + 2*3600
	}
	stamp := func(t int64) string { return time.Unix(t, 0).UTC().Format("20060102T150405Z") }
	lines := []string{"BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Formsette//EN", "BEGIN:VEVENT",
		"UID:" + uid + "@formsette", "DTSTAMP:" + stamp(now()), "DTSTART:" + stamp(ev.StartsAt), "DTEND:" + stamp(end),
		"SUMMARY:" + icsEscape.Replace(ev.Title), "LOCATION:" + icsEscape.Replace(ev.Venue)}
	if link != "" {
		lines = append(lines, "URL:"+link)
	}
	lines = append(lines, "END:VEVENT", "END:VCALENDAR", "")
	for i, l := range lines {
		lines[i] = foldICS(l)
	}
	return strings.Join(lines, "\r\n")
}

// foldICS wraps at 75 octets without splitting a rune, as RFC 5545 asks.
func foldICS(l string) string {
	var b strings.Builder
	n := 0
	for _, r := range l {
		w := len(string(r))
		if n+w > 75 {
			b.WriteString("\r\n ")
			n = 1
		}
		b.WriteRune(r)
		n += w
	}
	return b.String()
}
