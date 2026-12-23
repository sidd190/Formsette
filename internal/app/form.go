package app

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
