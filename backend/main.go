package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

// app holds the shared state for every handler.
type app struct {
	pool                      *pgxpool.Pool
	client                    *http.Client
	wechatAppID               string
	wechatAppSecret           string
	wechatSubscribeTemplateID string
	wechatMiniprogramState    string
	jwtSecret                 []byte
}

// dbtx is satisfied by both *pgxpool.Pool and pgx.Tx so queries can run inside or outside a transaction.
type dbtx interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

var quiet bool

func infof(format string, args ...any) {
	if !quiet {
		log.Printf("INFO "+format, args...)
	}
}
func warnf(format string, args ...any) {
	if !quiet {
		log.Printf("WARN "+format, args...)
	}
}
func errorf(format string, args ...any) { log.Printf("ERROR "+format, args...) }

func main() {
	_ = godotenv.Load()
	quiet = strings.EqualFold(os.Getenv("LOG_LEVEL"), "error")
	ctx := context.Background()

	// "token" mints an API token without starting the server: for scripts and agent integrations.
	if len(os.Args) > 1 && os.Args[1] == "token" {
		if err := mintTokenCommand(os.Args[2:]); err != nil {
			log.Fatalf("token: %v", err)
		}
		return
	}

	config, err := pgxpool.ParseConfig(requiredEnv("DATABASE_URL"))
	if err != nil {
		log.Fatalf("invalid DATABASE_URL: %v", err)
	}
	config.MaxConns = 10
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		log.Fatalf("cannot connect to PostgreSQL: %v", err)
	}
	if err := pool.Ping(ctx); err != nil {
		log.Fatalf("cannot connect to PostgreSQL: %v", err)
	}
	defer pool.Close()
	if err := runMigrations(ctx, pool); err != nil {
		log.Fatalf("database migration failed: %v", err)
	}

	state := &app{
		pool:                      pool,
		client:                    &http.Client{},
		wechatAppID:               requiredEnv("WECHAT_APP_ID"),
		wechatAppSecret:           requiredEnv("WECHAT_APP_SECRET"),
		wechatSubscribeTemplateID: os.Getenv("WECHAT_SUBSCRIBE_TEMPLATE_ID"),
		wechatMiniprogramState:    envOrDefault("WECHAT_MINIPROGRAM_STATE", "trial"),
		jwtSecret:                 []byte(requiredEnv("JWT_SECRET")),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "ok") })
	mux.HandleFunc("POST /v1/auth/wechat", state.wechatLogin)
	mux.HandleFunc("GET /v1/kitchens", state.currentKitchen)
	mux.HandleFunc("POST /v1/kitchens", state.createKitchen)
	mux.HandleFunc("PUT /v1/kitchens", state.updateKitchenSettings)
	mux.HandleFunc("POST /v1/kitchens/join", state.joinKitchen)
	mux.HandleFunc("GET /v1/kitchens/{kitchen_id}/state", state.getData)
	mux.HandleFunc("PUT /v1/kitchens/{kitchen_id}/state", state.putData)
	mux.HandleFunc("POST /v1/kitchens/{kitchen_id}/media", state.uploadMedia)
	mux.HandleFunc("GET /v1/kitchen-media/{id}", state.getMedia)
	mux.HandleFunc("GET /v1/notifications", state.listNotifications)
	mux.HandleFunc("POST /v1/notifications", state.createNotification)
	mux.HandleFunc("PUT /v1/notifications/read", state.readNotifications)
	mux.HandleFunc("PUT /v1/users/me/profile", state.updateProfile)
	mux.HandleFunc("GET /v1/users/{user_id}/avatar", state.userAvatar)

	addr := envOrDefault("LISTEN_ADDR", "0.0.0.0:8787")
	server := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server stopped unexpectedly: %v", err)
		}
	}()
	infof("API listening on %s", addr)

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdownCtx)
}

func requiredEnv(name string) string {
	value := os.Getenv(name)
	if value == "" {
		log.Fatalf("missing required environment variable %s", name)
	}
	return value
}

