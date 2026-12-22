#!/usr/bin/env bash
# Semester rollover checks. Rollover closes the seeded semester, so run this LAST,
# on a freshly reset database (it breaks the assumptions of the other scripts):
#   bun run db:reset --yes && bun run dev   (in another terminal)
#   bash scripts/rollover-check.sh [base_url]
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

login adm arun.kulkarni@univ.edu admin123 >/dev/null
login fac rajesh.sharma@univ.edu faculty123 >/dev/null
login stu devendra.joshi@univ.edu student123 >/dev/null
login hod sunita.rao@univ.edu hod123 >/dev/null

# --- Next semester ---
expect "preview needs an upcoming semester"   409 "$(code -b "$JAR/adm" "$BASE/api/admin/rollover")"
expect "faculty can't create semesters"       403 "$(post fac '{"name":"Semester 6","academicSession":"2026-27","startDate":"2027-01-04","endDate":"2027-05-31"}' /api/admin/terms)"
expect "end before start refused"             400 "$(post adm '{"name":"Semester 6","academicSession":"2026-27","startDate":"2027-05-31","endDate":"2027-01-04"}' /api/admin/terms)"
expect "start inside current semester refused" 400 "$(post adm '{"name":"Semester 6","academicSession":"2026-27","startDate":"2026-01-01","endDate":"2027-05-31"}' /api/admin/terms)"
TERM=$(curl -s -b "$JAR/adm" "${J[@]}" -d '{"name":"Semester 6","academicSession":"2026-27","startDate":"2027-01-04","endDate":"2027-05-31"}' "$BASE/api/admin/terms" | json "d.get('term',{}).get('id','')")
expect "admin creates the upcoming semester"  yes "$( [ -n "$TERM" ] && echo yes || echo no)"
expect "only one upcoming semester"           409 "$(post adm '{"name":"Semester 7","academicSession":"2027-28","startDate":"2027-07-01","endDate":"2027-12-31"}' /api/admin/terms)"

# New semester's classes, built before rollover (subject CS-303).
newsec() { curl -s -b "$JAR/adm" "${J[@]}" -d "$1" "$BASE/api/admin/sections" | json "d.get('section',{}).get('id','')"; }
N_A=$(newsec "{\"trimesterId\":\"$TERM\",\"courseId\":\"course-os\",\"kind\":\"THEORY\",\"divisions\":[\"6CEA\"],\"name\":\"Section A (Computer-A)\",\"facultyId\":\"user-faculty-1\"}")
N_B=$(newsec "{\"trimesterId\":\"$TERM\",\"courseId\":\"course-os\",\"kind\":\"THEORY\",\"divisions\":[\"6CEB\"],\"name\":\"Section B (Computer-B)\",\"facultyId\":\"user-faculty-2\"}")
N_L=$(newsec "{\"trimesterId\":\"$TERM\",\"courseId\":\"course-os\",\"kind\":\"LAB\",\"divisions\":[\"6CEA\"],\"batch\":\"A1\",\"name\":\"Lab batch A1 (Computer-A)\",\"facultyId\":\"user-faculty-1\"}")
expect "classes created in the upcoming semester" yes "$( [ -n "$N_A" ] && [ -n "$N_B" ] && [ -n "$N_L" ] && echo yes || echo no)"
expect "teacher doesn't see next semester yet" False "$(curl -s -b "$JAR/fac" "$BASE/api/meta" | json "any(s['id']=='$N_A' for s in d['sections'])")"
expect "admin sees both semesters' classes"   True "$(curl -s -b "$JAR/adm" "$BASE/api/meta" | json "any(s['id']=='$N_A' for s in d['sections']) and any(s['id']=='sec-ds-a' for s in d['sections'])")"

# A combined 5CEA+5CEB class with a 5CEA-only student must not make them 5CEB.
COMB=$(newsec '{"courseId":"course-os","kind":"THEORY","divisions":["5CEA","5CEB"],"name":"5CEA + 5CEB","facultyId":"user-faculty-2"}')
NEW_STU='{"enrollmentNumber":"CS-2026-099","fullName":"Kabir Shah","email":"kabir.shah@univ.edu"}'
expect "new student imported into 5CEA"       200 "$(post adm "{\"sectionId\":\"sec-ds-a\",\"isPreviewOnly\":false,\"students\":[$NEW_STU]}" /api/admin/import)"
expect "and into the combined 5CEA+5CEB class" 200 "$(post adm "{\"sectionId\":\"$COMB\",\"isPreviewOnly\":false,\"students\":[$NEW_STU]}" /api/admin/import)"
OLD_SLOT=$(curl -s -b "$JAR/adm" "$BASE/api/timetable" | json "[s['id'] for s in d['slots'] if s['sectionId']=='sec-ds-a'][0]")

