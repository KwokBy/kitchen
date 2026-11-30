package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"math"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var dataKeys = [...]string{"categories", "dishes", "inventory", "history", "plans", "wishes", "activities"}

// invalid is the shared 400 for snapshot validation failures.
func invalid(message string) error { return badRequest(message) }

// field mirrors serde_json's Value["key"]: nil when the parent is not an object or the key is absent.
func field(value any, key string) any {
	if object, ok := value.(map[string]any); ok {
		return object[key]
	}
	return nil
}

func requiredText(value any, key string) error {
	text, ok := field(value, key).(string)
	if !ok || strings.TrimSpace(text) == "" {
		return invalid("必要的文本字段缺失")
	}
	return nil
}

func stringList(value any) error {
	items, ok := value.([]any)
	if !ok {
		return invalid("文本列表格式无效")
	}
	for _, item := range items {
		if _, isText := item.(string); !isText {
			return invalid("文本列表格式无效")
		}
	}
	return nil
}

// validateTree walks the whole snapshot: dangerous keys, role fields, nested ids and depth limits.
func validateTree(value any, depth int) error {
	if depth > 20 {
		return invalid("数据嵌套过深")
	}
	switch node := value.(type) {
	case map[string]any:
		for key, child := range node {
			if key == "__proto__" || key == "prototype" || key == "constructor" {
				return invalid("字段名称无效")
			}
			if key == "owner" || key == "actor" {
				role, ok := child.(string)
				if !ok || (role != "owner" && role != "member") {
					return invalid("负责人必须使用厨房成员角色")
				}
			}
			if key == "wantedBy" {
				items, ok := child.([]any)
				if !ok {
					return invalid("想吃成员格式无效")
				}
				for _, item := range items {
					role, isText := item.(string)
					if !isText || (role != "owner" && role != "member") {
						return invalid("想吃成员格式无效")
					}
				}
			}
			if err := validateTree(child, depth+1); err != nil {
				return err
			}
		}
	case []any:
		seen := map[string]bool{}
		for _, item := range node {
			if object, isObject := item.(map[string]any); isObject {
				if raw, present := object["id"]; present {
					id, isText := raw.(string)
					if !isText || id == "" {
						return invalid("条目编号无效")
					}
					if seen[id] {
						return invalid("条目编号重复")
					}
					seen[id] = true
				}
			}
			if err := validateTree(item, depth+1); err != nil {
				return err
			}
		}
	case string:
		if len(node) > 100_000 {
			return invalid("单项文本过长")
		}
	}
	return nil
}

