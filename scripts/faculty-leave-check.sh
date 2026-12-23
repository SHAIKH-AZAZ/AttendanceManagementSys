#!/usr/bin/env bash
# Teacher leave and substitute checks. Needs a freshly reset database:
#   bun run db:reset --yes && bun run dev   (in another terminal)
#   bash scripts/faculty-leave-check.sh [base_url]
# Rajesh (user-faculty-1) takes leave; the HOD has Anita (user-faculty-2) cover sec-ds-a.
set -u
BASE="${1:-http://localhost:3000}"
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"' EXIT
fail=0

expect() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (expected $2, got $3)"; fail=1; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
json() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
login() { code -c "$JAR/$1" -H 'Content-Type: application/json' -d "{\"email\":\"$2\",\"password\":\"$3\"}" "$BASE/api/auth/login"; }
J=(-H 'Content-Type: application/json')
post() { code -b "$JAR/$1" "${J[@]}" -d "$2" "$BASE$3"; }
get() { curl -s -b "$JAR/$1" "$BASE$2"; }
day() { python3 -c "import datetime as t;print((t.datetime.now(t.timezone(t.timedelta(hours=5,minutes=30))).date()+t.timedelta(days=$1)).isoformat())"; }

login fac rajesh.sharma@univ.edu faculty123 >/dev/null
login fac2 anita.desai@univ.edu faculty123 >/dev/null
login hod sunita.rao@univ.edu hod123 >/dev/null
login stu devendra.joshi@univ.edu student123 >/dev/null
login adm arun.kulkarni@univ.edu admin123 >/dev/null

TODAY=$(day 0); FROM=$(day -6); TO=$(day 7)
leave() { echo "{\"startDate\":\"$1\",\"endDate\":\"$2\",\"reason\":\"$3\"}"; }

# --- Asking for leave ---
expect "reason required"                       400 "$(post fac "$(leave "$FROM" "$TO" ' ')" /api/faculty-leaves)"
expect "end before start refused"              400 "$(post fac "$(leave "$TO" "$FROM" 'Fever')" /api/faculty-leaves)"
expect "start older than the entry window"     400 "$(post fac "$(leave "$(day -8)" "$TO" 'Fever')" /api/faculty-leaves)"
expect "more than 60 days refused"             400 "$(post fac "$(leave "$TODAY" "$(day 61)" 'Long')" /api/faculty-leaves)"
expect "students can't ask"                    403 "$(post stu "$(leave "$FROM" "$TO" 'Fever')" /api/faculty-leaves)"
expect "HOD can't ask here"                    403 "$(post hod "$(leave "$FROM" "$TO" 'Fever')" /api/faculty-leaves)"
LID=$(curl -s -b "$JAR/fac" "${J[@]}" -d "$(leave "$FROM" "$TO" 'Fever')" "$BASE/api/faculty-leaves" | json "d.get('leave',{}).get('id','')")
expect "teacher asks for leave"                yes "$( [ -n "$LID" ] && echo yes || echo no)"
expect "overlapping leave refused"             409 "$(post fac "$(leave "$TODAY" "$TODAY" 'Again')" /api/faculty-leaves)"
expect "HOD is notified"                       True "$(get hod /api/notifications | json "any('Teacher leave' in n['title'] for n in d['items'])")"
expect "HOD sees it"                           True "$(get hod /api/faculty-leaves | json "any(l['id']=='$LID' for l in d['leaves'])")"
expect "other teacher doesn't see it"          False "$(get fac2 /api/faculty-leaves | json "any(l['id']=='$LID' for l in d['leaves'])")"

# --- The HOD's cover plan ---
# Section B on Wednesday P4, when Anita teaches DBMS: covering it would clash.
expect "admin adds a Wednesday P4 slot"        201 "$(post adm '{"sectionId":"sec-ds-b","day":3,"period":4,"periods":1,"room":"B-201"}' /api/admin/timetable)"
PLAN=$(get hod "/api/faculty-leaves/$LID")
clashes() { echo "$PLAN" | json "next(c['clashes']['user-faculty-2'] for c in d['classes'] if c['sectionId']=='$1')"; }
expect "plan flags Anita's clash in Section B" True "$(clashes sec-ds-b | python3 -c "import sys;print('CS-302' in sys.stdin.read())")"
expect "no clash for Section A"                "[]" "$(clashes sec-ds-a)"
expect "plan lists Rajesh's classes"           True "$(echo "$PLAN" | json "{'sec-ds-a','sec-ds-b'} <= {c['sectionId'] for c in d['classes']}")"
expect "plan shows sec-ds-a's open draft"      True "$(echo "$PLAN" | json "next(c['openDraft'] for c in d['classes'] if c['sectionId']=='sec-ds-a')")"
expect "candidates: other teachers only"       "['user-faculty-2']" "$(echo "$PLAN" | json "[c['id'] for c in d['candidates']]")"
expect "teachers can't open the plan"          403 "$(code -b "$JAR/fac" "$BASE/api/faculty-leaves/$LID")"
CLASSES=$(echo "$PLAN" | json "' '.join(c['sectionId'] for c in d['classes'])")
cover() { # sectionId=substitute pairs for sec-ds-a; every other class gets none
  python3 -c "import json,sys;print(json.dumps([{'sectionId':s,'substituteId':('$1' if s=='sec-ds-a' else None)} for s in sys.argv[1:]]))" $CLASSES
}