# --- Preview ---
P=$(curl -s -b "$JAR/adm" "$BASE/api/admin/rollover")
expect "divisions mapped by bumping the number" "5CEA>6CEA 5CEB>6CEB" "$(echo "$P" | json "' '.join(x['from']+'>'+x['suggested'] for x in d['divisions'])")"
expect "preview reports the open draft"       True "$(echo "$P" | json "d['openDrafts']>0")"
HELD=stu-15  # Divya Sharma, 5CEA only
MAP='{"5CEA":"6CEA","5CEB":"6CEB"}'
expect "rollover refused while drafts are open" 409 "$(post adm "{\"mapping\":$MAP,\"heldBack\":[\"$HELD\"]}" /api/admin/rollover)"

# Submit the seeded draft so the semester can close.
DRAFT=$(curl -s -b "$JAR/fac" "$BASE/api/sessions?isLocked=false" | json "d['sessions'][0]['id']")
RECS=$(curl -s -b "$JAR/fac" "$BASE/api/sessions/$DRAFT" | json "json.dumps({'records': d['session']['records']})")
expect "teacher submits the open draft"       200 "$(post fac "$RECS" "/api/sessions/$DRAFT/submit")"
expect "preview reports the pending leave"    True "$(curl -s -b "$JAR/adm" "$BASE/api/admin/rollover" | json "d['pendingLeaves']>0")"
expect "rollover refused while a leave is pending" 409 "$(post adm "{\"mapping\":$MAP}" /api/admin/rollover)"
expect "HOD decides the pending leave"        200 "$(post hod '{"status":"APPROVED","reviewComments":"ok"}' /api/leaves/leave-1/review)"
OLD_LOCKED=$(curl -s -b "$JAR/fac" "$BASE/api/sessions?isLocked=true" | json "d['sessions'][0]['id']")

# A correction waiting for the HOD blocks rollover until it is decided.
CORR_BODY=$(curl -s -b "$JAR/fac" "$BASE/api/sessions/$OLD_LOCKED" | json "json.dumps({'changes':[{'studentId':r['studentId'],'to':'ABSENT' if r['status']!='ABSENT' else 'PRESENT'} for r in d['session']['records'][:1]],'reason':'Roll call mix-up'})")
CORR=$(curl -s -b "$JAR/fac" "${J[@]}" -d "$CORR_BODY" "$BASE/api/sessions/$OLD_LOCKED/corrections" | json "d.get('correction',{}).get('id','')")
expect "teacher requests a correction"        yes "$( [ -n "$CORR" ] && echo yes || echo no)"
expect "preview reports the pending correction" 1 "$(curl -s -b "$JAR/adm" "$BASE/api/admin/rollover" | json "d['pendingCorrections']")"
expect "rollover refused while a correction is pending" 409 "$(post adm "{\"mapping\":$MAP}" /api/admin/rollover)"
expect "HOD rejects the correction"           200 "$(post hod '{"status":"REJECTED","reviewComments":"Ask again next term"}' /api/corrections/$CORR/review)"

expect "faculty can't roll over"              403 "$(post fac "{\"mapping\":$MAP}" /api/admin/rollover)"
expect "every division needs a mapping"       400 "$(post adm '{"mapping":{"5CEA":"6CEA"}}' /api/admin/rollover)"
expect "unplaced students refused (no 7CEA classes)" 409 "$(post adm '{"mapping":{"5CEA":"7CEA","5CEB":"6CEB"}}' /api/admin/rollover)"
# Published marks and an assignment in the old semester, to look back at later.
TODAY=$(TZ=Asia/Kolkata date +%F); DUE=$(date -u -d '+7 days' +%Y-%m-%dT%H:%M:%S.000Z)
AID=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Mid-sem 1","component":"Mid-semester exam","date":"'$TODAY'","maxMarks":30}' "$BASE/api/assessments" | json "d['assessment']['id']")
ENTRIES=$(curl -s -b "$JAR/fac" "$BASE/api/assessments/$AID" | json "json.dumps({'entries':[{'studentId':e['studentId'],'marks':12,'absent':False} for e in d['assessment']['entries']]})")
code -b "$JAR/fac" -X PUT "${J[@]}" -d "$ENTRIES" "$BASE/api/assessments/$AID" >/dev/null
code -b "$JAR/fac" -X POST "$BASE/api/assessments/$AID/submit" >/dev/null
code -b "$JAR/hod" "${J[@]}" -d '{"decision":"APPROVE"}' "$BASE/api/assessments/$AID/review" >/dev/null
expect "old-semester marks published"         PUBLISHED "$(curl -s -b "$JAR/fac" "$BASE/api/assessments/$AID" | json "d['assessment']['status']")"
ASG=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Linked list worksheet","dueAt":"'$DUE'"}' "$BASE/api/assignments" | json "d['assignment']['id']")
expect "old-semester assignment published"    yes "$( [ -n "$ASG" ] && echo yes || echo no)"

