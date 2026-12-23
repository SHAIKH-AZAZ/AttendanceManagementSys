#!/usr/bin/env bash
# Feature checks (files, notifications, allocation, import logins).
# Run against a dev server on a freshly reset database:
#   bun run db:reset --yes && bash scripts/feature-check.sh [base_url]
set -u
BASE="${1:-http://localhost:3000}"
JAR=$(mktemp -d)
trap 'rm -rf "$JAR"' EXIT
fail=0
expect() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (expected $2, got $3)"; fail=1; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
login() { code -c "$JAR/$1" -H 'Content-Type: application/json' -d "{\"email\":\"$2\",\"password\":\"$3\"}" "$BASE/api/auth/login"; }
json() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
TODAY=$(TZ=Asia/Kolkata date +%F)

login stu devendra.joshi@univ.edu student123 >/dev/null
login stu2 aarav.patel@univ.edu student123 >/dev/null
login fac rajesh.sharma@univ.edu faculty123 >/dev/null
login hod sunita.rao@univ.edu hod123 >/dev/null
login adm arun.kulkarni@univ.edu admin123 >/dev/null

# --- Files ---
printf '%%PDF-1.4\n%% test proof\n' > "$JAR/proof.pdf"
printf 'not really a pdf' > "$JAR/fake.pdf"
expect "faculty can't upload leave proof"  403 "$(code -b "$JAR/fac" -F purpose=LEAVE_PROOF -F "file=@$JAR/proof.pdf" "$BASE/api/files")"
expect "fake PDF rejected"                 400 "$(code -b "$JAR/stu" -F purpose=LEAVE_PROOF -F "file=@$JAR/fake.pdf" "$BASE/api/files")"
FID=$(curl -s -b "$JAR/stu" -F purpose=LEAVE_PROOF -F "file=@$JAR/proof.pdf" "$BASE/api/files" | json "d['file']['id']")
expect "student uploads proof"             yes "$( [ -n "$FID" ] && echo yes || echo no)"
expect "owner can download"                200 "$(code -b "$JAR/stu" "$BASE/api/files/$FID")"
expect "other student can't download"      404 "$(code -b "$JAR/stu2" "$BASE/api/files/$FID")"
expect "HOD can't download before leave"   404 "$(code -b "$JAR/hod" "$BASE/api/files/$FID")"
expect "someone else's file can't be attached" 400 "$(code -b "$JAR/stu2" -H 'Content-Type: application/json' -d "{\"leaveType\":\"MEDICAL\",\"startDate\":\"$TODAY\",\"endDate\":\"$TODAY\",\"reason\":\"x\",\"fileId\":\"$FID\"}" "$BASE/api/leaves")"
expect "leave with own proof"              201 "$(code -b "$JAR/stu" -H 'Content-Type: application/json' -d "{\"leaveType\":\"MEDICAL\",\"startDate\":\"$TODAY\",\"endDate\":\"$TODAY\",\"reason\":\"Fever\",\"fileId\":\"$FID\"}" "$BASE/api/leaves")"
expect "HOD can download attached proof"   200 "$(code -b "$JAR/hod" "$BASE/api/files/$FID")"
expect "files require sign-in"             401 "$(code "$BASE/api/files/$FID")"

# --- Notifications ---
N=$(curl -s -b "$JAR/hod" "$BASE/api/notifications" | json "d['unread']")
expect "HOD notified of new leave"         yes "$( [ "${N:-0}" -ge 1 ] && echo yes || echo no)"
curl -s -o /dev/null -b "$JAR/hod" -H 'Content-Type: application/json' -d '{}' "$BASE/api/notifications"
expect "mark all read"                     0 "$(curl -s -b "$JAR/hod" "$BASE/api/notifications" | json "d['unread']")"

# --- Allocation ---
expect "faculty can't reallocate"          403 "$(code -b "$JAR/fac" -X PUT -H 'Content-Type: application/json' -d '{"facultyId":"user-faculty-2"}' "$BASE/api/sections/sec-ds-b/faculty")"
expect "can't allocate to a student"       400 "$(code -b "$JAR/hod" -X PUT -H 'Content-Type: application/json' -d '{"facultyId":"stu-4"}' "$BASE/api/sections/sec-ds-b/faculty")"
expect "HOD reallocates class"             200 "$(code -b "$JAR/hod" -X PUT -H 'Content-Type: application/json' -d '{"facultyId":"user-faculty-2"}' "$BASE/api/sections/sec-ds-b/faculty")"
expect "old teacher loses the class"       403 "$(code -b "$JAR/fac" -H 'Content-Type: application/json' -d "{\"sectionId\":\"sec-ds-b\",\"lectureDate\":\"$TODAY\"}" "$BASE/api/sessions")"
expect "HOD gives it back"                 200 "$(code -b "$JAR/hod" -X PUT -H 'Content-Type: application/json' -d '{"facultyId":"user-faculty-1"}' "$BASE/api/sections/sec-ds-b/faculty")"

