package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type notificationView struct {
	ID             uuid.UUID `json:"id"`
	Kind           string    `json:"kind"`
	Date           *string   `json:"date"`
	DishNames      []string  `json:"dishNames"`
	SenderNickname string    `json:"senderNickname"`
	IsRead         bool      `json:"isRead"`
	PushSent       bool      `json:"pushSent"`
	CreatedAt      time.Time `json:"createdAt"`
}

type notificationRow struct {
	id             uuid.UUID
	kind           string
	planDate       pgtype.Date
	dishNames      []string
	senderNickname string
	readAt         pgtype.Timestamptz
	createdAt      time.Time
}

func scanNotification(row pgx.Row) (notificationRow, error) {
	var n notificationRow
	err := row.Scan(&n.id, &n.kind, &n.planDate, &n.dishNames, &n.senderNickname, &n.readAt, &n.createdAt)
	if err != nil {
		return n, err
	}
	if n.dishNames == nil {
		n.dishNames = []string{}
	}
	return n, nil
}

func (n notificationRow) view(pushSent bool) notificationView {
	view := notificationView{
		ID: n.id, Kind: n.kind, DishNames: n.dishNames, SenderNickname: n.senderNickname,
		IsRead: n.readAt.Valid, PushSent: pushSent, CreatedAt: n.createdAt,
	}
	if n.planDate.Valid {
		date := n.planDate.Time.Format("2006-01-02")
		view.Date = &date
	}
	return view
}

