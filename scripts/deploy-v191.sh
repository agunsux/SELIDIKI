#!/usr/bin/env bash
set -euo pipefail
cd /var/www/selidiki
expected=${1:?Pass the tested full commit hash}
[[ $expected =~ ^[0-9a-f]{40}$ ]]
[[ $(git branch --show-current) == main ]]
[[ -z $(git status --porcelain --untracked-files=no) ]]
[[ -f .env.production && -f data/selidiki.db ]]

snapshot() {
  pm2 jlist | node -e '
    const rows=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
    for(const name of ["salmo-web","shinerva","shinerva-com"]) {
      const matches=rows.filter(r=>r.name===name);
      if(matches.length!==1 || matches[0].pm2_env.status!=="online") process.exit(1);
      const r=matches[0]; console.log(name,r.pid,r.pm2_env.restart_time,r.pm2_env.status);
    }';
}
assert_no_cron() {
  if (crontab -l 2>/dev/null || true) | grep -qi selidiki; then
    echo 'Cron SELIDIKI ditemukan; tidak diubah otomatis.' >&2; exit 1
  fi
}
assert_no_cron
baseline=$(snapshot)
printf 'PM2 sebelum (nama PID restart status):\n%s\n' "$baseline"
previous=$(git rev-parse HEAD)
git fetch origin main
[[ $(git rev-parse FETCH_HEAD) == "$expected" ]]
git merge --ff-only "$expected"
chmod 600 .env.production data/selidiki.db
if ! git diff --quiet "$previous" "$expected" -- package-lock.json package.json backend/package.json dashboard/package.json; then
  npm ci --no-audit --no-fund
fi
export ENABLE_CRON=false
NODE_OPTIONS=--max-old-space-size=1024 npm run build --workspace dashboard
[[ $(snapshot) == "$baseline" ]]
pm2 reload selidiki-app --update-env
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:3004/health >/dev/null
for path in /hapus-akun /privacy /api/v1/public/banks /api/v1/mobile/bootstrap-meta /health; do
  [[ $(curl -fsS --max-time 15 -o /dev/null -w '%{http_code}' "https://selidiki.id$path") == 200 ]]
  printf '200 %s\n' "$path"
done
node scripts/smoke-v191.cjs
after=$(snapshot)
printf 'PM2 setelah (nama PID restart status):\n%s\n' "$after"
[[ "$after" == "$baseline" ]]
assert_no_cron
echo 'Cron SELIDIKI: 0'
stat --printf='%a %n\n' .env.production
stat --printf='%a %s bytes %n\n' data/selidiki.db
ps -o pid=,rss= -p "$(pm2 pid selidiki-app)"
free -h