# --- Structure ---
SUBJ="T$(date +%s)"
expect "faculty can't add subjects"        403 "$(code -b "$JAR/fac" -H 'Content-Type: application/json' -d "{\"code\":\"$SUBJ\",\"title\":\"Test\",\"credits\":4,\"departmentId\":\"dept-cs\"}" "$BASE/api/admin/courses")"
CID=$(curl -s -b "$JAR/adm" -H 'Content-Type: application/json' -d "{\"code\":\"$SUBJ\",\"title\":\"Test subject\",\"credits\":4,\"departmentId\":\"dept-cs\"}" "$BASE/api/admin/courses" | json "d['course']['id']")
expect "admin adds subject"                yes "$( [ -n "$CID" ] && echo yes || echo no)"
expect "duplicate subject rejected"        400 "$(code -b "$JAR/adm" -H 'Content-Type: application/json' -d "{\"code\":\"$SUBJ\",\"title\":\"Again\",\"credits\":4,\"departmentId\":\"dept-cs\"}" "$BASE/api/admin/courses")"
expect "admin adds lab class"              201 "$(code -b "$JAR/adm" -H 'Content-Type: application/json' -d "{\"courseId\":\"$CID\",\"kind\":\"LAB\",\"divisions\":[\"5CEA\"],\"batch\":\"A2\",\"name\":\"5CEA lab A2\",\"facultyId\":\"user-faculty-1\"}" "$BASE/api/admin/sections")"

# --- Import creates logins ---
ROLL="IMP$(date +%s)"
R=$(curl -s -b "$JAR/adm" -H 'Content-Type: application/json' -d "{\"sectionId\":\"sec-ds-b\",\"isPreviewOnly\":false,\"students\":[{\"enrollmentNumber\":\"$ROLL\",\"fullName\":\"Test Import\",\"email\":\"$(echo $ROLL | tr A-Z a-z)@univ.edu\"}]}" "$BASE/api/admin/import")
PW=$(echo "$R" | json "d['accounts'][0]['tempPassword'] if d.get('accounts') else ''")
expect "import returns a temporary password" yes "$( [ -n "$PW" ] && echo yes || echo no)"
expect "imported student can sign in"      200 "$(login imp "$(echo $ROLL | tr A-Z a-z)@univ.edu" "$PW")"

# --- Temporary passwords must be changed ---
IMP_EMAIL="$(echo $ROLL | tr A-Z a-z)@univ.edu"
login imp2 "$IMP_EMAIL" "$PW" >/dev/null # a second session, to check it is revoked
PWJ=(-H 'Content-Type: application/json')
expect "temp password blocks the API"        403 "$(code -b "$JAR/imp" "$BASE/api/student/summary")"
expect "blocked response names the reason"   PASSWORD_CHANGE_REQUIRED "$(curl -s -b "$JAR/imp" "$BASE/api/student/summary" | json "d.get('code')")"
expect "/me still answers with the flag"     True "$(curl -s -b "$JAR/imp" "$BASE/api/auth/me" | json "d['user'].get('mustChangePassword')")"
expect "wrong current password rejected"     400 "$(code -b "$JAR/imp" "${PWJ[@]}" -d '{"currentPassword":"nope","newPassword":"newpass123"}' "$BASE/api/auth/password")"
expect "short new password rejected"         400 "$(code -b "$JAR/imp" "${PWJ[@]}" -d "{\"currentPassword\":\"$PW\",\"newPassword\":\"short\"}" "$BASE/api/auth/password")"
expect "student changes password"            200 "$(code -b "$JAR/imp" -c "$JAR/imp" "${PWJ[@]}" -d "{\"currentPassword\":\"$PW\",\"newPassword\":\"newpass123\"}" "$BASE/api/auth/password")"
expect "API open after the change"           200 "$(code -b "$JAR/imp" "$BASE/api/student/summary")"
expect "older session signed out"            401 "$(code -b "$JAR/imp2" "$BASE/api/auth/me")"
expect "old password no longer works"        401 "$(login x "$IMP_EMAIL" "$PW")"
IMP_ID=$(curl -s -b "$JAR/imp" "$BASE/api/auth/me" | json "d['user']['id']")
expect "admin resets the password"           200 "$(code -b "$JAR/adm" -X PUT "${PWJ[@]}" -d '{"password":"resetpass1"}' "$BASE/api/admin/users/$IMP_ID")"
expect "reset signs the student out"         401 "$(code -b "$JAR/imp" "$BASE/api/auth/me")"
login imp "$IMP_EMAIL" resetpass1 >/dev/null
expect "reset password must be changed too"  403 "$(code -b "$JAR/imp" "$BASE/api/student/summary")"
# Later checks use this student, so finish the change.
code -b "$JAR/imp" -c "$JAR/imp" "${PWJ[@]}" -d '{"currentPassword":"resetpass1","newPassword":"newpass456"}' "$BASE/api/auth/password" >/dev/null

