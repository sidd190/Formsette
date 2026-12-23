package app

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"mime"
	"strconv"
	"strings"
	"time"
)

var defaultColumns = []Column{{"sno", "S. No."}, {"name", "Name"}, {"enrollment", "Enrollment No."}, {"email", "Email"}, {"in", "Checked in"}, {"hours", "Hours"}}

func when(t int64) string {
	if t == 0 {
		return ""
	}
	return time.Unix(t, 0).In(ist).Format("2006-01-02 15:04")
}

func cell(n int, a *Attendee, key string) string {
	switch key {
	case "sno":
		return strconv.Itoa(n)
	case "name":
		return a.Name
	case "email":
		return a.Email
	case "enrollment":
		return a.Enrollment
	case "phone":
		return a.Phone
	case "state":
		return a.State
	case "rsvp":
		return a.RSVP
	case "in":
		return when(a.InAt)
	case "out":
		return when(a.OutAt)
	case "gate":
		return a.Gate
	case "counted":
		if a.Counted {
			return "Yes"
		}
		return "No"
	case "hours":
		return strconv.FormatFloat(a.Hours, 'f', -1, 64)
	case "walkin":
		if a.WalkIn {
			return "Yes"
		}
		return "No"
	}
	if id, ok := strings.CutPrefix(key, "answer:"); ok {
		var m map[string]any
		json.Unmarshal(a.Answers, &m)
		return strings.Join(values(m[id]), ", ")
	}
	return ""
}

// safeCell stops spreadsheet programs from running a registrant's text as a formula.
func safeCell(v string) string {
	if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
		return "'" + v
	}
	return v
}

// table builds the export. scope "attendance" lists only people whose attendance counts.
func (s *Server) table(ev *Event, scope string) ([][]string, error) {
	var list []*Attendee
	if scope == "responses" {
		regs, err := s.responses(ev.ID, "")
		if err != nil {
			return nil, err
		}
		att, err := s.attendees(ev)
		if err != nil {
			return nil, err
		}
		byID := map[string]*Attendee{}
		for _, a := range att {
			byID[a.ID] = a
		}
		for _, r := range regs {
			if a := byID[r.ID]; a != nil {
				list = append(list, a)
			} else {
				list = append(list, &Attendee{Response: *r})
			}
		}
	} else {
		att, err := s.attendees(ev)
		if err != nil {
			return nil, err
		}
		for _, a := range att {
			if a.Counted {
				list = append(list, a)
			}
		}
	}
	cols := ev.Settings.Columns
	if len(cols) == 0 {
		cols = defaultColumns
	}
	head := make([]string, len(cols))
	for i, c := range cols {
		head[i] = c.Header
	}
	out := [][]string{head}
	for i, a := range list {
		row := make([]string, len(cols))
		for j, c := range cols {
			row[j] = cell(i+1, a, c.Key)
		}
		out = append(out, row)
	}
	return out, nil
}

// columnName turns 0, 1, 26 into A, B, AA.
func columnName(i int) string {
	if i < 26 {
		return string(rune('A' + i))
	}
	return columnName(i/26-1) + columnName(i%26)
}

// writeXLSX writes the smallest workbook spreadsheet programs open: one sheet of inline strings.
func writeXLSX(w io.Writer, table [][]string) error {
	var sheet bytes.Buffer
	sheet.WriteString(`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)
	for i, row := range table {
		fmt.Fprintf(&sheet, `<row r="%d">`, i+1)
		for j, v := range row {
			fmt.Fprintf(&sheet, `<c r="%s%d" t="inlineStr"><is><t xml:space="preserve">`, columnName(j), i+1)
			xml.EscapeText(&sheet, []byte(v))
			sheet.WriteString("</t></is></c>")
		}
		sheet.WriteString("</row>")
	}
	sheet.WriteString("</sheetData></worksheet>")
	const head = `<?xml version="1.0" encoding="UTF-8"?>`
	const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
	z := zip.NewWriter(w)
	for _, f := range [][2]string{
		{"[Content_Types].xml", head + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`},
		{"_rels/.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="` + rel + `/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", head + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="` + rel + `"><sheets><sheet name="Attendance" sheetId="1" r:id="rId1"/></sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="` + rel + `/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`},
		{"xl/worksheets/sheet1.xml", sheet.String()},
	} {
		part, err := z.Create(f[0])
		if err != nil {
			return err
		}
		if _, err := io.WriteString(part, f[1]); err != nil {
			return err
		}
	}
	return z.Close()
}

func (s *Server) handleExport(c *Ctx) (any, error) {
	q := c.R.URL.Query()
	table, err := s.table(c.Event, q.Get("scope"))
	if err != nil {
		return nil, err
	}
	format := q.Get("format")
	if format != "xlsx" {
		format = "csv"
	}
	name := c.Event.Slug + "-" + q.Get("scope") + "." + format
	var buf bytes.Buffer
	if format == "xlsx" {
		// Inline strings are never evaluated, so no formula guard is needed here.
		if err := writeXLSX(&buf, table); err != nil {
			return nil, err
		}
		c.W.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	} else {
		buf.WriteString("\ufeff") // Excel reads UTF-8 only with a byte order mark
		w := csv.NewWriter(&buf)
		for _, row := range table {
			safe := make([]string, len(row))
			for i, v := range row {
				safe[i] = safeCell(v)
			}
			w.Write(safe)
		}
		w.Flush()
		c.W.Header().Set("Content-Type", "text/csv; charset=utf-8")
	}
	if err := c.audit(s.db.W, "export", c.Event.ID, name); err != nil {
		return nil, err
	}
	c.W.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, err = c.W.Write(buf.Bytes())
	return raw, err
}