# Past-semester view: a copy of a cookie jar plus the view cookie.
viewing() { cp "$JAR/$1" "$JAR/$1-v"; printf 'localhost\tFALSE\t/\tFALSE\t0\tamsys_view_term\t%s\n' "$2" >> "$JAR/$1-v"; echo "$JAR/$1-v"; }
STU_TOTAL=$(curl -s -b "$JAR/stu" "$BASE/api/student/summary" | json "d['summary']['totalPeriods']")
FAC_LECTURES=$(curl -s -b "$JAR/fac" "$BASE/api/sessions" | json "len(d['sessions'])")
expect "seed gives the student and teacher records" True "$(python3 -c "print($STU_TOTAL > 0 and $FAC_LECTURES > 0)")"
expect "an upcoming semester can't be viewed" None "$(curl -s -b "$(viewing stu "$TERM")" "$BASE/api/terms" | json "d['viewing']")"
expect "the current semester isn't a 'past' view" None "$(curl -s -b "$(viewing stu tri-2026-t2)" "$BASE/api/terms" | json "d['viewing']")"

R=$(curl -s -b "$JAR/adm" "${J[@]}" -d "{\"mapping\":$MAP,\"heldBack\":[\"$HELD\"]}" "$BASE/api/admin/rollover")
expect "rollover runs"                        True "$(echo "$R" | json "d.get('promoted',0)>0 and d['heldBack']==1")"

# --- After rollover ---
expect "old semester completed, new one active" "COMPLETED ACTIVE" "$(curl -s -b "$JAR/adm" "$BASE/api/admin/terms" | json "' '.join(next(t['status'] for t in d['terms'] if t['id']==i) for i in ['tri-2026-t2','$TERM'])")"
# Seed: 15 students in 5CEA plus Kabir (one held back), 10 of them also in 5CEB, 4 in lab batch A1.
# Kabir sat in the combined class but is 5CEA, so 6CEB stays at 10.
expect "rosters: 6CEA minus held-back, 6CEB, lab A1 only" "15 10 4" "$(curl -s -b "$JAR/adm" "$BASE/api/meta" | json "' '.join(str(next(s['studentCount'] for s in d['sections'] if s['id']==i)) for i in ['$N_A','$N_B','$N_L'])")"
expect "student's profile lists the new classes" True "$(curl -s -b "$JAR/stu" "$BASE/api/auth/me" | json "all(i in d['user']['studentProfile']['enrolledSections'] for i in ['$N_A','$N_B','$N_L'])")"
expect "teacher sees only new classes"        "['$N_A', '$N_L']" "$(curl -s -b "$JAR/fac" "$BASE/api/meta" | json "sorted(s['id'] for s in d['sections'] if s['facultyId']=='user-faculty-1')")"
expect "old lectures leave the lecture list"  0 "$(curl -s -b "$JAR/fac" "$BASE/api/sessions" | json "len(d['sessions'])")"
expect "student percentage starts fresh"      0 "$(curl -s -b "$JAR/stu" "$BASE/api/student/summary" | json "d['summary']['totalPeriods']")"
expect "past lecture still readable by id"    200 "$(code -b "$JAR/fac" "$BASE/api/sessions/$OLD_LOCKED")"

# Old classes are read-only.
expect "no lecture in a finished semester"    409 "$(post fac '{"sectionId":"sec-ds-a","lectureDate":"'"$(TZ=Asia/Kolkata date +%F)"'"}' /api/sessions)"
expect "no marks in a finished semester"      409 "$(post fac '{"sectionId":"sec-ds-a","title":"Late","component":"Quiz","date":"'"$(TZ=Asia/Kolkata date +%F)"'","maxMarks":10}' /api/assessments)"
expect "no assignment in a finished semester" 409 "$(post fac '{"sectionId":"sec-ds-a","title":"Late","dueAt":"2099-01-01T10:00:00.000Z"}' /api/assignments)"
expect "no timetable slot for an old class"   409 "$(post adm '{"sectionId":"sec-ds-a","day":2,"period":6}' /api/admin/timetable)"
expect "no removing an old class's slot"     409 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/admin/timetable/$OLD_SLOT")"
expect "no import into an old class"          409 "$(post adm '{"sectionId":"sec-ds-a","isPreviewOnly":true,"students":[]}' /api/admin/import)"
expect "no class created in a finished semester" 409 "$(post adm '{"trimesterId":"tri-2026-t2","courseId":"course-os","kind":"THEORY","divisions":["5CEA"],"name":"X","facultyId":"user-faculty-1"}' /api/admin/sections)"