# --- Marks ---
login fac2 anita.desai@univ.edu faculty123 >/dev/null
J=(-H 'Content-Type: application/json')
expect "students can't list assessments"     403 "$(code -b "$JAR/stu" "$BASE/api/assessments")"
expect "other teacher can't create for class" 403 "$(code -b "$JAR/fac2" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Mid-sem 1","component":"Mid-semester exam","date":"'$TODAY'","maxMarks":30}' "$BASE/api/assessments")"
AID=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Mid-sem 1","component":"Mid-semester exam","date":"'$TODAY'","maxMarks":30}' "$BASE/api/assessments" | json "d['assessment']['id']")
expect "teacher creates assessment"           yes "$( [ -n "$AID" ] && echo yes || echo no)"
expect "marks above maximum rejected"         400 "$(code -b "$JAR/fac" -X PUT "${J[@]}" -d '{"entries":[{"studentId":"stu-1","marks":31}]}' "$BASE/api/assessments/$AID")"
expect "submit with missing marks rejected"   400 "$(code -b "$JAR/fac" -X POST "$BASE/api/assessments/$AID/submit")"
ENTRIES=$(curl -s -b "$JAR/fac" "$BASE/api/assessments/$AID" | python3 -c "import sys,json;a=json.load(sys.stdin)['assessment'];print(json.dumps({'entries':[{'studentId':e['studentId'],'marks':None if i==0 else 10+i,'absent':i==0} for i,e in enumerate(a['entries'])]}))")
expect "teacher saves all marks"              200 "$(code -b "$JAR/fac" -X PUT "${J[@]}" -d "$ENTRIES" "$BASE/api/assessments/$AID")"
expect "student can't see unpublished marks"  False "$(curl -s -b "$JAR/stu" "$BASE/api/student/marks" | json "any(i['id']=='$AID' for s in d['subjects'] for i in s['items'])")"
expect "teacher submits"                      200 "$(code -b "$JAR/fac" -X POST "$BASE/api/assessments/$AID/submit")"
expect "no edits after submit"                409 "$(code -b "$JAR/fac" -X PUT "${J[@]}" -d '{"entries":[{"studentId":"stu-1","marks":5}]}' "$BASE/api/assessments/$AID")"
expect "faculty can't approve"                403 "$(code -b "$JAR/fac" "${J[@]}" -d '{"decision":"APPROVE"}' "$BASE/api/assessments/$AID/review")"
expect "return needs a comment"               400 "$(code -b "$JAR/hod" "${J[@]}" -d '{"decision":"RETURN"}' "$BASE/api/assessments/$AID/review")"
expect "HOD returns with comment"             200 "$(code -b "$JAR/hod" "${J[@]}" -d '{"decision":"RETURN","comment":"Check roll 4"}' "$BASE/api/assessments/$AID/review")"
expect "teacher can edit again"               200 "$(code -b "$JAR/fac" -X PUT "${J[@]}" -d '{"entries":[{"studentId":"stu-4","marks":21.5}]}' "$BASE/api/assessments/$AID")"
code -b "$JAR/fac" -X POST "$BASE/api/assessments/$AID/submit" >/dev/null
expect "HOD approves"                         200 "$(code -b "$JAR/hod" "${J[@]}" -d '{"decision":"APPROVE"}' "$BASE/api/assessments/$AID/review")"
MINE=$(curl -s -b "$JAR/stu" "$BASE/api/student/marks")
expect "student sees own published mark"      21.5 "$(echo "$MINE" | json "next(i['marks'] for s in d['subjects'] for i in s['items'] if i['id']=='$AID')")"
expect "no classmates' marks in response"     no "$(echo "$MINE" | grep -q 'Aarav' && echo yes || echo no)"
expect "can't delete published marks"         409 "$(code -b "$JAR/fac" -X DELETE "$BASE/api/assessments/$AID")"