func envOrDefault(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

// apiError renders as the JSON error envelope {"message": ...} that the mini program reads.
type apiError struct {
	status  int
	message string
	plain   bool
}

func (e *apiError) Error() string { return e.message }

func badRequest(message string) error {
	return &apiError{status: http.StatusBadRequest, message: message}
}
func forbidden(message string) error {
	return &apiError{status: http.StatusForbidden, message: message}
}
func notFound(message string) error { return &apiError{status: http.StatusNotFound, message: message} }
func conflict(message string) error { return &apiError{status: http.StatusConflict, message: message} }

// plainError mirrors axum's built-in extractor rejections, which return text/plain bodies.
func plainError(status int, message string) error {
	return &apiError{status: status, message: message, plain: true}
}

var (
	errUnauthorized = &apiError{status: http.StatusUnauthorized, message: "请先登录"}
	errInternal     = &apiError{status: http.StatusInternalServerError, message: "服务暂时不可用"}
)

// internal logs the underlying failure and collapses it to the generic 500 message.
func internal(err error) error {
	errorf("request failed: %v", sanitizeError(err))
	return errInternal
}

// sanitizeError drops query strings before logging: WeChat request URLs carry the app secret or access token.
func sanitizeError(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		if parsed, parseErr := url.Parse(urlErr.URL); parseErr == nil {
			return fmt.Errorf("%s %s://%s%s: %w", urlErr.Op, parsed.Scheme, parsed.Host, parsed.Path, urlErr.Err)
		}
	}
	return err
}

func writeError(w http.ResponseWriter, err error) {
	var apiErr *apiError
	if !errors.As(err, &apiErr) {
		errorf("request failed: %v", err)
		apiErr = errInternal
	}
	if apiErr.plain {
		w.Header().Set("Content-Type", "text/plain")
		w.WriteHeader(apiErr.status)
		_, _ = io.WriteString(w, apiErr.message)
		return
	}
	writeJSON(w, apiErr.status, map[string]string{"message": apiErr.message})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
}

// identity is the authenticated caller: a kitchen member, optionally restricted to the data endpoints.
type identity struct {
	userID uuid.UUID
	scope  string
}

// tokenScopeData marks long-lived tokens for scripts and agents; they cannot touch accounts or kitchen settings.
const tokenScopeData = "kitchen-data"

type tokenClaims struct {
	jwt.RegisteredClaims
	Scope string `json:"scope,omitempty"`
}

// authenticate verifies an account token (no scope) and returns the user id in its "sub" claim.
func (a *app) authenticate(r *http.Request) (uuid.UUID, error) {
	who, err := a.authenticateData(r)
	if err != nil {
		return uuid.Nil, err
	}
	if who.scope != "" {
		return uuid.Nil, &apiError{status: http.StatusForbidden, message: "该令牌只能访问厨房数据"}
	}
	return who.userID, nil
}

// authenticateData accepts account tokens as well as tokens scoped to kitchen-data.
func (a *app) authenticateData(r *http.Request) (identity, error) {
	const prefix = "Bearer "
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, prefix) {
		return identity{}, errUnauthorized
	}
	claims := tokenClaims{}
	_, err := jwt.ParseWithClaims(header[len(prefix):], &claims, func(*jwt.Token) (any, error) { return a.jwtSecret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired(), jwt.WithLeeway(60*time.Second))
	if err != nil {
		return identity{}, errUnauthorized
	}
	id, err := uuid.Parse(claims.Subject)
	if err != nil {
		return identity{}, errUnauthorized
	}
	if claims.Scope != "" && claims.Scope != tokenScopeData {
		return identity{}, errUnauthorized
	}
	return identity{userID: id, scope: claims.Scope}, nil
}

// pathUUID mirrors axum's Path<Uuid>: an unparsable segment is a plain-text 400.
func pathUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(r.PathValue(name))
	if err != nil {
		return uuid.Nil, plainError(http.StatusBadRequest, "Invalid URL segment")
	}
	return id, nil
}

const defaultBodyLimit = 2 << 20

// readBody enforces the body limit axum applied per route.
func readBody(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, error) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return nil, plainError(http.StatusRequestEntityTooLarge, "length limit exceeded")
		}
		return nil, badRequest("请求格式不正确")
	}
	return body, nil
}

// decodeBody mirrors handlers that turned any JSON rejection into 400 "请求格式不正确".
func decodeBody(w http.ResponseWriter, r *http.Request, dst any) error {
	body, err := readBody(w, r, defaultBodyLimit)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	if err := decoder.Decode(dst); err != nil || decoder.More() {
		return badRequest("请求格式不正确")
	}
	return nil
}

// decodeStrict mirrors axum's Json<T> with deny_unknown_fields: plain-text 400 for malformed JSON, 422 for shape errors.
func decodeStrict(w http.ResponseWriter, r *http.Request, limit int64, dst any) error {
	body, err := readBody(w, r, limit)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		var syntaxErr *json.SyntaxError
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.As(err, &syntaxErr) {
			return plainError(http.StatusBadRequest, "Failed to parse the request body as JSON")
		}
		return plainError(http.StatusUnprocessableEntity, "Failed to deserialize the JSON body into the target type")
	}
	if decoder.More() {
		return plainError(http.StatusBadRequest, "Failed to parse the request body as JSON")
	}
	return nil
}

// runeCount matches Rust's chars().count() for the length validations.
func runeCount(value string) int { return len([]rune(value)) }
