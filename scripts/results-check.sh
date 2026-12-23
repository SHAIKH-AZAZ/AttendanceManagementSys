#!/usr/bin/env bash
# Results and SGPA checks. Needs a freshly reset database:
#   bun run db:reset --yes && bun run dev   (in another terminal)
#   bash scripts/results-check.sh [base_url]
# Data Structures (CS-301, 4 credits) has a theory class and a lab; DBMS (CS-302, 4 credits) one class.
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

login adm arun.kulkarni@univ.edu admin123 >/dev/null
login fac rajesh.sharma@univ.edu faculty123 >/dev/null
login fac2 anita.desai@univ.edu faculty123 >/dev/null
login hod sunita.rao@univ.edu hod123 >/dev/null
login stu devendra.joshi@univ.edu student123 >/dev/null   # stu-4

TODAY=$(python3 -c "import datetime as t;print(t.datetime.now(t.timezone(t.timedelta(hours=5,minutes=30))).date())")
read -r TERM TERM_END <<<"$(get adm /api/meta | json "' '.join(next([t['id'],t['endDate']] for t in d['trimesters'] if t['status']=='ACTIVE'))")"
preview() { get adm "/api/admin/results?termId=$TERM"; }
# Result of one student in the preview: field `f` of the result, or of subject `c`.
res() { preview | json "next(r for r in d['results'] if r['studentId']=='$1')$2"; }
grade() { res "$1" "['subjects'][[s['code'] for s in next(r for r in d['results'] if r['studentId']=='$1')['subjects']].index('$2')]['$3']"; }
sgpa() { preview | json "(lambda x: 'None' if x is None else '%.2f' % x)(next(r for r in d['results'] if r['studentId']=='$1')['sgpa'])"; }