# --- Assignments ---
DUE=$(python3 -c "import datetime;print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=3)).isoformat())")
printf '%%PDF-1.4\n%% worksheet\n' > "$JAR/sheet.pdf"
ATT=$(curl -s -b "$JAR/fac" -F purpose=ASSIGNMENT -F "file=@$JAR/sheet.pdf" "$BASE/api/files" | json "d['file']['id']")
expect "students can't publish"               403 "$(code -b "$JAR/stu" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"x","dueAt":"'$DUE'"}' "$BASE/api/assignments")"
expect "past due date rejected"               400 "$(code -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"x","dueAt":"2020-01-01T00:00:00Z"}' "$BASE/api/assignments")"
ASG=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Linked list worksheet","instructions":"Solve Q1-Q5","dueAt":"'$DUE'","maxMarks":10,"attachments":["'$ATT'"]}' "$BASE/api/assignments" | json "d['assignment']['id']")
expect "teacher publishes assignment"         yes "$( [ -n "$ASG" ] && echo yes || echo no)"
expect "enrolled student sees it"             True "$(curl -s -b "$JAR/stu" "$BASE/api/assignments" | json "any(a['id']=='$ASG' for a in d['assignments'])")"
expect "student of other class can't open it" 404 "$(code -b "$JAR/imp" "$BASE/api/assignments/$ASG")"
expect "student of other class can't get file" 404 "$(code -b "$JAR/imp" "$BASE/api/files/$ATT")"
expect "enrolled student gets attachment"     200 "$(code -b "$JAR/stu" "$BASE/api/files/$ATT")"
expect "empty submission rejected"            400 "$(code -b "$JAR/stu" "${J[@]}" -d '{}' "$BASE/api/assignments/$ASG/submission")"
printf '%%PDF-1.4\n%% my answer\n' > "$JAR/ans.pdf"
ANS=$(curl -s -b "$JAR/stu" -F purpose=SUBMISSION -F "file=@$JAR/ans.pdf" "$BASE/api/files" | json "d['file']['id']")
expect "student submits"                      201 "$(code -b "$JAR/stu" "${J[@]}" -d '{"text":"See attached","files":["'$ANS'"]}' "$BASE/api/assignments/$ASG/submission")"
expect "student resubmits"                    201 "$(code -b "$JAR/stu" "${J[@]}" -d '{"text":"Updated answer","files":["'$ANS'"]}' "$BASE/api/assignments/$ASG/submission")"
expect "classmate can't read the answer file" 404 "$(code -b "$JAR/stu2" "$BASE/api/files/$ANS")"
expect "teacher reads the answer file"        200 "$(code -b "$JAR/fac" "$BASE/api/files/$ANS")"
expect "grade above maximum rejected"         400 "$(code -b "$JAR/fac" "${J[@]}" -d '{"studentId":"stu-4","marks":11}' "$BASE/api/assignments/$ASG/grade")"
expect "teacher grades"                       200 "$(code -b "$JAR/fac" "${J[@]}" -d '{"studentId":"stu-4","marks":8.5,"feedback":"Good"}' "$BASE/api/assignments/$ASG/grade")"
expect "student sees grade"                   8.5 "$(curl -s -b "$JAR/stu" "$BASE/api/assignments/$ASG" | json "d['submission']['marks']")"
expect "no resubmission after grading"        409 "$(code -b "$JAR/stu" "${J[@]}" -d '{"text":"again"}' "$BASE/api/assignments/$ASG/submission")"
expect "can't delete once submitted"          409 "$(code -b "$JAR/fac" -X DELETE "$BASE/api/assignments/$ASG")"
SOON=$(python3 -c "import datetime;print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=3)).isoformat())")
STRICT=$(curl -s -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-a","title":"Strict deadline","dueAt":"'$SOON'","allowLate":false}' "$BASE/api/assignments" | json "d['assignment']['id']")
sleep 4
expect "late submission refused when not allowed" 409 "$(code -b "$JAR/stu" "${J[@]}" -d '{"text":"late"}' "$BASE/api/assignments/$STRICT/submission")"

# --- Exams and calendar ---
EXD=$(python3 -c "import datetime;print((datetime.date.today()+datetime.timedelta(days=20)).isoformat())")
expect "faculty can't schedule exams"        403 "$(code -b "$JAR/fac" "${J[@]}" -d '{"courseId":"course-ds","divisions":["5CEA"],"examType":"MID_SEM","date":"'$EXD'","start":"10:00","end":"11:30"}' "$BASE/api/admin/exams")"
expect "end before start rejected"           400 "$(code -b "$JAR/adm" "${J[@]}" -d '{"courseId":"course-ds","divisions":["5CEA"],"examType":"MID_SEM","date":"'$EXD'","start":"12:00","end":"11:00"}' "$BASE/api/admin/exams")"
EXID=$(curl -s -b "$JAR/adm" "${J[@]}" -d '{"courseId":"course-ds","divisions":["5CEA"],"examType":"MID_SEM","date":"'$EXD'","start":"10:00","end":"11:30","room":"8109"}' "$BASE/api/admin/exams" | json "d['exam']['id']")
expect "admin schedules exam"                yes "$( [ -n "$EXID" ] && echo yes || echo no)"
expect "division double-booking refused"     409 "$(code -b "$JAR/adm" "${J[@]}" -d '{"courseId":"course-dbms","divisions":["5CEA"],"examType":"MID_SEM","date":"'$EXD'","start":"11:00","end":"12:00"}' "$BASE/api/admin/exams")"
expect "room double-booking refused"         409 "$(code -b "$JAR/adm" "${J[@]}" -d '{"courseId":"course-ds","divisions":["5CEB"],"examType":"MID_SEM","date":"'$EXD'","start":"10:30","end":"11:00","room":"8109"}' "$BASE/api/admin/exams")"
expect "5CEA student sees the exam"          True "$(curl -s -b "$JAR/stu" "$BASE/api/schedule" | json "any(e['id']=='$EXID' for e in d['exams'])")"
expect "5CEB-only student doesn't"           False "$(curl -s -b "$JAR/imp" "$BASE/api/schedule" | json "any(e['id']=='$EXID' for e in d['exams'])")"
HOL=$(curl -s -b "$JAR/adm" "${J[@]}" -d '{"title":"Test holiday","kind":"HOLIDAY","date":"'$TODAY'"}' "$BASE/api/admin/events" | json "d['event']['id']")
expect "no lectures on a holiday"            400 "$(code -b "$JAR/fac" "${J[@]}" -d '{"sectionId":"sec-ds-b","lectureDate":"'$TODAY'"}' "$BASE/api/sessions")"
expect "admin removes holiday"               200 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/admin/events/$HOL")"
expect "admin removes exam"                  200 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/admin/exams/$EXID")"

# --- Weekly timetable (after the holiday is removed, so "today" is a normal day) ---
TJ=(-H 'Content-Type: application/json')
slot() { code -b "$JAR/adm" "${TJ[@]}" -d "$1" "$BASE/api/admin/timetable"; }
slot_err() { curl -s -b "$JAR/adm" "${TJ[@]}" -d "$1" "$BASE/api/admin/timetable" | json "d.get('error','')"; }
expect "admin sees the seeded timetable"     20 "$(curl -s -b "$JAR/adm" "$BASE/api/timetable" | json "len(d['slots'])")"
expect "timetable reports today"             "$TODAY $(( $(TZ=Asia/Kolkata date +%u) % 7 ))" "$(curl -s -b "$JAR/fac" "$BASE/api/timetable" | json "d['today']['date']+' '+str(d['today']['day'])")"
expect "teacher sees only own classes"       "['sec-dbms-a']" "$(curl -s -b "$JAR/fac2" "$BASE/api/timetable" | json "sorted({e['sectionId'] for e in d['slots']})")"
expect "student sees only enrolled classes"  "6 ['sec-ds-b']" "$(curl -s -b "$JAR/imp" "$BASE/api/timetable" | json "str(len(d['slots']))+' '+str(sorted({e['sectionId'] for e in d['slots']}))")"
expect "slots carry subject and teacher"     "CS-301 Prof. Rajesh Sharma" "$(curl -s -b "$JAR/imp" "$BASE/api/timetable" | json "d['slots'][0]['courseCode']+' '+d['slots'][0]['facultyName']")"
expect "faculty can't edit the timetable"    403 "$(code -b "$JAR/fac" "${TJ[@]}" -d '{"sectionId":"sec-ds-b","day":1,"period":6}' "$BASE/api/admin/timetable")"
expect "teacher double-booking refused"      409 "$(slot '{"sectionId":"sec-ds-b","day":1,"period":1,"room":"Z-1"}')"
expect "clash names the teacher"             yes "$(slot_err '{"sectionId":"sec-ds-b","day":1,"period":1,"room":"Z-1"}' | grep -q 'already teaches' && echo yes || echo no)"
expect "room double-booking refused"         409 "$(slot '{"sectionId":"sec-ds-b","day":2,"period":1,"room":"a-101"}')"
expect "theory over a lab batch refused"     409 "$(slot '{"sectionId":"sec-dbms-a","day":1,"period":6,"room":"Z-2"}')"
expect "slot past the last period refused"   400 "$(slot '{"sectionId":"sec-ds-a","day":2,"period":6,"periods":2}')"
expect "Sunday refused"                      400 "$(slot '{"sectionId":"sec-ds-a","day":7,"period":1}')"
A3=$(curl -s -b "$JAR/adm" "${TJ[@]}" -d '{"courseId":"course-ds","kind":"LAB","divisions":["5CEA"],"batch":"A3","name":"5CEA lab A3","facultyId":"user-faculty-2"}' "$BASE/api/admin/sections" | json "d['section']['id']")
SLOT=$(curl -s -b "$JAR/adm" "${TJ[@]}" -d "{\"sectionId\":\"$A3\",\"day\":1,\"period\":5,\"room\":\"LAB-4\"}" "$BASE/api/admin/timetable" | json "d.get('slot',{}).get('id','')+' '+str(d.get('slot',{}).get('periods',''))")
expect "parallel lab batch allowed (2 periods by default)" yes "$(echo "$SLOT" | grep -qE '^slot-.* 2$' && echo yes || echo no)"
expect "admin removes a slot"                200 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/admin/timetable/${SLOT%% *}")"
expect "removing it again is 404"            404 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/admin/timetable/${SLOT%% *}")"

# --- Attendance corrections ---
CJ=(-H 'Content-Type: application/json')
# A locked lecture of Rajesh's, its first student, and a status different from the current one.
read -r LEC SID FROM <<<"$(curl -s -b "$JAR/fac" "$BASE/api/sessions?isLocked=true" | json "(lambda s: s['id']+' '+s['records'][0]['studentId']+' '+s['records'][0]['status'])([x for x in d['sessions'] if x['facultyId']=='user-faculty-1' and x['records']][0])")"
TO=$( [ "$FROM" = PRESENT ] && echo ABSENT || echo PRESENT )
DRAFT=$(curl -s -b "$JAR/fac" "$BASE/api/sessions?isLocked=false" | json "next((x['id'] for x in d['sessions']), '')")
BODY="{\"changes\":[{\"studentId\":\"$SID\",\"to\":\"$TO\"}],\"reason\":\"Marked the wrong row\"}"
creq() { code -b "$JAR/$1" "${CJ[@]}" -d "$2" "$BASE/api/sessions/$3/corrections"; }
expect "correction on a draft refused"       400 "$(creq fac "$BODY" "$DRAFT")"
expect "other teacher can't request"         403 "$(creq fac2 "$BODY" "$LEC")"
expect "student can't request"               403 "$(creq stu "$BODY" "$LEC")"
expect "unknown student refused"             400 "$(creq fac '{"changes":[{"studentId":"nobody","to":"PRESENT"}],"reason":"x"}' "$LEC")"
expect "unchanged status refused"            400 "$(creq fac "{\"changes\":[{\"studentId\":\"$SID\",\"to\":\"$FROM\"}],\"reason\":\"x\"}" "$LEC")"
expect "reason required"                     400 "$(creq fac "{\"changes\":[{\"studentId\":\"$SID\",\"to\":\"$TO\"}],\"reason\":\" \"}" "$LEC")"
CORR=$(curl -s -b "$JAR/fac" "${CJ[@]}" -d "$BODY" "$BASE/api/sessions/$LEC/corrections" | json "d.get('correction',{}).get('id','')")
expect "teacher requests a correction"       yes "$( [ -n "$CORR" ] && echo yes || echo no)"
expect "from is taken from the record"       "$FROM" "$(curl -s -b "$JAR/fac" "$BASE/api/corrections" | json "[c for c in d['corrections'] if c['id']=='$CORR'][0]['changes'][0]['from']")"
expect "second pending request refused"      409 "$(creq fac "$BODY" "$LEC")"
expect "HOD sees it pending"                 True "$(curl -s -b "$JAR/hod" "$BASE/api/corrections?status=PENDING" | json "any(c['id']=='$CORR' for c in d['corrections'])")"
expect "students can't list corrections"     403 "$(code -b "$JAR/stu" "$BASE/api/corrections")"
expect "other teacher can't withdraw"        404 "$(code -b "$JAR/fac2" -X DELETE "$BASE/api/corrections/$CORR")"
expect "teacher withdraws"                   200 "$(code -b "$JAR/fac" -X DELETE "$BASE/api/corrections/$CORR")"
expect "withdrawn can't be approved"         409 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"APPROVED"}' "$BASE/api/corrections/$CORR/review")"
CORR=$(curl -s -b "$JAR/fac" "${CJ[@]}" -d "$BODY" "$BASE/api/sessions/$LEC/corrections" | json "d.get('correction',{}).get('id','')")
expect "new request after withdrawal"        yes "$( [ -n "$CORR" ] && echo yes || echo no)"
expect "faculty can't approve"               403 "$(code -b "$JAR/fac" "${CJ[@]}" -d '{"status":"APPROVED"}' "$BASE/api/corrections/$CORR/review")"
expect "rejection needs a comment"           400 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"REJECTED"}' "$BASE/api/corrections/$CORR/review")"
expect "unknown decision refused"            400 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"MAYBE"}' "$BASE/api/corrections/$CORR/review")"
expect "HOD approves"                        200 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"APPROVED"}' "$BASE/api/corrections/$CORR/review")"
expect "record now has the new status"       "$TO" "$(curl -s -b "$JAR/fac" "$BASE/api/sessions/$LEC" | json "[r for r in d['session']['records'] if r['studentId']=='$SID'][0]['status']")"
expect "summary recomputed"                  True "$(curl -s -b "$JAR/fac" "$BASE/api/sessions/$LEC" | json "(lambda s: s['summary']['presentCount']==sum(r['status']=='PRESENT' for r in s['records']))(d['session'])")"
expect "approving twice refused"             409 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"APPROVED"}' "$BASE/api/corrections/$CORR/review")"
expect "teacher notified of the decision"    True "$(curl -s -b "$JAR/fac" "$BASE/api/notifications" | json "any(n['title']=='Correction approved' for n in d['items'])")"
# Stale request: approve a change, then ask to move the same student "from" the old status again.
CORR2=$(curl -s -b "$JAR/fac" "${CJ[@]}" -d "{\"changes\":[{\"studentId\":\"$SID\",\"to\":\"$FROM\"}],\"reason\":\"Undo\"}" "$BASE/api/sessions/$LEC/corrections" | json "d.get('correction',{}).get('id','')")
expect "rejection with a comment"            200 "$(code -b "$JAR/hod" "${CJ[@]}" -d '{"status":"REJECTED","reviewComments":"Keep it"}' "$BASE/api/corrections/$CORR2/review")"
expect "rejected request left the record"    "$TO" "$(curl -s -b "$JAR/fac" "$BASE/api/sessions/$LEC" | json "[r for r in d['session']['records'] if r['studentId']=='$SID'][0]['status']")"

