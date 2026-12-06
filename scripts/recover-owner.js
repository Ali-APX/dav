import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeFile, unlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { hashPassword } from '../src/passwords.js';

const remote = process.argv.includes('--remote');
const target = remote ? '--remote' : '--local';
const rl = createInterface({ input: stdin, output: stdout });

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

try {
  stdout.write(`\nFITCOACH — بازیابی حساب مالک (${remote ? 'Cloudflare D1' : 'دیتابیس محلی'})\n\n`);
  stdout.write(`ابتدا ایمیل مالک را با دستور owner:list:${remote ? 'remote' : 'local'} مشاهده کن.\n`);
  const oldEmail = (await rl.question('ایمیل فعلی مالک: ')).trim().toLowerCase();
  const newEmail = (await rl.question('ایمیل ورود جدید: ')).trim().toLowerCase();
  const name = (await rl.question('نام نمایشی مالک: ')).trim();
  const password = await rl.question('رمز عبور جدید (حداقل ۱۲ نویسه): ');

  const validEmail = value => /^\S+@\S+\.\S+$/.test(value) && value.length <= 254;
  if (!validEmail(oldEmail)) throw new Error('ایمیل فعلی معتبر نیست.');
  if (!validEmail(newEmail)) throw new Error('ایمیل جدید معتبر نیست.');
  if (!name || name.length > 120) throw new Error('نام باید بین ۱ تا ۱۲۰ نویسه باشد.');
  if (password.length < 12) throw new Error('رمز عبور باید حداقل ۱۲ نویسه داشته باشد.');

  const passwordHash = await hashPassword(password);
  const sql = `
INSERT INTO user_profiles (user_id, full_name)
SELECT u.id, ${sqlText(name)}
FROM users AS u
WHERE lower(u.email) = ${sqlText(oldEmail)}
  AND u.role = 'owner'
  AND NOT EXISTS (
    SELECT 1 FROM users AS conflict
    WHERE lower(conflict.email) = ${sqlText(newEmail)} AND conflict.id <> u.id
  )
ON CONFLICT(user_id) DO UPDATE SET
  full_name = excluded.full_name,
  updated_at = CURRENT_TIMESTAMP;

UPDATE users
SET email = ${sqlText(newEmail)}, password_hash = ${sqlText(passwordHash)}, is_active = 1, session_version = session_version + 1, updated_at = CURRENT_TIMESTAMP
WHERE lower(email) = ${sqlText(oldEmail)}
  AND role = 'owner'
  AND NOT EXISTS (
    SELECT 1 FROM users AS conflict
    WHERE lower(conflict.email) = ${sqlText(newEmail)} AND conflict.id <> users.id
  );

SELECT changes() AS updated_owner_rows;
SELECT email, role, is_active FROM users WHERE lower(email) = ${sqlText(newEmail)} AND role = 'owner';
`;

  const sqlPath = join(tmpdir(), `fitcoach-recover-owner-${Date.now()}.sql`);
  await writeFile(sqlPath, sql, 'utf8');
  try {
    const wrangler = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
    const command = `"${wrangler}" d1 execute fitcoach-db ${target} --file="${sqlPath}"`;
    execFileSync(command, { stdio: 'inherit', shell: true });
  } finally {
    await unlink(sqlPath).catch(() => {});
  }

  stdout.write('\nاگر updated_owner_rows برابر ۱ بود، ایمیل و رمز مالک تغییر کرده است. اگر صفر بود، ایمیل فعلی در حساب مالک پیدا نشد و هیچ حسابی تغییر نکرده است.\n');
} catch (error) {
  console.error(`\nبازیابی حساب مالک انجام نشد: ${error?.message || error}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
