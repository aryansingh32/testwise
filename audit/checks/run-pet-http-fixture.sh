#!/usr/bin/env bash
set -euo pipefail
audit_root=$PWD
fixture_dir=$(mktemp -d /tmp/testwise-audit-http.XXXXXX)
fixture_pg=/usr/lib/postgresql/17/bin
fixture_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
trap '"$fixture_pg/pg_ctl" -D "$fixture_dir/data" -m fast -w stop' EXIT
"$fixture_pg/initdb" -D "$fixture_dir/data" -U audit --auth=trust --no-locale -E UTF8 >/dev/null
"$fixture_pg/pg_ctl" -D "$fixture_dir/data" -o "-h 127.0.0.1 -p $fixture_port -k $fixture_dir" -l "$fixture_dir/postgres.log" -w start
"$fixture_pg/createdb" -h 127.0.0.1 -p "$fixture_port" -U audit testwise_audit
export DATABASE_URL="postgresql://audit@127.0.0.1:$fixture_port/testwise_audit"
export NODE_ENV=test
unset REDIS_URL
pnpm --filter @testwise/api exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @testwise/shared exec tsc -p tsconfig.json --outDir "$fixture_dir/shared"
pnpm --filter @testwise/api exec tsc -p tsconfig.build.json --outDir "$fixture_dir/api"
cd "$fixture_dir"
env -i PATH="$PATH" NODE_ENV=test DATABASE_URL="$DATABASE_URL" NODE_PATH="$audit_root/apps/api/node_modules:$audit_root/packages/shared/node_modules" AUDIT_SHARED_EMIT="$fixture_dir/shared" AUDIT_API_EMIT="$fixture_dir/api" DUELS_ENGINE_ENABLED=false ANSWER_ANALYSIS_ENABLED=false JWT_USER_SECRET=audit-fixture-user-only-long-local-secret-000 JWT_ADMIN_SECRET=audit-fixture-admin-only-long-local-secret-000 node "$audit_root/audit/checks/pet-http-fixture.cjs"