# --- Notices ---
NJ=(-H 'Content-Type: application/json')
UNTIL=$(TZ=Asia/Kolkata date -d '+7 days' +%F)
note() { code -b "$JAR/$1" "${NJ[@]}" -d "$2" "$BASE/api/notices"; }
post_note() { curl -s -b "$JAR/$1" "${NJ[@]}" -d "$2" "$BASE/api/notices" | json "d['notice']['id']"; }
sees() { curl -s -b "$JAR/$1" "$BASE/api/notices" | json "any(n['id']=='$2' for n in d['notices'])"; }
told() { curl -s -b "$JAR/$1" "$BASE/api/notifications" | json "any(n['title']=='Notice: $2' for n in d['items'])"; }
# A head and a student of another department.
for r in HOD STUDENT; do
  code -b "$JAR/adm" "${NJ[@]}" -d "{\"email\":\"n.$r@univ.edu\",\"fullName\":\"Other $r\",\"role\":\"$r\",\"departmentId\":\"dept-other\",\"password\":\"temppass1\",\"enrollmentNumber\":\"OT-1\"}" "$BASE/api/admin/users" >/dev/null
  login "n$r" "n.$r@univ.edu" temppass1 >/dev/null
  code -b "$JAR/n$r" -c "$JAR/n$r" "${NJ[@]}" -d '{"currentPassword":"temppass1","newPassword":"changed456"}' "$BASE/api/auth/password" >/dev/null
