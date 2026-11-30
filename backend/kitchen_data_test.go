package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func decode(t *testing.T, raw string) any {
	t.Helper()
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()
	var tree any
	if err := decoder.Decode(&tree); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return tree
}

func errorMessage(t *testing.T, err error) string {
	t.Helper()
	var apiErr *apiError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected apiError, got %v", err)
	}
	return apiErr.message
}

const emptyState = `{"categories":[],"dishes":[],"inventory":[],"history":[],"plans":[],"wishes":[],"activities":[]}`

func TestRejectsIncompleteOrPrivateState(t *testing.T) {
	if err := validateData(decode(t, `{"identity":{}}`)); err == nil {
		t.Fatal("private fields must be rejected")
	}
	if err := validateData(decode(t, emptyState)); err != nil {
		t.Fatalf("empty state should be valid: %v", err)
	}
	if got := errorMessage(t, validateData(decode(t, `{"categories":[],"dishes":[],"inventory":[],"history":[],"plans":[],"wishes":[],"activities":[],"identity":{}}`))); got != "厨房数据格式不完整或包含私人账号字段" {
		t.Fatalf("unexpected message %q", got)
	}
}

func TestValidateImageSignatureAndSize(t *testing.T) {
	if err := validateImage("image/png", []byte("\x89PNG\r\n\x1a\ncontent")); err != nil {
		t.Fatalf("png signature should pass: %v", err)
	}
	if err := validateImage("image/png", []byte("<html>oops</html>")); err == nil {
		t.Fatal("html must be rejected")
	}
	if err := validateImage("text/html", []byte("<html>")); err == nil {
		t.Fatal("unsupported type must be rejected")
	}
	if err := validateImage("image/jpeg", make([]byte, 2<<20+1)); err == nil {
		t.Fatal("oversized image must be rejected")
	}
	if err := validateImage("image/webp", []byte("RIFF")); err == nil {
		t.Fatal("truncated webp must be rejected without panicking")
	}
}

func TestValidateDataRules(t *testing.T) {
	state := func(mutate func(map[string]any)) map[string]any {
		tree := decode(t, `{"categories":["荤菜"],"dishes":[{"id":"d1","name":"番茄炒蛋","category":"荤菜","image":"/assets/dishes/dish-1.png","ingredients":[],"planDates":[],"wantedBy":["owner"],"doneDates":[]}],
			"inventory":[{"id":"s1","name":"葱","quantity":"3根"}],"history":[],
			"plans":[{"id":"p1","title":"周末","type":"travel","status":"done","blocks":[
			  {"id":"blk1","kind":"list","title":"待办","items":[{"id":"t1","title":"买票","owner":"member","done":true}]},
			  {"id":"blk2","kind":"itinerary","title":"行程","days":[{"id":"day1","day":1,"date":"2026-12-05","title":"出发","scenes":[]}]},
			  {"id":"blk3","kind":"notes","title":"笔记","body":"随便写"},
			  {"id":"blk4","kind":"budget","title":"预算","entries":[{"id":"e1","name":"油费","amount":300,"paid":false}]}]}],
			"wishes":[{"id":"w1","title":"看海","wantedBy":[]}],"activities":[{"id":"a1","actor":"owner","kind":"plan","text":"完成"}]}`)
		object := tree.(map[string]any)
		mutate(object)
		return object
	}
	const planBlocks = "plans"
	cases := []struct {
		name    string
		mutate  func(map[string]any)
		message string
	}{
		{"valid snapshot", func(m map[string]any) {}, ""},
		{"plan without blocks (legacy)", func(m map[string]any) { delete(m[planBlocks].([]any)[0].(map[string]any), "blocks") }, ""},
		{"device-local photo", func(m map[string]any) { m["dishes"].([]any)[0].(map[string]any)["image"] = "wxfile://tmp/abc" }, "请先上传菜品照片，不能保存设备本地文件路径"},
		{"missing dish ingredients", func(m map[string]any) { delete(m["dishes"].([]any)[0].(map[string]any), "ingredients") }, "文本列表格式无效"},
		{"missing plan title", func(m map[string]any) { delete(m[planBlocks].([]any)[0].(map[string]any), "title") }, "必要的文本字段缺失"},
		{"blocks not a list", func(m map[string]any) { m[planBlocks].([]any)[0].(map[string]any)["blocks"] = map[string]any{} }, "计划板块必须是列表"},
		{"unknown block kind", func(m map[string]any) {
			m[planBlocks].([]any)[0].(map[string]any)["blocks"].([]any)[0].(map[string]any)["kind"] = "chat"
		}, "计划板块类型无效"},
		{"personal role in list item", func(m map[string]any) {
			m[planBlocks].([]any)[0].(map[string]any)["blocks"].([]any)[0].(map[string]any)["items"].([]any)[0].(map[string]any)["owner"] = "me"
		}, "负责人必须使用厨房成员角色"},
		{"personal role in activity", func(m map[string]any) { m["activities"].([]any)[0].(map[string]any)["actor"] = "partner" }, "负责人必须使用厨房成员角色"},
		{"duplicate nested ids", func(m map[string]any) {
			block := m[planBlocks].([]any)[0].(map[string]any)["blocks"].([]any)[0].(map[string]any)
			block["items"] = append(block["items"].([]any), block["items"].([]any)[0])
		}, "条目编号重复"},
		{"empty nested id", func(m map[string]any) {
			m[planBlocks].([]any)[0].(map[string]any)["blocks"].([]any)[0].(map[string]any)["items"].([]any)[0].(map[string]any)["id"] = ""
		}, "条目编号无效"},
		{"duplicate block ids", func(m map[string]any) {
			plan := m[planBlocks].([]any)[0].(map[string]any)
			plan["blocks"] = append(plan["blocks"].([]any), plan["blocks"].([]any)[0])
		}, "条目编号重复"},
		{"duplicate top-level ids", func(m map[string]any) { m["wishes"] = append(m["wishes"].([]any), m["wishes"].([]any)[0]) }, "条目编号重复"},
		{"prototype key", func(m map[string]any) { m["wishes"].([]any)[0].(map[string]any)["constructor"] = "x" }, "字段名称无效"},
		{"category not a string", func(m map[string]any) { m["categories"] = []any{1} }, "条目编号或分类无效"},
		{"collection not a list", func(m map[string]any) { m["history"] = map[string]any{} }, "业务集合必须是列表"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := validateData(state(tc.mutate))
			if tc.message == "" {
				if err != nil {
					t.Fatalf("expected valid, got %v", err)
				}
				return
			}
			if err == nil || errorMessage(t, err) != tc.message {
				t.Fatalf("expected %q, got %v", tc.message, err)
			}
		})
	}
}

