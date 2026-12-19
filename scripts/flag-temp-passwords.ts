/**
 * One-off: make existing accounts replace passwords someone else set.
 * Accounts imported or created by an admin before forced password change existed
 * still use a password the admin (or the import CSV) knows. This flags them
 * mustChangePassword so they must choose their own at next request.
 *
 * Usage: bun run db:flag-temp-passwords          (dry run: lists who would be flagged)
 *        bun run db:flag-temp-passwords --yes    (applies)
 *
 * Skipped: seeded demo accounts (demo mode blocks the password route, so they would be
 * stuck), accounts already flagged, and accounts that changed their own password.
 * Safe to run twice.
 */
import mongoose from 'mongoose';
import { SystemAuditLogModel, UserModel } from '@/models';
import { INITIAL_USERS } from '@/lib/seed-data';

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not set (add it to .env.local).');
  process.exit(1);
}
const apply = process.argv.includes('--yes');
const host = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;

const filter = {
  _id: { $nin: INITIAL_USERS.map((u) => u.id) },
  mustChangePassword: { $ne: true },
  passwordChangedAt: { $exists: false },
};

await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
const users = await UserModel.find(filter, { email: 1, role: 1, isActive: 1 }).sort({ role: 1, email: 1 }).lean();
console.log(`Database "${mongoose.connection.name}" on ${host}: ${users.length} account(s) to flag.`);
for (const u of users) console.log(`  ${u.role.padEnd(11)} ${u.email}${u.isActive ? '' : '  (deactivated)'}`);

if (users.length && !apply) {
  console.log('\nDry run, nothing changed. They will have to set a new password on their next request.');
  console.log('Apply with:  bun run db:flag-temp-passwords --yes');
} else if (users.length) {
  // Same filter, not the listed ids: an account that changed its password meanwhile is left alone.
  const { modifiedCount } = await UserModel.updateMany(filter, { $set: { mustChangePassword: true } });
  await SystemAuditLogModel.create({
    _id: `audit-log-${Date.now().toString(36)}-bulk`,
    userId: 'system',
    userName: 'System',
    action: 'PASSWORD_CHANGE_FORCED',
    entityName: 'User',
    entityId: 'bulk',
    details: `Forced a password change for ${modifiedCount} account(s) created before temporary passwords had to be replaced.`,
    timestamp: new Date().toISOString(),
  });
  console.log(`\nFlagged ${modifiedCount} account(s).`);
}
await mongoose.disconnect();
