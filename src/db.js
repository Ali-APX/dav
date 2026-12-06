const JSON_FIELDS = new Set(['value', 'permissions', 'features', 'content', 'tags', 'package_snapshot', 'details']);
const BOOLEAN_FIELDS = new Set([
  'is_active', 'is_system', 'is_featured', 'is_public', 'client_consent', 'is_approved',
  'is_enabled', 'is_read', 'completed'
]);

function normalizeSqlAndParams(input, params = []) {
  const ordered = [];
  let sql = String(input).replace(/\$(\d+)/g, (_, index) => {
    ordered.push(params[Number(index) - 1]);
    return '?';
  });
  sql = sql
    .replace(/\bNOW\(\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/\bILIKE\b/gi, 'LIKE')
    .replace(/::(?:int|integer|bigint|smallint|text|date|numeric|boolean)\b/gi, '')
    .replace(/\s+FOR UPDATE(?:\s+OF\s+[a-zA-Z_][\w]*)?/gi, '')
    .replace(/\s+NULLS LAST/gi, ' NULLS LAST');
  return { sql, values: ordered.length ? ordered : params };
}

function normalizeValue(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object' && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)) {
    return JSON.stringify(value);
  }
  return value;
}

function normalizeRows(rows = []) {
  return rows.map((row) => {
    const result = { ...row };
    for (const [key, value] of Object.entries(result)) {
      if (JSON_FIELDS.has(key) && typeof value === 'string') {
        try { result[key] = JSON.parse(value); } catch { /* Keep plain strings untouched. */ }
      } else if (BOOLEAN_FIELDS.has(key) && (value === 0 || value === 1)) {
        result[key] = Boolean(value);
      }
    }
    return result;
  });
}

function makeStatement(binding, sql, params = []) {
  const normalized = normalizeSqlAndParams(sql, params);
  const prepared = binding.prepare(normalized.sql);
  const values = normalized.values.map(normalizeValue);
  return values.length ? prepared.bind(...values) : prepared;
}

export function connectDatabase(env = {}) {
  const binding = env.DB;
  if (!binding) throw new Error('D1 binding DB is not configured. Create the D1 database and add its binding in wrangler.jsonc.');

  return {
    async query(sql, params = []) {
      const statement = makeStatement(binding, sql, params);
      const result = await statement.all();
      const rows = normalizeRows(result?.results || []);
      const rowCount = rows.length || Number(result?.meta?.changes || 0);
      return { rows, rowCount, changes: Number(result?.meta?.changes || 0), meta: result?.meta || {} };
    },
    async batch(operations = []) {
      const statements = operations.map(({ sql, params = [] }) => makeStatement(binding, sql, params));
      return binding.batch(statements);
    },
    async end() { /* D1 bindings are managed by the Workers runtime. */ }
  };
}

export function isUniqueError(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return message.includes('unique constraint failed') || message.includes('constraint failed:') || error?.code === '23505';
}

export function isAppointmentConflict(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return message.includes('appointment_conflict') || error?.code === '23p01';
}
