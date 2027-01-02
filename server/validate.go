package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// The app decides what rows mean. This makes sure that each one has the shape
// every device expects, so a faulty client can't break the others.

type check func(v any) bool

func text(max int) check {
	return func(v any) bool {
		s, ok := v.(string)
		return ok && utf8.RuneCountInString(s) <= max
	}
}
func oneOf(options ...string) check {
	return func(v any) bool {
		s, ok := v.(string)
		return ok && slices.Contains(options, s)
	}
}
func number(min, max float64) check {
	return func(v any) bool {
		n, ok := v.(float64)
		return ok && n >= min && n <= max
	}
}
func whole(min, max float64) check {
	within := number(min, max)
	return func(v any) bool { return within(v) && v.(float64) == math.Trunc(v.(float64)) }
}
func nullable(c check) check { return func(v any) bool { return v == nil || c(v) } }
func list(max int, c check) check {
	return func(v any) bool {
		items, ok := v.([]any)
		return ok && len(items) <= max && !slices.ContainsFunc(items, func(item any) bool { return !c(item) })
	}
}

// object also removes fields nobody knows, as validate does.
func object(fields map[string]check) check {
	return func(v any) bool {
		o, ok := v.(map[string]any)
		maps.DeleteFunc(o, func(field string, _ any) bool { return fields[field] == nil })
		return ok && badField(o, fields) == ""
	}
}
func matching(pattern string) check {
	re := regexp.MustCompile(pattern)
	return func(v any) bool {
		s, ok := v.(string)
		return ok && re.MatchString(s)
	}
}
func startsWith(prefix string, c check) check {
	return func(v any) bool { return v == "" || c(v) && strings.HasPrefix(v.(string), prefix) }
}
func boolean(v any) bool { _, ok := v.(bool); return ok }
func moment(v any) bool {
	s, ok := v.(string)
	_, err := time.Parse(time.RFC3339, s)
	return ok && err == nil
}
func date(v any) bool {
	s, ok := v.(string)
	_, err := time.Parse(time.DateOnly, s)
	return ok && err == nil
}

var (
	name     = text(500)
	note     = text(50_000)
	id       = matching(`^[0-9A-Za-z:-]{1,120}$`)
	clock    = matching(`^([01]\d|2[0-3]):[0-5]\d$`)
	amount   = number(-1e12, 1e12)
	kind     = oneOf("duration", "distance", "reps", "weight", "quantity", "number", "journal")
	unit     = text(100)
	optional = map[string]bool{"activities.remindBefore": true, "activities.jumaat": true, "meals.calories": true}
)

var entity = map[string]check{"id": id, "createdAt": moment, "updatedAt": moment, "deletedAt": nullable(moment)}

var tables = map[string]map[string]check{
	"categories": {"name": name},
	"activities": {
		"name": name, "categoryId": id, "archived": boolean, "remindBefore": nullable(whole(0, 1440)), "jumaat": nullable(boolean),
		"measures": list(50, object(map[string]check{"id": id, "kind": kind, "unit": unit})),
	},
	"schedules": {
		"activityId": id, "kind": oneOf("none", "daily", "weekdays", "weekly-target"), "days": list(7, whole(1, 7)),
		"target": number(0, 1000), "time": nullable(clock), "windowMinutes": number(0, 10_000),
		"startsOn": date, "endsOn": nullable(date),
	},
	"records": {
		"activityId": id, "date": date, "at": moment, "timezone": text(100), "tagIds": list(200, id), "note": note,
		"values": list(50, object(map[string]check{"measureId": id, "kind": kind, "unit": unit, "value": amount})),
	},
	"statuses":    {"activityId": id, "date": date, "status": oneOf("missed", "skipped")},
	"tags":        {"label": name, "kind": oneOf("well", "improve"), "categoryId": nullable(id)},
	"reflections": {"date": date, "text": note},
	"goals": {
		"title": name, "kind": oneOf("latest", "best", "total", "milestone", "habit"), "measure": nullable(kind),
		"unit": unit, "target": amount, "baseline": nullable(amount), "startsOn": date, "endsOn": nullable(date),
	},
	"goalActivities": {"goalId": id, "activityId": id},
	"goalSteps":      {"goalId": id, "title": name, "date": date},
	"events":         {"title": name, "date": date, "repeats": oneOf("none", "yearly", "hijri-yearly"), "note": note},
	"hijriStarts":    {"month": matching(`^\d{4}-\d{2}$`), "startsOn": date},
	"fasts": {
		"date": date, "label": name, "status": oneOf("completed", "broken"), "note": note,
		"type": oneOf("ramadan", "qada", "arafah", "tasua", "asyura", "ayyamul-bidh", "syawal", "monday-thursday", "voluntary", "other"),
	},
	"wishes": {
		"title": name, "description": note, "link": startsWith("http", text(4000)),
		"image": startsWith("data:image/jpeg;base64,", text(maxRow)), "category": name,
		"priority": oneOf("low", "medium", "high"), "status": oneOf("considering", "planned", "purchased", "cancelled"),
		"estimatedCost": nullable(amount), "actualCost": nullable(amount), "purchasedOn": nullable(date),
	},
	"wishYears":   {"itemId": id, "year": whole(1900, 3000)},
	"meals":       {"date": date, "time": nullable(clock), "text": name, "calories": nullable(whole(0, 20_000))},
	"preferences": {"calorieTarget": nullable(whole(1, 20_000))},
}

func badField(row map[string]any, fields map[string]check) string {
	for field, ok := range fields {
		if v, present := row[field]; !present || !ok(v) {
			return field
		}
	}
	return ""
}

// validate checks a row and returns it as it should be stored: without fields
// nobody knows. Those could hold numbers such as 1e300, which the database writes
// out in full, so that a small row comes back 50 times larger.
func validate(table, rowID string, raw json.RawMessage) (string, error) {
	fields, known := tables[table]
	if !known {
		return "", fmt.Errorf("unknown table %q", table)
	}
	var given map[string]json.RawMessage
	if err := json.Unmarshal(raw, &given); err != nil {
		return "", err
	}
	row := map[string]any{}
	for field, value := range given {
		if entity[field] == nil && fields[field] == nil {
			continue
		}
		var v any
		if err := json.Unmarshal(value, &v); err != nil {
			return "", err
		}
		row[field] = v
	}
	if row["id"] != rowID {
		return "", fmt.Errorf("id does not match")
	}
	if field := badField(row, entity); field != "" {
		return "", fmt.Errorf("bad %s", field)
	}
	for field, ok := range fields {
		v, present := row[field]
		if !present && optional[table+"."+field] {
			continue
		}
		if !present || !ok(v) {
			return "", fmt.Errorf("bad %s", field)
		}
	}
	// Decoding has replaced broken characters, such as half an emoji, which
	// PostgreSQL would refuse. It can't store null characters either.
	clean, err := json.Marshal(row)
	if err == nil && strings.Contains(string(clean), `\u0000`) {
		err = fmt.Errorf("null character")
	}
	return string(clean), err
}
