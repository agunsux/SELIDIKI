const { parseArgs } = require('node:util');
const jwt = require('jsonwebtoken');

function mintAdminToken({ sub = 'admin-founder', expires = '12h' } = {}, env = process.env) {
  if (!env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET must be set in the environment');
  if (typeof sub !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(sub)) {
    throw new Error('Invalid --sub: use 1–128 letters, digits or . _ : -');
  }
  const duration = typeof expires === 'string' && /^([1-9]\d{0,4})([smh])$/.exec(expires);
  const seconds = duration && Number(duration[1]) * { s: 1, m: 60, h: 3600 }[duration[2]];
  if (!seconds || seconds > 12 * 3600) throw new Error('Invalid --expires: use seconds, minutes or hours, up to 12h');
  return jwt.sign({ uid: sub, role: 'admin' }, env.JWT_SECRET, { algorithm: 'HS256', subject: sub, expiresIn: seconds });
}

if (require.main === module) {
  try {
    const { values } = parseArgs({ options: { sub: { type: 'string' }, expires: { type: 'string' }, help: { type: 'boolean' } } });
    if (values.help) console.log('Usage: node scripts/mintAdminToken.js --sub admin-founder --expires 12h');
    else console.log(mintAdminToken(values));
  } catch (err) {
    console.error(err.code?.startsWith('ERR_PARSE_ARGS') ? 'Invalid arguments. Run with --help for usage.' : err.message);
    process.exitCode = 1;
  }
}

module.exports = mintAdminToken;