done
OK='"body":"Room changed","showUntil":"'$UNTIL'"'
for who in stu fac; do
  expect "$who can't post a notice"          403 "$(note $who "{\"title\":\"x\",\"audience\":\"ALL\",$OK}")"
  expect "$who can't open the managed list"  403 "$(code -b "$JAR/$who" "$BASE/api/notices?manage=1")"
done
expect "title required"                      400 "$(note hod "{\"title\":\" \",\"audience\":\"ALL\",$OK}")"
expect "unknown audience refused"            400 "$(note hod "{\"title\":\"x\",\"audience\":\"toString\",$OK}")"
expect "past last day refused"               400 "$(note hod '{"title":"x","audience":"ALL","body":"b","showUntil":"2020-01-01"}')"
expect "unknown division refused"            400 "$(note hod "{\"title\":\"x\",\"audience\":\"STUDENTS\",\"division\":\"9ZZZ\",$OK}")"
expect "division notice is for students"     400 "$(note hod "{\"title\":\"x\",\"audience\":\"ALL\",\"division\":\"5CEA\",$OK}")"
expect "unknown department refused"          404 "$(note adm "{\"title\":\"x\",\"audience\":\"ALL\",\"departmentId\":\"nope\",$OK}")"
DEPT=$(post_note hod "{\"title\":\"Dept\",\"audience\":\"ALL\",\"departmentId\":\"dept-other\",$OK}")
expect "department notice: student, teacher" "True True" "$(sees stu "$DEPT") $(sees fac "$DEPT")"
expect "they are notified, not the author"   "True True False" "$(told stu Dept) $(told fac Dept) $(told hod Dept)"
expect "HOD can't post to another department" "False False" "$(sees nSTUDENT "$DEPT") $(told nSTUDENT Dept)"
expect "other HOD doesn't manage it"         False "$(curl -s -b "$JAR/nHOD" "$BASE/api/notices?manage=1" | json "any(n['id']=='$DEPT' for n in d['notices'])")"
expect "other HOD can't remove it"           404 "$(code -b "$JAR/nHOD" -X DELETE "$BASE/api/notices/$DEPT")"
STAFF=$(post_note hod "{\"title\":\"Staff\",\"audience\":\"STAFF\",$OK}")
expect "staff notice: teacher, not student"  "True False False" "$(sees fac "$STAFF") $(sees stu "$STAFF") $(told stu Staff)"
# Devendra (stu) is in 5CEA; the student imported above (imp) is only in 5CEB.
DIV=$(post_note hod "{\"title\":\"Div\",\"audience\":\"STUDENTS\",\"division\":\"5cea\",$OK}")
expect "division notice: only its students"  "True True False False" "$(sees stu "$DIV") $(told stu Div) $(sees imp "$DIV") $(told imp Div)"
ALL=$(post_note adm "{\"title\":\"College\",\"audience\":\"ALL\",$OK}")
expect "college notice reaches everyone"     "True True True True" "$(sees stu "$ALL") $(sees hod "$ALL") $(sees nSTUDENT "$ALL") $(told nHOD College)"
expect "HOD can't remove the office's"       404 "$(code -b "$JAR/hod" -X DELETE "$BASE/api/notices/$ALL")"
expect "HOD removes their own"               200 "$(code -b "$JAR/hod" -X DELETE "$BASE/api/notices/$DEPT")"
expect "it is gone"                          False "$(sees stu "$DEPT")"
expect "admin removes any"                   200 "$(code -b "$JAR/adm" -X DELETE "$BASE/api/notices/$STAFF")"
expect "audit log has both"                  True "$(curl -s -b "$JAR/adm" "$BASE/api/audit-logs" | json "{'NOTICE_POSTED','NOTICE_REMOVED'} <= {l['action'] for l in d['logs']}")"

