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
  stdout.write(`\nFITCOACH — ساخت حساب مالک (${remote ? 'Cloudflare D1' : 'دیتابیس محلی'})\n\n`);
  const name = (await rl.question('نام مالک: ')).trim();
  const email = (await rl.question('ایمیل ورود: ')).trim().toLowerCase();
  const password = await rl.question('رمز عبور (حداقل ۱۲ نویسه): ');

  if (!name || name.length > 120) throw new Error('نام باید بین ۱ تا ۱۲۰ نویسه باشد.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('ایمیل معتبر نیست.');
  if (password.length < 12) throw new Error('رمز عبور باید حداقل ۱۲ نویسه داشته باشد.');

  const passwordHash = await hashPassword(password);
  const sql = `
INSERT INTO users (email, password_hash, role, is_active)
VALUES (${sqlText(email)}, ${sqlText(passwordHash)}, 'owner', 1)
ON CONFLICT(email) DO UPDATE SET
  password_hash = excluded.password_hash,
  role = 'owner',
  is_active = 1,
  session_version = session_version + 1,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO user_profiles (user_id, full_name)
SELECT id, ${sqlText(name)} FROM users WHERE email = ${sqlText(email)}
ON CONFLICT(user_id) DO UPDATE SET
  full_name = excluded.full_name,
  updated_at = CURRENT_TIMESTAMP;
`;

  const sqlPath = join(tmpdir(), `fitcoach-owner-${Date.now()}.sql`);
  await writeFile(sqlPath, sql, 'utf8');
  try {
    const wrangler = join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
    const command = `"${wrangler}" d1 execute fitcoach-db ${target} --file="${sqlPath}"`;
    execFileSync(command, { stdio: 'inherit', shell: true });
  } finally {
    await unlink(sqlPath).catch(() => {});
  }

  stdout.write('\nحساب مالک ساخته یا به‌روزرسانی شد. اکنون می‌توانی وارد پنل مدیریت شوی.\n');
} catch (error) {
  console.error(`\nساخت حساب مالک انجام نشد: ${error?.message || error}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
