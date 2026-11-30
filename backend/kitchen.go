package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type kitchenRow struct {
	id             uuid.UUID
	name           string
	inviteCode     string
	ownerRoleName  string
	memberRoleName string
	role           string
	memberCount    int64
}

type memberView struct {
	UserID    uuid.UUID `json:"userId"`
	Role      string    `json:"role"`
	Nickname  string    `json:"nickname"`
	AvatarURL string    `json:"avatarUrl"`
}

type kitchenView struct {
	ID             uuid.UUID    `json:"id"`
	Name           string       `json:"name"`
	InviteCode     string       `json:"inviteCode"`
	OwnerRoleName  string       `json:"ownerRoleName"`
	MemberRoleName string       `json:"memberRoleName"`
	Role           string       `json:"role"`
	MemberCount    int64        `json:"memberCount"`
	Members        []memberView `json:"members"`
}

// kitchenSelect lists the caller's kitchen; callers append an optional id filter and the GROUP BY.
const kitchenSelect = `SELECT k.id, k.name, k.invite_code, k.owner_role_name, k.member_role_name, km.role, COUNT(all_members.user_id) AS member_count
	FROM kitchens k
	JOIN kitchen_members km ON km.kitchen_id = k.id AND km.user_id = $1
	JOIN kitchen_members all_members ON all_members.kitchen_id = k.id
	GROUP BY k.id, km.role`

const kitchenSelectByID = `SELECT k.id, k.name, k.invite_code, k.owner_role_name, k.member_role_name, km.role, COUNT(all_members.user_id) AS member_count
	FROM kitchens k
	JOIN kitchen_members km ON km.kitchen_id = k.id AND km.user_id = $2
	JOIN kitchen_members all_members ON all_members.kitchen_id = k.id
	WHERE k.id = $1
	GROUP BY k.id, km.role`

func scanKitchen(row pgx.Row) (kitchenRow, bool, error) {
	var kitchen kitchenRow
	err := row.Scan(&kitchen.id, &kitchen.name, &kitchen.inviteCode, &kitchen.ownerRoleName, &kitchen.memberRoleName, &kitchen.role, &kitchen.memberCount)
	if err == pgx.ErrNoRows {
		return kitchen, false, nil
	}
	if err != nil {
		return kitchen, false, err
	}
	kitchen.inviteCode = strings.TrimSpace(kitchen.inviteCode)
	return kitchen, true, nil
}

func (k kitchenRow) view(members []memberView) kitchenView {
	return kitchenView{
		ID: k.id, Name: k.name, InviteCode: k.inviteCode, OwnerRoleName: k.ownerRoleName, MemberRoleName: k.memberRoleName,
		Role: k.role, MemberCount: k.memberCount, Members: members,
	}
}

