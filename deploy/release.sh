#!/usr/bin/env bash
# 发布后端到服务器（glup.top）。流程与 2026-10-12 以来的发布一致：
#   本地交叉编译 linux/amd64 → 打包 release 快照上传 → pg_dump 备份 + 旧镜像打回滚 tag → 构建镜像 → 改 override 切流量 → 验证
# 用法：deploy/release.sh            （需本机 go、ssh root@glup.top 免密）
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SERVER=${SERVER:-root@glup.top}
REMOTE_DIR=/opt/xiguifei-kitchen
HEALTH_URL=${HEALTH_URL:-https://glup.top/healthz}
BASE_IMAGE=${BASE_IMAGE:-xiguifei-kitchen-api:15a9fd3-20261012} # 服务器上已有的 debian-slim + ca-certificates 镜像，免拉取

if [ -n "$(git -C "$ROOT" status --porcelain -- backend)" ]; then
  echo "backend/ 有未提交的改动，先提交再发布" >&2
  exit 1
fi
SHA=$(git -C "$ROOT" rev-parse HEAD)
SHORT=${SHA:0:7}
REL="$(date -u +%Y%m%dT%H%MZ)-main${SHORT}"
TAG="${SHORT}-$(date -u +%Y%m%d)"
WORK=$(mktemp -d)
OUT="$WORK/$REL"
mkdir -p "$OUT/backend/migrations"

echo "==> 编译 linux/amd64（${SHORT}）"
(cd "$ROOT/backend" && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o "$OUT/xiguifei-kitchen-api" .)
cp "$ROOT"/backend/go.mod "$ROOT"/backend/go.sum "$ROOT"/backend/Dockerfile "$ROOT"/backend/.env.example "$ROOT"/backend/*.go "$OUT/backend/"
cp "$ROOT"/backend/migrations/*.sql "$OUT/backend/migrations/"

cat > "$OUT/Dockerfile.production" <<EOF
FROM $BASE_IMAGE
COPY xiguifei-kitchen-api /usr/local/bin/xiguifei-kitchen-api
LABEL org.opencontainers.image.revision="$SHA"
LABEL org.opencontainers.image.source="https://github.com/KwokBy/kitchen"
LABEL kitchen.release="$REL"
LABEL kitchen.build="go-linux-amd64-static"
CMD ["xiguifei-kitchen-api"]
EOF
echo "$SHA" > "$OUT/REVISION"
cat > "$OUT/rollback.sh" <<EOF
#!/bin/sh
set -eu
# 回到本次发布之前的镜像。迁移 0007 只新增表，老版本可直接运行，无需改库。
cd $REMOTE_DIR
cp releases/$REL/docker-compose.before.yml docker-compose.override.yml
docker compose up -d --no-deps --no-build api
echo "rolled back to pre-$REL image at \$(date -u +%FT%TZ)"
EOF
chmod +x "$OUT/rollback.sh"
COPYFILE_DISABLE=1 tar -C "$WORK" -czf "$WORK/$REL.tar.gz" "$REL"

echo "==> 上传 release 快照"
scp -q "$WORK/$REL.tar.gz" "$SERVER:$REMOTE_DIR/releases/"

echo "==> 服务器：备份 → 构建 → 切换 → 验证"
ssh -o BatchMode=yes "$SERVER" "set -euo pipefail
  cd $REMOTE_DIR/releases && tar -xzf $REL.tar.gz 2>/dev/null; rm -f $REL.tar.gz; cd $REL
  BACKUP=$REMOTE_DIR/backups/$REL; mkdir -p \$BACKUP
  docker exec xiguifei-kitchen-postgres-1 pg_dump -p 5433 -U postgres -Fc xiguifei_kitchen > \$BACKUP/xiguifei_kitchen.dump
  cp $REMOTE_DIR/docker-compose.override.yml docker-compose.before.yml; cp docker-compose.before.yml \$BACKUP/
  docker inspect xiguifei-kitchen-api-1 --format '{{.Image}}' > \$BACKUP/old-image-id.txt
  docker tag \"\$(docker inspect xiguifei-kitchen-api-1 --format '{{.Config.Image}}')\" xiguifei-kitchen-api:rollback-$REL
  docker build -q -f Dockerfile.production -t xiguifei-kitchen-api:$TAG . >/dev/null
  cd $REMOTE_DIR
  printf 'services:\n  api:\n    image: xiguifei-kitchen-api:$TAG\n    build:\n      context: ./releases/$REL\n      dockerfile: Dockerfile.production\n' > docker-compose.override.yml
  cp docker-compose.override.yml releases/$REL/docker-compose.override.yml
  docker compose up -d --no-deps --no-build api 2>&1 | tee releases/$REL/cutover.log | tail -1
  sleep 4
  docker ps --filter name=xiguifei-kitchen-api --format '{{.Image}} | {{.Status}}'
  docker logs xiguifei-kitchen-api-1 2>&1 | tail -3
  docker exec xiguifei-kitchen-postgres-1 psql -X -p 5433 -U postgres -d xiguifei_kitchen -Atc \"SELECT 'migrations='||count(*) FROM _sqlx_migrations\"
  echo \"backups: \$BACKUP ; rollback: releases/$REL/rollback.sh\""

echo "==> 验证 $HEALTH_URL"
curl -s --retry 5 --retry-delay 2 --retry-all-errors -o /dev/null -w 'healthz %{http_code}\n' "$HEALTH_URL"
rm -rf "$WORK"
echo "发布完成：${REL}（镜像 xiguifei-kitchen-api:${TAG}）"