// validateData ports the original rules one-to-one so the client's merge logic can trust the stored snapshot.
func validateData(data any) error {
	object, ok := data.(map[string]any)
	if !ok {
		return invalid("厨房数据格式无效")
	}
	if len(object) != len(dataKeys) {
		return invalid("厨房数据格式不完整或包含私人账号字段")
	}
	for _, key := range dataKeys {
		if _, present := object[key]; !present {
			return invalid("厨房数据格式不完整或包含私人账号字段")
		}
	}
	for _, key := range dataKeys {
		items, isList := object[key].([]any)
		if !isList {
			return invalid("业务集合必须是列表")
		}
		if len(items) > 10000 {
			return invalid("单个集合不能超过一万条")
		}
		seen := map[string]bool{}
		for _, item := range items {
			var id string
			var isText bool
			if key == "categories" {
				id, isText = item.(string)
			} else {
				id, isText = field(item, "id").(string)
			}
			if !isText || id == "" || len(id) > 256 {
				return invalid("条目编号或分类无效")
			}
			if seen[id] {
				return invalid("条目编号重复")
			}
			seen[id] = true
			if _, isObject := item.(map[string]any); key != "categories" && !isObject {
				return invalid("条目格式无效")
			}
		}
	}
	// Items in the top-level collections are guaranteed objects by the loop above; nested entries are not.
	for _, raw := range object["dishes"].([]any) {
		dish := raw.(map[string]any)
		if name, isText := dish["name"].(string); !isText || strings.TrimSpace(name) == "" {
			return invalid("菜名不能为空")
		}
		for _, key := range [...]string{"ingredients", "planDates", "wantedBy"} {
			if err := stringList(dish[key]); err != nil {
				return err
			}
		}
		if value, present := dish["doneDates"]; present {
			if err := stringList(value); err != nil {
				return err
			}
		}
		if err := requiredText(dish, "category"); err != nil {
			return err
		}
		image, isText := dish["image"].(string)
		if !isText {
			return invalid("菜品图片格式无效")
		}
		if !strings.HasPrefix(image, "/assets/") && !strings.HasPrefix(image, "/v1/kitchen-media/") && !strings.HasPrefix(image, "https://") {
			return invalid("请先上传菜品照片，不能保存设备本地文件路径")
		}
	}
	for _, raw := range object["plans"].([]any) {
		plan := raw.(map[string]any)
		for _, key := range [...]string{"todos", "checklist", "bookings", "itinerary", "forms"} {
			if _, isList := plan[key].([]any); !isList {
				return invalid("计划字段不完整")
			}
		}
		for _, key := range [...]string{"title", "type", "status"} {
			if err := requiredText(plan, key); err != nil {
				return err
			}
		}
		entries, isList := field(field(plan, "budget"), "entries").([]any)
		if !isList {
			return invalid("预算字段不完整")
		}
		for _, raw := range entries {
			if err := requiredText(raw, "name"); err != nil {
				return err
			}
			number, isNumber := field(raw, "amount").(json.Number)
			amount, err := number.Float64()
			if !isNumber || err != nil || math.IsInf(amount, 0) || math.IsNaN(amount) || amount < 0 {
				return invalid("预算金额无效")
			}
			if _, isBool := field(raw, "paid").(bool); !isBool {
				return invalid("预算支付状态无效")
			}
		}
		for _, raw := range plan["forms"].([]any) {
			if err := requiredText(raw, "title"); err != nil {
				return err
			}
			questions, isList := field(raw, "questions").([]any)
			if !isList {
				return invalid("问卷问题格式无效")
			}
			for _, raw := range questions {
				if err := requiredText(raw, "label"); err != nil {
					return err
				}
				if _, isText := field(raw, "answer").(string); !isText {
					return invalid("问卷答案格式无效")
				}
				switch field(raw, "type") {
				case "choice":
					if err := stringList(field(raw, "options")); err != nil {
						return err
					}
				case "text":
				default:
					return invalid("问题类型无效")
				}
			}
		}
		for _, raw := range plan["itinerary"].([]any) {
			if err := requiredText(raw, "title"); err != nil {
				return err
			}
			if err := stringList(field(raw, "scenes")); err != nil {
				return err
			}
			number, isNumber := field(raw, "day").(json.Number)
			day, err := number.Int64()
			if !isNumber || err != nil || day < 0 {
				return invalid("行程天数无效")
			}
		}
	}
	for _, raw := range object["wishes"].([]any) {
		if err := requiredText(raw, "title"); err != nil {
			return err
		}
		if err := stringList(field(raw, "wantedBy")); err != nil {
			return err
		}
	}
	for _, raw := range object["inventory"].([]any) {
		if err := requiredText(raw, "name"); err != nil {
			return err
		}
		if err := requiredText(raw, "quantity"); err != nil {
			return err
		}
	}
	return validateTree(data, 0)
}

func (a *app) requireMember(r *http.Request, userID, kitchenID uuid.UUID) error {
	var member bool
	err := a.pool.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM kitchen_members WHERE kitchen_id = $1 AND user_id = $2)", kitchenID, userID).Scan(&member)
	if err != nil {
		return internal(err)
	}
	if !member {
		return forbidden("你不是这个厨房的成员")
	}
	return nil
}

type dataResponse struct {
	KitchenID uuid.UUID       `json:"kitchenId"`
	Revision  int64           `json:"revision"`
	Data      json.RawMessage `json:"data"`
}

func (a *app) getData(w http.ResponseWriter, r *http.Request) {
	who, err := a.authenticateData(r)
	if err != nil {
		writeError(w, err)
		return
	}
	kitchenID, err := pathUUID(r, "kitchen_id")
	if err != nil {
		writeError(w, err)
		return
	}
	if err := a.requireMember(r, who.userID, kitchenID); err != nil {
		writeError(w, err)
		return
	}
	var revision int64
	var data []byte
	err = a.pool.QueryRow(r.Context(), "SELECT revision, data FROM kitchen_data WHERE kitchen_id = $1", kitchenID).Scan(&revision, &data)
	if err != nil && err != pgx.ErrNoRows {
		writeError(w, internal(err))
		return
	}
	writeJSON(w, http.StatusOK, dataResponse{KitchenID: kitchenID, Revision: revision, Data: json.RawMessage(data)})
}

type saveDataRequest struct {
	ExpectedRevision int64           `json:"expectedRevision"`
	Data             json.RawMessage `json:"data"`
}