# --- Before approval ---
expect "no cover before approval"              403 "$(post fac2 "{\"sectionId\":\"sec-ds-a\",\"lectureDate\":\"$TODAY\"}" /api/sessions)"

# --- Deciding ---
review() { post hod "{\"status\":\"$1\",\"reviewComments\":\"$2\",\"cover\":$3}" "/api/faculty-leaves/$LID/review"; }
expect "reject needs a reason"                 400 "$(review REJECTED '' '[]')"
expect "every class needs a choice"            400 "$(review APPROVED '' '[{"sectionId":"sec-ds-a","substituteId":"user-faculty-2"}]')"
expect "HOD can't be the substitute"           400 "$(review APPROVED '' "$(cover user-hod-1)")"
expect "teacher can't cover themself"          400 "$(review APPROVED '' "$(cover user-faculty-1)")"
expect "unknown substitute refused"            400 "$(review APPROVED '' "$(cover nobody)")"
expect "teachers can't decide"                 403 "$(post fac "{\"status\":\"APPROVED\",\"cover\":$(cover user-faculty-2)}" "/api/faculty-leaves/$LID/review")"
# Submissions tab before the decision: Rajesh owes his classes' unentered lectures.
mon() { echo "$1" | json "$2"; }
inleave() { echo "len([m for m in d['missing'] if m['date']>='$FROM' and $1])"; }
BEFORE=$(get hod /api/monitoring)
expect "HOD approves with a substitute"        200 "$(review APPROVED 'Get well soon' "$(cover user-faculty-2)")"
AFTER=$(get hod /api/monitoring)
B_OFF=$(mon "$BEFORE" "$(inleave "m['sectionId']!='sec-ds-a' and m['facultyId']=='user-faculty-1'")")
B_A=$(mon "$BEFORE" "$(inleave "m['sectionId']=='sec-ds-a'")")
expect "leave dates have lectures to check"    yes "$( [ "$B_OFF" -gt 0 ] && [ "$B_A" -gt 0 ] && echo yes || echo "no ($B_OFF, $B_A)")"
expect "uncovered classes no longer missing"   0 "$(mon "$AFTER" "$(inleave "m['sectionId']!='sec-ds-a' and m['facultyId']=='user-faculty-1'")")"
expect "...counted as not held instead"        "$B_OFF" "$(mon "$AFTER" "d['notHeld']")"
expect "covered class owed by the substitute"  "$B_A" "$(mon "$AFTER" "$(inleave "m['sectionId']=='sec-ds-a' and m['facultyId']=='user-faculty-2' and m.get('coveringFor')=='Prof. Rajesh Sharma'")")"
expect "days before the leave unchanged"       "$(mon "$BEFORE" "len([m for m in d['missing'] if m['date']<'$FROM'])")" "$(mon "$AFTER" "len([m for m in d['missing'] if m['date']<'$FROM'])")"
expect "second decision refused"               409 "$(review REJECTED 'x' '[]')"
expect "approved leave can't be withdrawn"     409 "$(code -b "$JAR/fac" -X DELETE "$BASE/api/faculty-leaves/$LID")"
expect "cover saved per class"                 "user-faculty-2 None" "$(get fac /api/faculty-leaves | json "' '.join(str(next(c.get('substituteId') for c in l['cover'] if c['sectionId']==s)) for l in d['leaves'] if l['id']=='$LID' for s in ('sec-ds-a','sec-ds-b'))")"
expect "substitute is notified"                True "$(get fac2 /api/notifications | json "any('covering' in n['title'] for n in d['items'])")"
expect "substitute sees the cover"             True "$(get fac2 /api/faculty-leaves | json "any(c['sectionId']=='sec-ds-a' for c in d['covers'])")"
expect "audit log has the approval"            True "$(get adm /api/audit-logs | json "any(l['action']=='FACULTY_LEAVE_APPROVED' and l['entityId']=='$LID' for l in d['logs'])")"