func (a *app) listNotifications(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	rows, err := a.pool.Query(r.Context(), `SELECT n.id, n.kind, n.plan_date, n.dish_names, u.nickname AS sender_nickname, n.read_at, n.created_at
		FROM kitchen_notifications n JOIN users u ON u.id = n.sender_user_id
		WHERE n.recipient_user_id = $1 ORDER BY n.created_at DESC LIMIT 30`, userID)
	if err != nil {
		writeError(w, internal(err))
		return
	}
	defer rows.Close()
	notifications := []notificationView{}
	unread := 0
	for rows.Next() {
		n, err := scanNotification(rows)
		if err != nil {
			writeError(w, internal(err))
			return
		}
		if !n.readAt.Valid {
			unread++
		}
		notifications = append(notifications, n.view(false))
	}
	if err := rows.Err(); err != nil {
		writeError(w, internal(err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"notifications": notifications, "unreadCount": unread})
}

func (a *app) createNotification(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var body struct {
		Kind      string   `json:"kind"`
		Date      *string  `json:"date"`
		DishNames []string `json:"dishNames"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	var kitchenID uuid.UUID
	var role string
	err = a.pool.QueryRow(r.Context(), "SELECT kitchen_id, role FROM kitchen_members WHERE user_id = $1", userID).Scan(&kitchenID, &role)
	if err == pgx.ErrNoRows {
		writeError(w, badRequest("请先加入厨房"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	targetRole := "member"
	switch {
	case body.Kind == "menu_ready" && role == "member":
		targetRole = "owner"
	case body.Kind == "pick_reminder" && role == "owner":
	case body.Kind == "plan_reminder" && role == "member":
		targetRole = "owner"
	case body.Kind == "plan_reminder" && role == "owner":
	case body.Kind == "menu_ready":
		writeError(w, badRequest("你就是做饭主力，无需通知自己"))
		return
	case body.Kind == "pick_reminder":
		writeError(w, forbidden("只有做饭主力可以提醒点菜"))
		return
	default:
		writeError(w, badRequest("通知类型无效"))
		return
	}
	var recipientID uuid.UUID
	err = a.pool.QueryRow(r.Context(), "SELECT user_id FROM kitchen_members WHERE kitchen_id = $1 AND role = $2", kitchenID, targetRole).Scan(&recipientID)
	if err == pgx.ErrNoRows {
		writeError(w, badRequest("厨房里的另一位成员还没有加入"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	var recipientOpenID string
	if err := a.pool.QueryRow(r.Context(), "SELECT openid FROM users WHERE id = $1", recipientID).Scan(&recipientOpenID); err != nil {
		writeError(w, internal(err))
		return
	}
	planDate := pgtype.Date{}
	if body.Date != nil {
		parsed, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(*body.Date), time.UTC)
		if err != nil {
			writeError(w, badRequest("菜单日期格式无效"))
			return
		}
		planDate = pgtype.Date{Time: parsed, Valid: true}
	}
	dishNames := []string{}
	for _, name := range body.DishNames {
		if trimmed := strings.TrimSpace(name); trimmed != "" {
			dishNames = append(dishNames, trimmed)
		}
	}
	if body.Kind == "menu_ready" {
		tooLong := false
		for _, name := range dishNames {
			if runeCount(name) > 40 {
				tooLong = true
			}
		}
		if !planDate.Valid || len(dishNames) == 0 || len(dishNames) > 20 || tooLong {
			writeError(w, badRequest("点菜通知需要日期和 1 到 20 道菜"))
			return
		}
	}
	if body.Kind == "plan_reminder" && (len(dishNames) != 1 || runeCount(dishNames[0]) > 60) {
		writeError(w, badRequest("计划提醒需要 1 条不超过 60 字的提醒文案"))
		return
	}
	row, err := scanNotification(a.pool.QueryRow(r.Context(), `WITH inserted AS (
			INSERT INTO kitchen_notifications (id, kitchen_id, sender_user_id, recipient_user_id, kind, plan_date, dish_names)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *)
		SELECT inserted.id, inserted.kind, inserted.plan_date, inserted.dish_names, users.nickname AS sender_nickname, inserted.read_at, inserted.created_at
		FROM inserted JOIN users ON users.id = inserted.sender_user_id`,
		uuid.New(), kitchenID, userID, recipientID, body.Kind, planDate, dishNames))
	if err != nil {
		writeError(w, internal(err))
		return
	}
	pushSent := a.sendWechatSubscription(r.Context(), recipientOpenID, row.senderNickname, row.kind, row.planDate, row.dishNames)
	writeJSON(w, http.StatusOK, row.view(pushSent))
}

func (a *app) readNotifications(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	if _, err := a.pool.Exec(r.Context(), "UPDATE kitchen_notifications SET read_at = now() WHERE recipient_user_id = $1 AND read_at IS NULL", userID); err != nil {
		writeError(w, internal(err))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// sendWechatSubscription pushes a subscription message; any failure only means push_sent=false.
func (a *app) sendWechatSubscription(ctx context.Context, recipientOpenID, senderNickname, kind string, planDate pgtype.Date, dishNames []string) bool {
	if a.wechatSubscribeTemplateID == "" {
		return false
	}
	query := url.Values{}
	query.Set("grant_type", "client_credential")
	query.Set("appid", a.wechatAppID)
	query.Set("secret", a.wechatAppSecret)
	var tokenResponse struct {
		AccessToken *string `json:"access_token"`
		ErrCode     *int64  `json:"errcode"`
		ErrMsg      *string `json:"errmsg"`
	}
	if err := getJSON(a.client, "https://api.weixin.qq.com/cgi-bin/token?"+query.Encode(), &tokenResponse); err != nil {
		warnf("cannot request WeChat access token: %v", err)
		return false
	}
	if tokenResponse.AccessToken == nil {
		warnf("WeChat access token rejected: errcode=%v errmsg=%v", tokenResponse.ErrCode, tokenResponse.ErrMsg)
		return false
	}
	var message string
	switch kind {
	case "menu_ready":
		date := ""
		if planDate.Valid {
			date = planDate.Time.Format("01/02")
		}
		message = date + "菜单：" + strings.Join(dishNames, "、")
	case "plan_reminder":
		if len(dishNames) > 0 {
			message = dishNames[0]
		}
	default:
		message = "想和你一起选这几天吃什么"
	}
	page := "pages/kitchen/kitchen"
	if kind == "plan_reminder" {
		page = "pages/plans/plans"
	}
	payload := map[string]any{
		"touser":            recipientOpenID,
		"template_id":       a.wechatSubscribeTemplateID,
		"page":              page,
		"miniprogram_state": a.wechatMiniprogramState,
		"lang":              "zh_CN",
		"data": map[string]map[string]string{
			"thing1": {"value": firstRunes(senderNickname, 20)},
			"thing2": {"value": firstRunes(message, 20)},
			"time3":  {"value": time.Now().UTC().Add(8 * time.Hour).Format("2006年01月02日 15:04")},
		},
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return false
	}
	response, err := a.client.Post("https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token="+url.QueryEscape(*tokenResponse.AccessToken), "application/json", bytes.NewReader(encoded))
	if err != nil {
		warnf("cannot send WeChat subscription message: %v", err)
		return false
	}
	defer response.Body.Close()
	var result struct {
		ErrCode int64  `json:"errcode"`
		ErrMsg  string `json:"errmsg"`
	}
	if err := json.NewDecoder(response.Body).Decode(&result); err != nil {
		warnf("cannot decode WeChat subscription response: %v", err)
		return false
	}
	if result.ErrCode != 0 {
		infof("WeChat subscription message not delivered: errcode=%d errmsg=%s", result.ErrCode, result.ErrMsg)
		return false
	}
	return true
}

// firstRunes truncates to the first n Unicode characters, matching the thing-field limit.
func firstRunes(value string, n int) string {
	runes := []rune(value)
	if len(runes) > n {
		runes = runes[:n]
	}
	return string(runes)
}