func (a *app) wechatLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code string `json:"code"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	code := strings.TrimSpace(body.Code)
	if code == "" || runeCount(code) > 128 {
		writeError(w, badRequest("微信登录 code 格式无效"))
		return
	}
	query := url.Values{}
	query.Set("appid", a.wechatAppID)
	query.Set("secret", a.wechatAppSecret)
	query.Set("js_code", code)
	query.Set("grant_type", "authorization_code")
	var session struct {
		OpenID  *string `json:"openid"`
		UnionID *string `json:"unionid"`
		ErrCode *int64  `json:"errcode"`
		ErrMsg  *string `json:"errmsg"`
	}
	if err := getJSON(a.client, "https://api.weixin.qq.com/sns/jscode2session?"+query.Encode(), &session); err != nil {
		writeError(w, internal(err))
		return
	}
	if session.OpenID == nil {
		warnf("WeChat login rejected: errcode=%v errmsg=%v", session.ErrCode, session.ErrMsg)
		writeError(w, badRequest("微信登录失败，请重新尝试"))
		return
	}
	var userID uuid.UUID
	err := a.pool.QueryRow(r.Context(), `INSERT INTO users (id, openid, unionid) VALUES ($1, $2, $3)
		ON CONFLICT (openid) DO UPDATE SET unionid = COALESCE(EXCLUDED.unionid, users.unionid) RETURNING id`,
		uuid.New(), *session.OpenID, session.UnionID).Scan(&userID)
	if err != nil {
		writeError(w, internal(err))
		return
	}
	token, err := signToken(a.jwtSecret, userID, 30*24*time.Hour, "")
	if err != nil {
		writeError(w, internal(err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"token": token, "user": map[string]string{"id": userID.String()}})
}

// signToken issues an HS256 token with the same claims shape the mini program and the previous service used.
func signToken(secret []byte, userID uuid.UUID, ttl time.Duration, scope string) (string, error) {
	now := time.Now()
	claims := tokenClaims{}
	claims.Subject = userID.String()
	claims.IssuedAt = jwt.NewNumericDate(now)
	claims.ExpiresAt = jwt.NewNumericDate(now.Add(ttl))
	claims.Scope = scope
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

// mintTokenCommand implements "xiguifei-kitchen-api token -user <uuid> [-days 365] [-scope kitchen-data]".
func mintTokenCommand(args []string) error {
	flags := flag.NewFlagSet("token", flag.ContinueOnError)
	user := flags.String("user", "", "user id (uuid) the token acts as")
	days := flags.Int("days", 365, "validity in days")
	scope := flags.String("scope", tokenScopeData, "token scope; empty means a full account token")
	if err := flags.Parse(args); err != nil {
		return err
	}
	userID, err := uuid.Parse(strings.TrimSpace(*user))
	if err != nil {
		return errors.New("-user must be a uuid (see GET /v1/kitchens members[].userId)")
	}
	if *days <= 0 {
		return errors.New("-days must be positive")
	}
	if *scope != "" && *scope != tokenScopeData {
		return errors.New("-scope must be empty or " + tokenScopeData)
	}
	token, err := signToken([]byte(requiredEnv("JWT_SECRET")), userID, time.Duration(*days)*24*time.Hour, *scope)
	if err != nil {
		return err
	}
	fmt.Println(token)
	return nil
}

func (a *app) createKitchen(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var body struct {
		Name string `json:"name"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" || runeCount(name) > 40 {
		writeError(w, badRequest("厨房名称需要是 1 到 40 个字"))
		return
	}
	kitchenID := uuid.New()
	inviteCode := newInviteCode()
	tx, err := a.pool.Begin(r.Context())
	if err != nil {
		writeError(w, internal(err))
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), "SELECT id FROM users WHERE id = $1 FOR UPDATE", userID); err != nil {
		writeError(w, internal(err))
		return
	}
	var hasKitchen bool
	if err := tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM kitchen_members WHERE user_id = $1)", userID).Scan(&hasKitchen); err != nil {
		writeError(w, internal(err))
		return
	}
	if hasKitchen {
		writeError(w, conflict("每个人只能拥有一个厨房"))
		return
	}
	if _, err := tx.Exec(r.Context(), "INSERT INTO kitchens (id, name, invite_code, owner_user_id) VALUES ($1, $2, $3, $4)",
		kitchenID, name, inviteCode, userID); err != nil {
		writeError(w, internal(err))
		return
	}
	if _, err := tx.Exec(r.Context(), "INSERT INTO kitchen_members (kitchen_id, user_id, role) VALUES ($1, $2, 'owner')", kitchenID, userID); err != nil {
		writeError(w, internal(err))
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, internal(err))
		return
	}
	members, err := loadMembers(r.Context(), a.pool, kitchenID)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"kitchen": kitchenView{
		ID: kitchenID, Name: name, InviteCode: inviteCode, OwnerRoleName: "做饭主力", MemberRoleName: "点菜主力",
		Role: "owner", MemberCount: 1, Members: members,
	}})
}

// currentKitchen also accepts kitchen-data scoped tokens so agents can show kitchen and member names.
func (a *app) currentKitchen(w http.ResponseWriter, r *http.Request) {
	who, err := a.authenticateData(r)
	if err != nil {
		writeError(w, err)
		return
	}
	userID := who.userID
	kitchen, found, err := scanKitchen(a.pool.QueryRow(r.Context(), kitchenSelect, userID))
	if err != nil {
		writeError(w, internal(err))
		return
	}
	if !found {
		writeJSON(w, http.StatusOK, map[string]any{"kitchen": nil})
		return
	}
	members, err := loadMembers(r.Context(), a.pool, kitchen.id)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"kitchen": kitchen.view(members)})
}

