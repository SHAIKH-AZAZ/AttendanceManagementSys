#!/usr/bin/env bash
# Checks attendance warnings.
# Run against a dev server on a freshly reset database:
#   bun run db:reset --yes && bash scripts/reports-check.sh [base_url]
set -u
BASE="${1:-http://localhost:3000}"
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"' EXIT
fail=0
expect() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (expected $2, got $3)"; fail=1; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
login() { code -c "$JAR/$1" -H 'Content-Type: application/json' -d "{\"email\":\"$2\",\"password\":\"$3\"}" "$BASE/api/auth/login"; }
json() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
J=(-H 'Content-Type: application/json')

login fac rajesh.sharma@univ.edu faculty123 >/dev/null
login fac2 anita.desai@univ.edu faculty123 >/dev/null
login hod sunita.rao@univ.edu hod123 >/dev/null
login adm arun.kulkarni@univ.edu admin123 >/dev/null
login stu ananya.verma@univ.edu student123 >/dev/null
# A head of a different department (new accounts must change their password first).
code -b "$JAR/adm" "${J[@]}" -d '{"email":"other.hod@univ.edu","fullName":"Other Hod","role":"HOD","departmentId":"dept-other","password":"temppass1"}' "$BASE/api/admin/users" >/dev/null
login hod2 other.hod@univ.edu temppass1 >/dev/null
code -b "$JAR/hod2" -c "$JAR/hod2" "${J[@]}" -d '{"currentPassword":"temppass1","newPassword":"otherhod456"}' "$BASE/api/auth/password" >/dev/null
expect "other department's HOD signed in"    200 "$(code -b "$JAR/hod2" "$BASE/api/corrections")"

# --- Attendance warnings ---
STATS=$(curl -s -b "$JAR/hod" "$BASE/api/compliance/defaulters?courseId=course-ds&sectionId=sec-ds-a")
LOW=$(echo "$STATS" | json "[s['studentId'] for s in d['stats'] if s['isDefaulter']][0]")
FINE=$(echo "$STATS" | json "[s['studentId'] for s in d['stats'] if not s['isDefaulter']][0]")
warn() { code -b "$JAR/$1" "${J[@]}" -d "{\"sectionId\":\"sec-ds-a\",\"studentId\":\"$2\",\"percentage\":1}" "$BASE/api/compliance/alert"; }
expect "stu-3 is the seeded defaulter"       stu-3 "$LOW"
expect "student can't send a warning"        403 "$(warn stu "$LOW")"
expect "other teacher can't warn"            404 "$(warn fac2 "$LOW")"
expect "other department's HOD can't warn"   404 "$(warn hod2 "$LOW")"
expect "no warning above the requirement"    400 "$(warn hod "$FINE")"
expect "unknown student refused"             404 "$(warn hod nobody)"
expect "HOD warns a defaulter"               200 "$(warn hod "$LOW")"
PCT=$(echo "$STATS" | json "[s['percentage'] for s in d['stats'] if s['studentId']=='$LOW'][0]")
expect "student gets it with the real figure" True "$(curl -s -b "$JAR/stu" "$BASE/api/notifications" | json "any('$PCT%' in n['body'] for n in d['items'])")"
expect "audit log names the sender"          True "$(curl -s -b "$JAR/adm" "$BASE/api/audit-logs" | json "any(l['action']=='ATTENDANCE_WARNING_SENT' and l['userId']=='user-hod-1' for l in d['logs'])")"

exit $fail
