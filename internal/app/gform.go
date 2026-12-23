package app

import (
	"encoding/json"
	"fmt"
)

// The shape of a Google Forms API "forms.get" response, only the parts we read.
type gForm struct {
	Items []struct {
		Title       string    `json:"title"`
		Description string    `json:"description"`
		PageBreak   *struct{} `json:"pageBreakItem"`
		Question    *struct {
			Question struct {
				Required bool `json:"required"`
				Text     *struct {
					Paragraph bool `json:"paragraph"`
				} `json:"textQuestion"`
				Choice *struct {
					Type    string `json:"type"`
					Options []struct {
						Value string `json:"value"`
					} `json:"options"`
				} `json:"choiceQuestion"`
				Scale *struct {
					Low  float64 `json:"low"`
					High float64 `json:"high"`
				} `json:"scaleQuestion"`
				Date *struct{} `json:"dateQuestion"`
				Time *struct{} `json:"timeQuestion"`
				File *struct{} `json:"fileUploadQuestion"`
			} `json:"question"`
		} `json:"questionItem"`
	} `json:"items"`
}

// importGoogleForm converts questions; grids and media items are reported as skipped.
func importGoogleForm(in map[string]any) (map[string]any, error) {
	b, _ := json.Marshal(in)
	var g gForm
	if err := json.Unmarshal(b, &g); err != nil || len(g.Items) == 0 {
		return nil, fail(400, "This is not a Google Forms API export (no items found)")
	}
	f := Form{Sections: []Section{{ID: "s1", Fields: []Field{}}}}
	skipped := []string{}
	n := 0
	for _, it := range g.Items {
		if it.PageBreak != nil {
			f.Sections = append(f.Sections, Section{ID: fmt.Sprintf("s%d", len(f.Sections)+1), Title: it.Title, Description: it.Description, Fields: []Field{}})
			continue
		}
		if it.Question == nil {
			skipped = append(skipped, it.Title)
			continue
		}
		q := it.Question.Question
		n++
		fd := Field{ID: fmt.Sprintf("q%d", n), Label: it.Title, Help: it.Description, Required: q.Required}
		switch {
		case q.Text != nil:
			fd.Type = "short"
			if q.Text.Paragraph {
				fd.Type = "long"
			}
		case q.Choice != nil:
			fd.Type = map[string]string{"RADIO": "choice", "CHECKBOX": "multi", "DROP_DOWN": "dropdown"}[q.Choice.Type]
			for _, o := range q.Choice.Options {
				if o.Value != "" { // the "Other" option has no value
					fd.Options = append(fd.Options, o.Value)
				}
			}
		case q.Scale != nil:
			fd.Type, fd.Min, fd.Max = "scale", &q.Scale.Low, &q.Scale.High
		case q.Date != nil:
			fd.Type = "date"
		case q.Time != nil:
			fd.Type = "time"
		case q.File != nil:
			fd.Type = "file"
		}
		if fd.Type == "" {
			skipped = append(skipped, it.Title)
			continue
		}
		last := &f.Sections[len(f.Sections)-1]
		last.Fields = append(last.Fields, fd)
	}
	if err := f.check(false); err != nil {
		return nil, err
	}
	return map[string]any{"form": f, "skipped": skipped}, nil
}
