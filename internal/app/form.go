package app

import (
	"fmt"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const requiredMsg = "This is required"

type Cond struct {
	Field string `json:"field"`
	Op    string `json:"op"` // eq, neq, has, filled
	Value string `json:"value,omitempty"`
}

type Field struct {
	ID          string   `json:"id"`
	Type        string   `json:"type"`
	Label       string   `json:"label"`
	Help        string   `json:"help,omitempty"`
	Required    bool     `json:"required,omitempty"`
	Identifying bool     `json:"identifying,omitempty"` // hidden from blind reviewers
	Options     []string `json:"options,omitempty"`
	Min         *float64 `json:"min,omitempty"`
	Max         *float64 `json:"max,omitempty"`
	Pattern     string   `json:"pattern,omitempty"`
	ShowIf      *Cond    `json:"showIf,omitempty"`
}

type Section struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	Description string  `json:"description,omitempty"`
	ShowIf      *Cond   `json:"showIf,omitempty"`
	Fields      []Field `json:"fields"`
}

type Form struct {
	Sections []Section `json:"sections"`
}

var fieldTypes = []string{"short", "long", "number", "choice", "multi", "dropdown", "date", "time", "url", "file", "scale", "consent"}

var idRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,40}$`)

// check validates a form. Drafts may be half-written; publish demands labels and options.
func (f *Form) check(publish bool) error {
	if f.Sections == nil {
		f.Sections = []Section{}
	}
	seen := map[string]bool{}
	n := 0
	cond := func(c *Cond) error {
		if c == nil {
			return nil
		}
		if !slices.Contains([]string{"eq", "neq", "has", "filled"}, c.Op) || (publish && !seen[c.Field]) {
			return fail(400, "A condition must point at an earlier question")
		}
		return nil
	}
	for i := range f.Sections {
		s := &f.Sections[i]
		if !idRe.MatchString(s.ID) || len(s.Title) > 200 || len(s.Description) > 2000 {
			return fail(400, "A section is malformed or too long")
		}
		if err := cond(s.ShowIf); err != nil {
			return err
		}
		if s.Fields == nil {
			s.Fields = []Field{}
		}
		for _, q := range s.Fields {
			n++
			if !idRe.MatchString(q.ID) || seen[q.ID] || !slices.Contains(fieldTypes, q.Type) {
				return fail(400, "A question has a bad or repeated id or type")
			}
			if len(q.Label) > 500 || len(q.Help) > 2000 || len(q.Options) > 200 || len(q.Pattern) > 200 {
				return fail(400, "A question is too long")
			}
			if publish && strings.TrimSpace(q.Label) == "" {
				return fail(400, "Every question needs a label")
			}
			if publish && (q.Type == "choice" || q.Type == "multi" || q.Type == "dropdown") && len(q.Options) == 0 {
				return fail(400, "\""+q.Label+"\" needs at least one option")
			}
			if q.Pattern != "" {
				if _, err := regexp.Compile(q.Pattern); err != nil {
					return fail(400, "\""+q.Label+"\" has a pattern that is not a valid expression")
				}
			}
			if err := cond(q.ShowIf); err != nil {
				return err
			}
			seen[q.ID] = true
		}
	}
	if n > 100 || len(f.Sections) > 30 {
		return fail(400, "A form can have 100 questions in 30 sections")
	}
	return nil
}

func values(v any) []string {
	switch t := v.(type) {
	case string:
		if t = strings.TrimSpace(t); t != "" {
			return []string{t}
		}
	case float64:
		return []string{strconv.FormatFloat(t, 'f', -1, 64)}
	case bool:
		if t {
			return []string{"yes"}
		}
	case []any:
		var out []string
		for _, e := range t {
			out = append(out, values(e)...)
		}
		return out
	}
	return nil
}

func (c *Cond) holds(answers map[string]any) bool {
	if c == nil {
		return true
	}
	v := values(answers[c.Field])
	switch c.Op {
	case "filled":
		return len(v) > 0
	case "neq":
		return !slices.Contains(v, c.Value)
	default: // eq and has
		return slices.Contains(v, c.Value)
	}
}

// Validate keeps only answers to visible questions and reports problems per question.
// files names the questions that arrived with an upload.
func (f Form) Validate(in map[string]any, files map[string]string) (map[string]any, map[string]string) {
	out, bad := map[string]any{}, map[string]string{}
	for _, s := range f.Sections {
		if !s.ShowIf.holds(out) {
			continue
		}
		for _, q := range s.Fields {
			if !q.ShowIf.holds(out) {
				continue
			}
			var v []string
			if q.Type == "file" {
				if name := files[q.ID]; name != "" {
					v = []string{name}
				}
			} else {
				v = values(in[q.ID])
			}
			if len(v) == 0 {
				if q.Required {
					bad[q.ID] = requiredMsg
				}
				continue
			}
			if msg := q.problem(v); msg != "" {
				bad[q.ID] = msg
				continue
			}
			if q.Type == "multi" {
				out[q.ID] = v
			} else {
				out[q.ID] = v[0]
			}
		}
	}
	return out, bad
}

func (q Field) problem(v []string) string {
	if q.Type != "multi" && len(v) > 1 {
		return "Choose one"
	}
	x := v[0]
	limit := 500
	if q.Type == "long" {
		limit = 5000
	}
	if len(x) > limit {
		return "Too long"
	}
	switch q.Type {
	case "choice", "multi", "dropdown":
		for _, o := range v {
			if !slices.Contains(q.Options, o) {
				return "Not one of the options"
			}
		}
		if q.Type == "multi" && q.Max != nil && len(v) > int(*q.Max) {
			return fmt.Sprintf("Choose at most %d", int(*q.Max))
		}
		if q.Type == "multi" && q.Min != nil && len(v) < int(*q.Min) {
			return fmt.Sprintf("Choose at least %d", int(*q.Min))
		}
	case "number", "scale":
		n, err := strconv.ParseFloat(x, 64)
		if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
			return "Enter a number"
		}
		lo, hi := q.Min, q.Max
		if q.Type == "scale" {
			one, five := 1.0, 5.0
			if lo == nil {
				lo = &one
			}
			if hi == nil {
				hi = &five
			}
		}
		if lo != nil && n < *lo {
			return fmt.Sprintf("Must be at least %g", *lo)
		}
		if hi != nil && n > *hi {
			return fmt.Sprintf("Must be at most %g", *hi)
		}
	case "date":
		if _, err := time.Parse("2006-01-02", x); err != nil {
			return "Enter a date"
		}
	case "time":
		if _, err := time.Parse("15:04", x); err != nil {
			return "Enter a time"
		}
	case "url":
		u, err := url.Parse(x)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return "Enter a full link starting with https://"
		}
	case "short", "long":
		if q.Min != nil && len([]rune(x)) < int(*q.Min) {
			return fmt.Sprintf("Write at least %d characters", int(*q.Min))
		}
		if q.Max != nil && len([]rune(x)) > int(*q.Max) {
			return fmt.Sprintf("Keep it under %d characters", int(*q.Max))
		}
		if q.Pattern != "" {
			if re, err := regexp.Compile("^(?:" + q.Pattern + ")$"); err == nil && !re.MatchString(x) {
				return "Does not match the expected format"
			}
		}
	}
	return ""
}
