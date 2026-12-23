#!/usr/bin/env bash
# Checks attendance warnings, CSV output, submission monitoring and detention lists.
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
TODAY=$(TZ=Asia/Kolkata date +%F)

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

# --- CSV output ---
expect "CSV quotes, blanks formulas, keeps AB, 0 and empty apart" ok "$(bun -e '
import { toCsv } from "./src/lib/csv";
import { marksRows } from "./src/lib/marks-export";
const e = (n, marks, absent) => ({ studentId: n, enrollmentNumber: n, studentName: n, marks, absent });
const got = toCsv(marksRows([{ title: "Quiz", date: "2026-01-01", maxMarks: 5, status: "PUBLISHED", entries: [e("a", 0, false), e("b", null, true), e("c", null, false)] }]))
  + toCsv([["=1+1", "say \"hi\", ok", -2]]);
const want = "\uFEFF\"Roll number\",\"Name\",\"Quiz (2026-01-01, out of 5)\"\r\n\"a\",\"a\",0\r\n\"b\",\"b\",\"AB\"\r\n\"c\",\"c\",\"\"\r\n"
  + "\uFEFF\"\u0027=1+1\",\"say \"\"hi\"\", ok\",-2\r\n";
console.log(got === want ? "ok" : JSON.stringify(got));
')"

# --- Submission monitoring ---
for who in stu fac adm; do expect "$who can't open monitoring" 403 "$(code -b "$JAR/$who" "$BASE/api/monitoring")"; done
expect "other department sees none of it"    0 "$(curl -s -b "$JAR/hod2" "$BASE/api/monitoring" | json "len(d['missing'])+len(d['drafts'])+len(d['marks'])")"
MON=$(curl -s -b "$JAR/hod" "$BASE/api/monitoring")
expect "no missing lecture today or later"   True "$(echo "$MON" | json "all(m['date']<'$TODAY' for m in d['missing'])")"
N=$(echo "$MON" | json "len(d['missing'])")
LATE=$(echo "$MON" | json "next((m['date'] for m in d['missing'] if m['sectionId']=='sec-ds-b' and m['canStillEnter']), '')")
enter() { # section, date, status for everyone → creates, submits and locks a lecture
  local s; s=$(curl -s -b "$JAR/fac" "${J[@]}" -d "{\"sectionId\":\"$1\",\"lectureDate\":\"$2\"}" "$BASE/api/sessions")
  echo "$s" | python3 -c "import sys,json;s=json.load(sys.stdin)['session'];print(json.dumps({'records':[{**r,'status':'$3'} for r in s['records']]}))" >"$JAR/body"
  code -b "$JAR/fac" "${J[@]}" -d @"$JAR/body" "$BASE/api/sessions/$(echo "$s" | json "d['session']['id']")/submit"
}
expect "a missed lecture can be entered"     200 "$(enter sec-ds-b "$LATE" PRESENT)"
expect "it is no longer missing"             "$((N-1)) False" "$(curl -s -b "$JAR/hod" "$BASE/api/monitoring" | json "str(len(d['missing']))+' '+str(any(m['sectionId']=='sec-ds-b' and m['date']=='$LATE' for m in d['missing']))")"
HOL=$(echo "$MON" | json "next(m['date'] for m in d['missing'] if m['date']!='$LATE')")
EV=$(curl -s -b "$JAR/adm" "${J[@]}" -d "{\"title\":\"Test holiday\",\"kind\":\"HOLIDAY\",\"date\":\"$HOL\"}" "$BASE/api/admin/events" | json "d['event']['id']")
expect "holidays are skipped"                False "$(curl -s -b "$JAR/hod" "$BASE/api/monitoring" | json "any(m['date']=='$HOL' for m in d['missing'])")"
code -b "$JAR/adm" -X DELETE "$BASE/api/admin/events/$EV" >/dev/null
YDAY=$(TZ=Asia/Kolkata date -d yesterday +%F)
AID=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Quiz 9","component":"Quiz","date":"'"$YDAY"'","maxMarks":10}' "$BASE/api/assessments" | json "d['assessment']['id']")
expect "marks never entered are listed"      True "$(curl -s -b "$JAR/hod" "$BASE/api/monitoring" | json "any(m['id']=='$AID' and m['notEntered']==m['students']>0 for m in d['marks'])")"