# --- The substitute takes attendance ---
expect "class without cover refused"           403 "$(post fac2 "{\"sectionId\":\"sec-ds-b\",\"lectureDate\":\"$TODAY\"}" /api/sessions)"
expect "date outside the leave refused"        403 "$(post fac2 "{\"sectionId\":\"sec-ds-a\",\"lectureDate\":\"$(day -7)\"}" /api/sessions)"
R=$(curl -s -b "$JAR/fac2" "${J[@]}" -d "{\"sectionId\":\"sec-ds-a\",\"lectureDate\":\"$TODAY\"}" "$BASE/api/sessions" -w '\n%{http_code}')
expect "teacher's open draft blocks the substitute" 409 "$(echo "$R" | tail -1)"
expect "...without pointing at that draft"     None "$(echo "$R" | head -1 | json "d.get('draftId')")"

# Rajesh submits his draft, then Anita can start one. Holidays refuse a date, so try the leave's days.
DRAFT=$(get fac "/api/sessions?isLocked=false" | json "next(x['id'] for x in d['sessions'] if x['sectionId']=='sec-ds-a')")
RECS=$(get fac "/api/sessions/$DRAFT" | json "json.dumps(d['session']['records'])")
expect "teacher submits their draft"           200 "$(post fac "{\"records\":$RECS}" "/api/sessions/$DRAFT/submit")"
SUBS=""
for n in 0 -1 -2 -3 -4 -5 -6; do
  R=$(curl -s -b "$JAR/fac2" "${J[@]}" -d "{\"sectionId\":\"sec-ds-a\",\"lectureDate\":\"$(day $n)\",\"sessionTitle\":\"Covered\"}" "$BASE/api/sessions" -w '\n%{http_code}')
  if [ "$(echo "$R" | tail -1)" = 201 ]; then SUBS=$(echo "$R" | head -1 | json "d['session']['id']"); break; fi
done
expect "substitute starts a lecture"           yes "$( [ -n "$SUBS" ] && echo yes || echo no)"
expect "lecture stays the class teacher's"     "user-faculty-1 user-faculty-2 Dr. Anita Desai" "$(get fac2 "/api/sessions/$SUBS" | json "' '.join([d['session']['facultyId'], d['session']['substituteId'], d['session']['substituteName']])")"
expect "teacher sees the covered lecture"      True "$(get fac /api/sessions | json "any(s['id']=='$SUBS' for s in d['sessions'])")"
expect "substitute sees it in their list"      True "$(get fac2 /api/sessions | json "any(s['id']=='$SUBS' for s in d['sessions'])")"
RECS=$(get fac2 "/api/sessions/$SUBS" | json "json.dumps(d['session']['records'])")
expect "substitute saves the draft"            200 "$(post fac2 "{\"records\":$RECS}" "/api/sessions/$SUBS/draft")"
expect "substitute submits it"                 200 "$(post fac2 "{\"records\":$RECS}" "/api/sessions/$SUBS/submit")"
expect "submitted by the substitute"           user-faculty-2 "$(get fac "/api/sessions/$SUBS" | json "d['session']['submittedBy']")"

# --- Attendance only ---
STU=$(echo "$RECS" | json "d[0]['studentId']")
FIX="{\"changes\":[{\"studentId\":\"$STU\",\"to\":\"ABSENT\"}],\"reason\":\"Was not there\"}"
expect "substitute can't request a correction" 403 "$(post fac2 "$FIX" "/api/sessions/$SUBS/corrections")"
expect "class teacher can request one"         201 "$(post fac "$FIX" "/api/sessions/$SUBS/corrections")"
expect "substitute can't add marks"            403 "$(post fac2 "{\"sectionId\":\"sec-ds-a\",\"title\":\"Quiz\",\"component\":\"Quiz\",\"date\":\"$TODAY\",\"maxMarks\":10}" /api/assessments)"
expect "substitute can't set assignments"      403 "$(post fac2 "{\"sectionId\":\"sec-ds-a\",\"title\":\"HW\",\"dueAt\":\"$(day 3)T10:00:00Z\"}" /api/assignments)"

# --- Withdrawing ---
L2=$(curl -s -b "$JAR/fac" "${J[@]}" -d "$(leave "$(day 30)" "$(day 31)" 'Conference')" "$BASE/api/faculty-leaves" | json "d.get('leave',{}).get('id','')")
expect "others can't withdraw it"              404 "$(code -b "$JAR/fac2" -X DELETE "$BASE/api/faculty-leaves/$L2")"
expect "teacher withdraws a pending request"   200 "$(code -b "$JAR/fac" -X DELETE "$BASE/api/faculty-leaves/$L2")"
expect "withdrawn request can't be approved"   409 "$(post hod '{"status":"REJECTED","reviewComments":"x"}' "/api/faculty-leaves/$L2/review")"

exit $fail
