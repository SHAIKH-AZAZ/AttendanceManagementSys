/**
 * The college this portal belongs to: sign-in page, app header and printed documents.
 * Receipts and reports take the name from the campus record; keep the two in step.
 */
// chisle: one constant for one campus; read it from the campus record if a second one is added.
export const COLLEGE = {
  /** Split so the place can be set in italics. */
  name: 'Government Engineering College',
  place: 'Modasa',
  shortName: 'GEC Modasa',
  monogram: 'GEC',
  affiliation: 'Gujarat Technological University (GTU)',
  address: 'Shamlaji Road, Modasa, Aravalli, Gujarat',
} as const;

export const COLLEGE_FULL_NAME = `${COLLEGE.name}, ${COLLEGE.place}`;