func (a *app) joinKitchen(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var body struct {
		InviteCode string `json:"inviteCode"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	code := strings.ToUpper(strings.TrimSpace(body.InviteCode))
	if len(code) != 6 {
		writeError(w, badRequest("邀请码应为 6 位"))
		return
	}
	tx, err := a.pool.Begin(r.Context())
	if err != nil {
		writeError(w, internal(err))
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), "SELECT id FROM users WHERE id = $1 FOR UPDATE", userID); err != nil {
		writeError(w, internal(err))
		return
	}
	var existing uuid.UUID
	err = tx.QueryRow(r.Context(), "SELECT kitchen_id FROM kitchen_members WHERE user_id = $1", userID).Scan(&existing)
	if err != nil && err != pgx.ErrNoRows {
		writeError(w, internal(err))
		return
	}
	if err == nil {
		writeError(w, conflict("你已经有厨房了，不能再加入其他厨房"))
		return
	}
	var kitchenID uuid.UUID
	err = tx.QueryRow(r.Context(), "SELECT id FROM kitchens WHERE invite_code = $1 FOR UPDATE", code).Scan(&kitchenID)
	if err == pgx.ErrNoRows {
		writeError(w, notFound("邀请码无效"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	var memberCount int64
	if err := tx.QueryRow(r.Context(), "SELECT COUNT(*) FROM kitchen_members WHERE kitchen_id = $1", kitchenID).Scan(&memberCount); err != nil {
		writeError(w, internal(err))
		return
	}
	if memberCount >= 2 {
		writeError(w, conflict("这个厨房已经满员了"))
		return
	}
	if _, err := tx.Exec(r.Context(), "INSERT INTO kitchen_members (kitchen_id, user_id, role) VALUES ($1, $2, 'member')", kitchenID, userID); err != nil {
		writeError(w, internal(err))
		return
	}
	kitchen, found, err := scanKitchen(tx.QueryRow(r.Context(), kitchenSelectByID, kitchenID, userID))
	if err != nil {
		writeError(w, internal(err))
		return
	}
	if !found {
		writeError(w, internal(errors.New("joined kitchen could not be reloaded")))
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, internal(err))
		return
	}
	members, err := loadMembers(r.Context(), a.pool, kitchenID)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"kitchen": kitchen.view(members)})
}

func (a *app) updateKitchenSettings(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var body struct {
		Name           string `json:"name"`
		OwnerRoleName  string `json:"ownerRoleName"`
		MemberRoleName string `json:"memberRoleName"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	name := strings.TrimSpace(body.Name)
	ownerRoleName := strings.TrimSpace(body.OwnerRoleName)
	memberRoleName := strings.TrimSpace(body.MemberRoleName)
	if name == "" || runeCount(name) > 40 {
		writeError(w, badRequest("厨房名称需要是 1 到 40 个字"))
		return
	}
	if ownerRoleName == "" || runeCount(ownerRoleName) > 20 || memberRoleName == "" || runeCount(memberRoleName) > 20 {
		writeError(w, badRequest("身份称呼需要是 1 到 20 个字"))
		return
	}
	var kitchenID uuid.UUID
	err = a.pool.QueryRow(r.Context(), "UPDATE kitchens SET name = $2, owner_role_name = $3, member_role_name = $4 WHERE owner_user_id = $1 RETURNING id",
		userID, name, ownerRoleName, memberRoleName).Scan(&kitchenID)
	if err == pgx.ErrNoRows {
		writeError(w, forbidden("只有厨房创建者可以修改共享设置"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	kitchen, found, err := scanKitchen(a.pool.QueryRow(r.Context(), kitchenSelectByID, kitchenID, userID))
	if err != nil {
		writeError(w, internal(err))
		return
	}
	if !found {
		writeError(w, internal(errors.New("owned kitchen could not be reloaded")))
		return
	}
	members, err := loadMembers(r.Context(), a.pool, kitchenID)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"kitchen": kitchen.view(members)})
}

func loadMembers(ctx context.Context, db dbtx, kitchenID uuid.UUID) ([]memberView, error) {
	rows, err := db.Query(ctx, `SELECT km.user_id, km.role, u.nickname, u.avatar IS NOT NULL AS has_avatar
		FROM kitchen_members km JOIN users u ON u.id = km.user_id
		WHERE km.kitchen_id = $1
		ORDER BY CASE km.role WHEN 'owner' THEN 0 ELSE 1 END, km.joined_at`, kitchenID)
	if err != nil {
		return nil, internal(err)
	}
	defer rows.Close()
	members := []memberView{}
	for rows.Next() {
		var member memberView
		var hasAvatar bool
		if err := rows.Scan(&member.UserID, &member.Role, &member.Nickname, &hasAvatar); err != nil {
			return nil, internal(err)
		}
		if hasAvatar {
			member.AvatarURL = "/v1/users/" + member.UserID.String() + "/avatar"
		}
		members = append(members, member)
	}
	if err := rows.Err(); err != nil {
		return nil, internal(err)
	}
	return members, nil
}

func (a *app) updateProfile(w http.ResponseWriter, r *http.Request) {
	userID, err := a.authenticate(r)
	if err != nil {
		writeError(w, err)
		return
	}
	var body struct {
		Nickname          string  `json:"nickname"`
		AvatarData        *string `json:"avatarData"`
		AvatarContentType *string `json:"avatarContentType"`
	}
	if err := decodeBody(w, r, &body); err != nil {
		writeError(w, err)
		return
	}
	nickname := strings.TrimSpace(body.Nickname)
	if nickname == "" || runeCount(nickname) > 40 {
		writeError(w, badRequest("微信昵称需要是 1 到 40 个字"))
		return
	}
	var avatar []byte
	if body.AvatarData != nil {
		decoded, err := base64.StdEncoding.DecodeString(*body.AvatarData)
		if err != nil {
			writeError(w, badRequest("头像数据格式无效"))
			return
		}
		if len(decoded) > 2<<20 {
			writeError(w, badRequest("头像不能超过 2MB"))
			return
		}
		avatar = decoded
	}
	contentType := "image/jpeg"
	if body.AvatarContentType != nil {
		contentType = *body.AvatarContentType
	}
	switch contentType {
	case "image/jpeg", "image/png", "image/webp":
	default:
		writeError(w, badRequest("头像图片格式不支持"))
		return
	}
	if _, err := a.pool.Exec(r.Context(), `UPDATE users SET nickname = $2,
		avatar = COALESCE($3, avatar),
		avatar_content_type = CASE WHEN $3 IS NULL THEN avatar_content_type ELSE $4 END
		WHERE id = $1`, userID, nickname, avatar, contentType); err != nil {
		writeError(w, internal(err))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *app) userAvatar(w http.ResponseWriter, r *http.Request) {
	userID, err := pathUUID(r, "user_id")
	if err != nil {
		writeError(w, err)
		return
	}
	var avatar []byte
	var contentType string
	err = a.pool.QueryRow(r.Context(), "SELECT avatar, avatar_content_type FROM users WHERE id = $1 AND avatar IS NOT NULL", userID).Scan(&avatar, &contentType)
	if err == pgx.ErrNoRows {
		writeError(w, notFound("头像不存在"))
		return
	}
	if err != nil {
		writeError(w, internal(err))
		return
	}
	if contentType == "" {
		contentType = "image/jpeg"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(avatar)
}

// getJSON performs a GET request and decodes the JSON response body.
func getJSON(client *http.Client, rawURL string, dst any) error {
	response, err := client.Get(rawURL)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	return json.NewDecoder(response.Body).Decode(dst)
}

// newInviteCode derives six characters from random bytes using the original alphabet.
func newInviteCode() string {
	const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
	var bytes [6]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		panic(err)
	}
	code := make([]byte, 6)
	for i, b := range bytes {
		code[i] = alphabet[int(b)%len(alphabet)]
	}
	return string(code)
}