func (a *app) putData(w http.ResponseWriter, r *http.Request) {
	who, err := a.authenticateData(r)
	if err != nil {
		writeError(w, err)
		return
	}
	kitchenID, err := pathUUID(r, "kitchen_id")
	if err != nil {
		writeError(w, err)
		return
	}
	var body saveDataRequest
	if err := decodeStrict(w, r, defaultBodyLimit, &body); err != nil {
		writeError(w, err)
		return
	}
	if err := a.requireMember(r, who.userID, kitchenID); err != nil {
		writeError(w, err)
		return
	}
	if body.ExpectedRevision < 0 {
		writeError(w, badRequest("数据版本无效"))
		return
	}
	// Decode with json.Number so integers stay integers, like serde_json.
	var tree any
	decoder := json.NewDecoder(bytes.NewReader(body.Data))
	decoder.UseNumber()
	if err := decoder.Decode(&tree); err != nil {
		writeError(w, badRequest("厨房数据格式无效"))
		return
	}
	if err := validateData(tree); err != nil {
		writeError(w, err)
		return
	}
	// Validate ownership of media references as well as ownership of the state row.
	for _, raw := range tree.(map[string]any)["dishes"].([]any) {
		image, _ := raw.(map[string]any)["image"].(string)
		if !strings.HasPrefix(image, "/v1/kitchen-media/") {
			continue
		}
		id, err := uuid.Parse(strings.TrimPrefix(image, "/v1/kitchen-media/"))
		if err != nil {
			writeError(w, badRequest("图片编号无效"))
			return
		}
		var exists bool
		err = a.pool.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM kitchen_media WHERE id = $1 AND kitchen_id = $2)", id, kitchenID).Scan(&exists)
		if err != nil {
			writeError(w, internal(err))
			return
		}
		if !exists {
			writeError(w, badRequest("菜品图片不属于当前厨房"))
			return
		}
	}
	tx, err := a.pool.Begin(r.Context())
	if err != nil {
		writeError(w, internal(err))
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), "INSERT INTO kitchen_data (kitchen_id) VALUES ($1) ON CONFLICT DO NOTHING", kitchenID); err != nil {
		writeError(w, internal(err))
		return
	}
	var revision int64
	err = tx.QueryRow(r.Context(), `UPDATE kitchen_data SET data = $2, revision = revision + 1, updated_by = $3, updated_at = now()
		WHERE kitchen_id = $1 AND revision = $4 RETURNING revision`, kitchenID, []byte(body.Data), who.userID, body.ExpectedRevision).Scan(&revision)
	if err == pgx.ErrNoRows {
		writeError(w, conflict("厨房数据已更新，请合并后重试"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, internal(err))
		return
	}
	writeJSON(w, http.StatusOK, dataResponse{KitchenID: kitchenID, Revision: revision, Data: body.Data})
}

const mediaBodyLimit = 3 << 20

type uploadMediaRequest struct {
	ContentType string `json:"contentType"`
	Data        string `json:"data"`
}

func (a *app) uploadMedia(w http.ResponseWriter, r *http.Request) {
	who, err := a.authenticateData(r)
	if err != nil {
		writeError(w, err)
		return
	}
	kitchenID, err := pathUUID(r, "kitchen_id")
	if err != nil {
		writeError(w, err)
		return
	}
	var body uploadMediaRequest
	if err := decodeStrict(w, r, mediaBodyLimit, &body); err != nil {
		writeError(w, err)
		return
	}
	if err := a.requireMember(r, who.userID, kitchenID); err != nil {
		writeError(w, err)
		return
	}
	content, err := base64.StdEncoding.DecodeString(body.Data)
	if err != nil {
		writeError(w, badRequest("图片编码无效"))
		return
	}
	if err := validateImage(body.ContentType, content); err != nil {
		writeError(w, err)
		return
	}
	id := uuid.New()
	if _, err := a.pool.Exec(r.Context(), "INSERT INTO kitchen_media (id, kitchen_id, uploaded_by, content_type, content) VALUES ($1, $2, $3, $4, $5)",
		id, kitchenID, who.userID, body.ContentType, content); err != nil {
		writeError(w, internal(err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"path": "/v1/kitchen-media/" + id.String()})
}

func validateImage(contentType string, content []byte) error {
	if len(content) == 0 || len(content) > 2<<20 {
		return invalid("图片不能超过 2MB")
	}
	matches := false
	switch contentType {
	case "image/png":
		matches = bytes.HasPrefix(content, []byte("\x89PNG\r\n\x1a\n"))
	case "image/jpeg":
		matches = bytes.HasPrefix(content, []byte{0xff, 0xd8, 0xff})
	case "image/webp":
		matches = bytes.HasPrefix(content, []byte("RIFF")) && len(content) >= 12 && bytes.Equal(content[8:12], []byte("WEBP"))
	}
	if !matches {
		return invalid("只支持 PNG、JPEG 或 WebP 图片")
	}
	return nil
}

func (a *app) getMedia(w http.ResponseWriter, r *http.Request) {
	who, err := a.authenticateData(r)
	if err != nil {
		writeError(w, err)
		return
	}
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, err)
		return
	}
	var content []byte
	var contentType string
	err = a.pool.QueryRow(r.Context(), `SELECT m.content, m.content_type FROM kitchen_media m
		JOIN kitchen_members km ON km.kitchen_id = m.kitchen_id AND km.user_id = $2 WHERE m.id = $1`, id, who.userID).Scan(&content, &contentType)
	if err == pgx.ErrNoRows {
		writeError(w, notFound("图片不存在或无权访问"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content)
}