func TestLoadMigrationsMatchSqlxLayout(t *testing.T) {
	migrations, err := loadMigrations()
	if err != nil {
		t.Fatal(err)
	}
	if len(migrations) != 7 || migrations[0].version != 1 || migrations[6].version != 7 || migrations[6].description != "kitchen_data" {
		t.Fatalf("unexpected migrations: %+v", migrations)
	}
	if len(checksum(migrations[0].sql)) != 48 {
		t.Fatal("SQLx uses SHA-384 checksums (48 bytes)")
	}
}

func TestDecodeStrictMirrorsAxumRejections(t *testing.T) {
	var body struct {
		ExpectedRevision int64           `json:"expectedRevision"`
		Data             json.RawMessage `json:"data"`
	}
	request := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(`{"expectedRevision":0,"data":{},"extra":1}`))
	err := decodeStrict(httptest.NewRecorder(), request, defaultBodyLimit, &body)
	var apiErr *apiError
	if !errors.As(err, &apiErr) || apiErr.status != http.StatusUnprocessableEntity {
		t.Fatalf("unknown field should be 422, got %v", err)
	}
	request = httptest.NewRequest(http.MethodPut, "/", strings.NewReader(`{`))
	err = decodeStrict(httptest.NewRecorder(), request, defaultBodyLimit, &body)
	if !errors.As(err, &apiErr) || apiErr.status != http.StatusBadRequest {
		t.Fatalf("malformed JSON should be 400, got %v", err)
	}
	request = httptest.NewRequest(http.MethodPut, "/", strings.NewReader(`{"expectedRevision":0,"data":{}}`))
	if err := decodeStrict(httptest.NewRecorder(), request, defaultBodyLimit, &body); err != nil || body.ExpectedRevision != 0 || string(body.Data) != "{}" {
		t.Fatalf("valid body should decode, got %v / %+v", err, body)
	}
}

func TestSanitizeErrorDropsQuery(t *testing.T) {
	_, err := http.Get("http://127.0.0.1:1/jscode2session?appid=a&secret=TOPSECRET&js_code=c")
	if err == nil {
		t.Fatal("expected a connection error")
	}
	text := sanitizeError(err).Error()
	if strings.Contains(text, "TOPSECRET") || !strings.Contains(text, "/jscode2session") {
		t.Fatalf("secret leaked or path lost: %s", text)
	}
}

func TestScopedDataTokens(t *testing.T) {
	a := &app{jwtSecret: []byte("test-secret")}
	owner := uuid.New()
	full, err := signToken(a.jwtSecret, owner, time.Hour, "")
	if err != nil {
		t.Fatal(err)
	}
	scoped, err := signToken(a.jwtSecret, owner, time.Hour, tokenScopeData)
	if err != nil {
		t.Fatal(err)
	}
	weird, _ := signToken(a.jwtSecret, owner, time.Hour, "admin")
	with := func(token string) *http.Request {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		return r
	}
	if who, err := a.authenticateData(with(scoped)); err != nil || who.userID != owner || who.scope != tokenScopeData {
		t.Fatalf("scoped token must pass data auth: %v %+v", err, who)
	}
	if who, err := a.authenticateData(with(full)); err != nil || who.scope != "" {
		t.Fatalf("account token must pass data auth: %v %+v", err, who)
	}
	if _, err := a.authenticateData(with(weird)); err == nil || err.(*apiError).status != http.StatusUnauthorized {
		t.Fatalf("unknown scope must be rejected, got %v", err)
	}
	if err := mintTokenCommand([]string{"-user", "not-a-uuid"}); err == nil {
		t.Fatal("mint must reject invalid user ids")
	}
	if err := mintTokenCommand([]string{"-user", owner.String(), "-scope", "admin"}); err == nil {
		t.Fatal("mint must reject unknown scopes")
	}
	// Account-level routes refuse scoped tokens: agents never touch profiles or kitchen settings.
	if _, err := a.authenticate(with(scoped)); err == nil || err.(*apiError).status != http.StatusForbidden {
		t.Fatalf("scoped token must be refused on account routes, got %v", err)
	}
	if id, err := a.authenticate(with(full)); err != nil || id != owner {
		t.Fatalf("account token must pass account auth: %v", err)
	}
}