# --- Records stay within the department ---
AJ=(-H 'Content-Type: application/json')
code -b "$JAR/adm" "${AJ[@]}" -d '{"email":"other.hod@univ.edu","fullName":"Other Hod","role":"HOD","departmentId":"dept-other","password":"temppass1"}' "$BASE/api/admin/users" >/dev/null
login hod2 other.hod@univ.edu temppass1 >/dev/null
code -b "$JAR/hod2" -c "$JAR/hod2" "${AJ[@]}" -d '{"currentPassword":"temppass1","newPassword":"otherhod456"}' "$BASE/api/auth/password" >/dev/null
CLS="courseId=course-ds&sectionId=sec-ds-a"
for who in hod adm; do
  expect "$who reads class figures"            200 "$(code -b "$JAR/$who" "$BASE/api/compliance/defaulters?$CLS")"
  expect "$who reads the class report"         200 "$(code -b "$JAR/$who" "$BASE/api/reports/university?$CLS")"
  expect "$who reads a lecture"                200 "$(code -b "$JAR/$who" "$BASE/api/sessions/$LEC")"
done
expect "other department's HOD: no figures"  404 "$(code -b "$JAR/hod2" "$BASE/api/compliance/defaulters?$CLS")"
expect "other department's HOD: no report"   404 "$(code -b "$JAR/hod2" "$BASE/api/reports/university?$CLS")"
expect "other department's HOD: no lecture"  404 "$(code -b "$JAR/hod2" "$BASE/api/sessions/$LEC")"
expect "other department's HOD: no leaves"   0 "$(curl -s -b "$JAR/hod2" "$BASE/api/leaves" | json "len(d['leaves'])")"

exit $fail