# Publish marks: section, title, max, then studentId=marks pairs (A = absent); others get $DEFAULT.
publish() {
  local who=$1 sec=$2 title=$3 max=$4; shift 4
  local aid entries
  aid=$(curl -s -b "$JAR/$who" "${J[@]}" -d "{\"sectionId\":\"$sec\",\"title\":\"$title\",\"component\":\"Other\",\"date\":\"$TODAY\",\"maxMarks\":$max}" "$BASE/api/assessments" | json "d['assessment']['id']")
  entries=$(curl -s -b "$JAR/$who" "$BASE/api/assessments/$aid" | python3 -c "
import sys,json
given=dict(a.split('=') for a in sys.argv[1:])
es=json.load(sys.stdin)['assessment']['entries']
def e(x):
  v=given.get(x['studentId'],'$DEFAULT')
  return {'studentId':x['studentId'],'marks':None if v=='A' else float(v),'absent':v=='A'}
print(json.dumps({'entries':[e(x) for x in es]}))" "$@")
  code -b "$JAR/$who" -X PUT "${J[@]}" -d "$entries" "$BASE/api/assessments/$aid" >/dev/null
  code -b "$JAR/$who" -X POST "$BASE/api/assessments/$aid/submit" >/dev/null
  code -b "$JAR/hod" "${J[@]}" -d '{"decision":"APPROVE"}' "$BASE/api/assessments/$aid/review"
}

# --- Access ---
for who in fac hod stu; do
  expect "$who can't preview results"          403 "$(code -b "$JAR/$who" "$BASE/api/admin/results?termId=$TERM")"
  expect "$who can't declare"                  403 "$(post "$who" "{\"termId\":\"$TERM\"}" /api/admin/results)"
done
expect "staff can't open student results"      403 "$(code -b "$JAR/fac" "$BASE/api/student/results")"
expect "nothing for students before declaring" 0 "$(get stu /api/student/results | json "len(d['results'])")"
expect "unknown semester"                      404 "$(code -b "$JAR/adm" "$BASE/api/admin/results?termId=nope")"

# --- Theory and lab marks are one subject ---
DEFAULT=15
expect "DS theory marks published"             200 "$(publish fac sec-ds-a 'Mid-sem' 30 stu-1=30 stu-2=25.5 stu-3=A stu-4=20)"
DEFAULT=10
expect "DS lab marks published"                200 "$(publish fac sec-ds-lab-a1 'Practical' 20 stu-1=20 stu-2=20 stu-3=8 stu-4=15)"
expect "DS: theory + lab summed"               "50 50" "$(grade stu-1 CS-301 obtained) $(grade stu-1 CS-301 max)"
expect "subject without marks: not graded"     None "$(grade stu-1 CS-302 grade)"
expect "...so no SGPA yet"                     None "$(sgpa stu-1)"

DEFAULT=10
expect "DBMS marks published"                  200 "$(publish fac2 sec-dbms-a 'Quiz' 20 stu-1=17 stu-2=16.9 stu-3=7 stu-4=6.9)"

# --- Unpublished marks block declaring ---
DRAFT=$(curl -s -b "$JAR/fac" "${J[@]}" -d "{\"sectionId\":\"sec-ds-b\",\"title\":\"Unit test\",\"component\":\"Other\",\"date\":\"$TODAY\",\"maxMarks\":10}" "$BASE/api/assessments" | json "d['assessment']['id']")
expect "preview counts the draft"              1 "$(preview | json "d['unpublished']")"
expect "declaring refused while unpublished"   409 "$(post adm "{\"termId\":\"$TERM\"}" /api/admin/results)"
code -b "$JAR/fac" -X DELETE "$BASE/api/assessments/$DRAFT" >/dev/null
expect "draft gone: nothing unpublished"       0 "$(preview | json "d['unpublished']")"

# --- Detention: the HOD finalises Data Structures only ---
expect "HOD finalises DS detention"            201 "$(post hod "{\"courseId\":\"course-ds\",\"trimesterId\":\"$TERM\"}" /api/detention)"
DET=$(get hod /api/detention | json "' '.join(s['studentId'] for x in d['subjects'] if x['courseId']=='course-ds' for s in (x.get('finalised') or {}).get('students',[]))")
expect "someone is detained in DS"             yes "$( [ -n "$DET" ] && echo yes || echo no)"
expect "DBMS flagged: no detention list"       "['CS-302']" "$(preview | json "d['noDetentionList']")"

# --- Grades: exact boundaries, absent, detention ---
# Expected DS and DBMS grades, and SGPA, before detention: (DS %, DBMS %)
#   stu-1 (100, 85 exactly) AA AA 10.0 · stu-2 (91, 84.5) AA AB 9.5
#   stu-3 (16 with an absent, 35 exactly) FF DD 2.0 · stu-4 (70, 34.5) BB FF 4.0 · stu-5 (50, 50) CC CC 6.0
for row in "stu-1 AA AA 10.00" "stu-2 AA AB 9.50" "stu-3 FF DD 2.00" "stu-4 BB FF 4.00" "stu-5 CC CC 6.00"; do
  read -r S DS DB SG <<<"$row"
  if [[ " $DET " == *" $S "* ]]; then
    DS=FF
    SG=$(python3 -c "print('%.2f' % ((0*4+{'AA':10,'AB':9,'BB':8,'BC':7,'CC':6,'CD':5,'DD':4,'FF':0}['$DB']*4)/8))")
    expect "$S detained in DS: FF, marked"     "FF True" "$(grade "$S" CS-301 grade) $(grade "$S" CS-301 detained)"
  else
    expect "$S DS grade"                       "$DS" "$(grade "$S" CS-301 grade)"
  fi
  expect "$S DBMS grade"                       "$DB" "$(grade "$S" CS-302 grade)"
  expect "$S SGPA"                             "$SG" "$(sgpa "$S")"
done
expect "85% exactly stays 85"                  85 "$(grade stu-1 CS-302 percentage)"
expect "84.5% stays 84.5 (AB, not rounded up)" 84.5 "$(grade stu-2 CS-302 percentage)"
expect "credits counted once per subject"      8 "$(res stu-1 "['credits']")"

# --- Declaring ---
BEFORE=$(sgpa stu-4)
expect "admin declares"                        200 "$(post adm "{\"termId\":\"$TERM\"}" /api/admin/results)"
expect "second declaration refused"            409 "$(post adm "{\"termId\":\"$TERM\"}" /api/admin/results)"
expect "preview now shows it declared"         True "$(preview | json "d['declared']")"
expect "audit log has the declaration"         True "$(get adm /api/audit-logs | json "any(l['action']=='RESULTS_DECLARED' and l['entityId']=='$TERM' for l in d['logs'])")"
expect "student is notified"                   True "$(get stu /api/notifications | json "any(n['title']=='Results declared' for n in d['items'])")"
MINE=$(get stu /api/student/results)
expect "student sees only their own result"    "1 stu-4" "$(echo "$MINE" | json "f\"{len(d['results'])} {' '.join({r['studentId'] for r in d['results']})}\"")"
expect "student's SGPA matches the preview"    "$BEFORE" "$(echo "$MINE" | json "'%.2f' % d['results'][0]['sgpa']")"
expect "CGPA after one semester = SGPA"        True "$(echo "$MINE" | json "d['results'][0]['cgpa']==d['results'][0]['sgpa']")"

# --- Declared results don't move ---
DEFAULT=20
expect "more DBMS marks published later"       200 "$(publish fac2 sec-dbms-a 'Quiz 2' 20)"
expect "declared result unchanged"             "$(echo "$MINE" | json "json.dumps(d['results'][0]['subjects'])")" "$(get stu /api/student/results | json "json.dumps(d['results'][0]['subjects'])")"

# --- A semester that hasn't started has no results ---
NEXT=$(python3 -c "import datetime as t;e=t.date.fromisoformat('$TERM_END');print((e+t.timedelta(days=7)).isoformat(), (e+t.timedelta(days=150)).isoformat())")
read -r NS NE <<<"$NEXT"
UP=$(curl -s -b "$JAR/adm" "${J[@]}" -d "{\"name\":\"Next semester\",\"academicSession\":\"2027-28\",\"startDate\":\"$NS\",\"endDate\":\"$NE\"}" "$BASE/api/admin/terms" | json "d.get('term',{}).get('id','')")
expect "upcoming semester: no preview"         409 "$(code -b "$JAR/adm" "$BASE/api/admin/results?termId=$UP")"
expect "upcoming semester: can't declare"      409 "$(post adm "{\"termId\":\"$UP\"}" /api/admin/results)"

exit $fail