# --- Detention list ---
expect "a lab lecture, everyone absent"      200 "$(enter sec-ds-lab-a1 "$TODAY" ABSENT)"
for who in stu fac; do expect "$who can't open detention lists" 403 "$(code -b "$JAR/$who" "$BASE/api/detention")"; done
curl -s -b "$JAR/hod" "$BASE/api/detention" >"$JAR/det"
curl -s -b "$JAR/hod" "$BASE/api/sessions?isLocked=true" >"$JAR/ses"
# Recalculate from the raw lectures, theory and lab together, and compare.
expect "figures combine theory and lab"      True "$(python3 - "$JAR" <<'PY'
import sys, json
from collections import defaultdict
det = next(s for s in json.load(open(sys.argv[1]+'/det'))['subjects'] if s['courseId'] == 'course-ds')
t = defaultdict(lambda: [0, 0]); lab = set()
for s in json.load(open(sys.argv[1]+'/ses'))['sessions']:
    if s['courseId'] != 'course-ds': continue
    for r in s['records']:
        t[r['studentId']][1] += s['periods']
        if r['status'] != 'ABSENT': t[r['studentId']][0] += s['periods']
        if s['sectionId'] == 'sec-ds-lab-a1': lab.add(r['studentId'])
want = {k: v for k, v in t.items() if round(v[0] / v[1] * 100, 1) < 75}
got = {s['studentId']: [s['attendedPeriods'], s['totalPeriods']] for s in det['students']}
print(got == want and bool(lab & set(got)))
PY
)"
expect "same as the student's own page"      True "$(curl -s -b "$JAR/stu" "$BASE/api/student/summary" | python3 -c "
import sys,json
c=next(c for c in json.load(sys.stdin)['summary']['courses'] if c['courseId']=='course-ds')
s=next(s for s in json.load(open('$JAR/det'))['subjects'] if s['courseId']=='course-ds')
m=next(x for x in s['students'] if x['studentId']=='stu-3')
print((c['attended'],c['total'],c['percentage'])==(m['attendedPeriods'],m['totalPeriods'],m['percentage']))")"
TERM_ID=$(json "next(s['trimesterId'] for s in d['subjects'] if s['courseId']=='course-ds')" <"$JAR/det")
fin() { code -b "$JAR/$1" "${J[@]}" -d "{\"courseId\":\"course-ds\",\"trimesterId\":\"$TERM_ID\"}" "$BASE/api/detention"; }
lists() { curl -s -b "$JAR/adm" "$BASE/api/detention"; }
expect "admin sees nothing before finalising" 0 "$(lists | json "len(d['lists'])")"
expect "admin can't finalise"                403 "$(fin adm)"
expect "other department can't finalise"     404 "$(fin hod2)"
expect "HOD finalises"                       201 "$(fin hod)"
expect "finalising twice refused"            409 "$(fin hod)"
LIST=$(lists | json "d['lists'][0]['id']")
BEFORE=$(lists | json "d['lists'][0]['students']")
LIVE=$(curl -s -b "$JAR/hod" "$BASE/api/detention" | json "[s['students'] for s in d['subjects'] if s['courseId']=='course-ds'][0]")
enter sec-ds-lab-a1 "$TODAY" ABSENT >/dev/null
expect "later lectures change the figures"   False "$( [ "$LIVE" = "$(curl -s -b "$JAR/hod" "$BASE/api/detention" | json "[s['students'] for s in d['subjects'] if s['courseId']=='course-ds'][0]")" ] && echo True || echo False)"
expect "but not the finalised list"          "$BEFORE" "$(lists | json "d['lists'][0]['students']")"
expect "admin can't withdraw"                403 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/detention/$LIST")"
expect "other department can't withdraw"     404 "$(code -b "$JAR/hod2" -X DELETE "$BASE/api/detention/$LIST")"
expect "HOD withdraws"                       200 "$(code -b "$JAR/hod" -X DELETE "$BASE/api/detention/$LIST")"
expect "admin no longer sees it"             0 "$(lists | json "len(d['lists'])")"
expect "HOD can finalise again"              201 "$(fin hod)"

exit $fail
