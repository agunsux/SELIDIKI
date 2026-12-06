const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
process.umask(0o077);
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--force')) {
  console.error('Penggunaan: npm run seed:blog [-- --force]');
  process.exit(1);
}
const env = process.env.ENV_FILE || (process.env.NODE_ENV === 'production' ? '.env.production' : '.env');
const envPath = path.resolve(root, env);
if (fs.existsSync(envPath)) require('dotenv').config({ path: envPath });
if (process.env.NODE_ENV === 'production' && !process.env.SQLITE_PATH) {
  console.error('SQLITE_PATH wajib ditentukan untuk produksi.');
  process.exit(1);
}
const db = require('../db/knex');
const { ensureSchema } = require('../repositories');
const { seed } = require('../services/blogService');

(async () => {
  try {
    await ensureSchema();
    console.log('Seed blog:', await seed(require('../seeds/blog_caturwulan_1.json'), args.includes('--force')));
  } catch (error) {
    console.error('Seed gagal:', error.code || error.message);
    process.exitCode = 1;
  } finally { await db.destroy(); }
})();