# The new semester works, and last term's timetable doesn't clash with it.
expect "Monday P1 free again for the new class" 201 "$(post adm "{\"sectionId\":\"$N_A\",\"day\":1,\"period\":1,\"room\":\"A-101\"}" /api/admin/timetable)"
expect "lecture in the new semester"          201 "$(post fac "{\"sectionId\":\"$N_A\",\"lectureDate\":\"$(TZ=Asia/Kolkata date +%F)\"}" /api/sessions)"
# --- Looking back at the finished semester ---
expect "student can pick both semesters"      "ACTIVE COMPLETED" "$(curl -s -b "$JAR/stu" "$BASE/api/terms" | json "' '.join(t['status'] for t in d['terms'])")"
OLD_STU=$(viewing stu tri-2026-t2); OLD_FAC=$(viewing fac tri-2026-t2); OLD_ADM=$(viewing adm tri-2026-t2)
expect "view cookie honoured for a past semester" tri-2026-t2 "$(curl -s -b "$OLD_STU" "$BASE/api/terms" | json "d['viewing']")"
expect "student sees last semester's attendance again" "$STU_TOTAL" "$(curl -s -b "$OLD_STU" "$BASE/api/student/summary" | json "d['summary']['totalPeriods']")"
expect "teacher sees last semester's lectures again" "$FAC_LECTURES" "$(curl -s -b "$OLD_FAC" "$BASE/api/sessions" | json "len(d['sessions'])")"
expect "teacher's class list is last semester's" "True False" "$(curl -s -b "$OLD_FAC" "$BASE/api/meta" | json "str(any(s['id']=='sec-ds-a' for s in d['sections']))+' '+str(any(s['id']=='$N_A' for s in d['sections']))")"
expect "admin sees only last semester's classes" False "$(curl -s -b "$OLD_ADM" "$BASE/api/meta" | json "any(s['trimesterId']!='tri-2026-t2' for s in d['sections'])")"
hasmark() { curl -s -b "$1" "$BASE/api/student/marks" | json "any(i['id']=='$AID' for s in d['subjects'] for i in s['items'])"; }
hasasg() { curl -s -b "$1" "$BASE/api/assignments" | json "any(a['id']=='$ASG' for a in d['assignments'])"; }
expect "student's old marks: past view only"  "False True" "$(hasmark "$JAR/stu") $(hasmark "$OLD_STU")"
expect "student's old assignment: past view only" "False True" "$(hasasg "$JAR/stu") $(hasasg "$OLD_STU")"
expect "no submitting to a finished semester" False "$(curl -s -b "$OLD_STU" "$BASE/api/assignments/$ASG" | json "d['canSubmit']")"
expect "teacher opens an old class's marks by class" True "$(curl -s -b "$JAR/fac" "$BASE/api/assessments?sectionId=sec-ds-a" | json "any(a['id']=='$AID' for a in d['assessments'])")"
OLD_HOD=$(viewing hod tri-2026-t2)
expect "HOD's old marks: past view only"      "False True" "$(curl -s -b "$JAR/hod" "$BASE/api/assessments" | json "any(a['id']=='$AID' for a in d['assessments'])") $(curl -s -b "$OLD_HOD" "$BASE/api/assessments" | json "any(a['id']=='$AID' for a in d['assessments'])")"
expect "official report names the old semester" "Semester 5 (odd term 2026-27)" "$(curl -s -b "$JAR/adm" "$BASE/api/reports/university?courseId=course-ds&sectionId=sec-ds-a" | json "d['institution']['term']")"
expect "a made-up semester falls back to current" 0 "$(curl -s -b "$(viewing stu nope)" "$BASE/api/student/summary" | json "d['summary']['totalPeriods']")"
expect "viewing doesn't reopen writes"        409 "$(code -b "$OLD_FAC" "${J[@]}" -d '{"sectionId":"sec-ds-a","lectureDate":"'"$(TZ=Asia/Kolkata date +%F)"'"}' "$BASE/api/sessions")"
expect "signing in again clears the view"     yes "$(curl -s -D - -o /dev/null -b "$OLD_STU" "${J[@]}" -d '{"email":"devendra.joshi@univ.edu","password":"student123"}' "$BASE/api/auth/login" | grep -qi '^set-cookie: amsys_view_term=;' && echo yes || echo no)"

expect "second rollover needs a new semester" 409 "$(post adm "{\"mapping\":{\"6CEA\":\"7CEA\",\"6CEB\":\"7CEB\"}}" /api/admin/rollover)"

exit $fail
