'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

function loadEnv() {
  const dotenv = require('dotenv');
  const rootDir = path.resolve(__dirname, '../..');
  const candidates = [];
  if (process.env.ENV_FILE) {
    candidates.push(path.resolve(process.env.ENV_FILE));
  }
  if (process.env.NODE_ENV === 'production') {
    candidates.push(path.join(rootDir, '.env.production'));
  }
  candidates.push(path.join(rootDir, '.env'));
  candidates.push(path.join(rootDir, 'backend/.env'));

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
      return filePath;
    }
  }
  return null;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data.replace(/[\r\n]+$/, '')));
    process.stdin.on('error', reject);
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      bootstrap: { type: 'boolean', default: false },
      'sync-env': { type: 'boolean', default: false },
      stdin: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });

  if (values.help) {
    console.log(
      'Usage: node backend/scripts/manageAdminAccount.js [--bootstrap] [--sync-env] [--stdin]\n' +
        '  --bootstrap  Idempotently ensure admin@selidiki.id exists.\n' +
        '  --sync-env   Sync admin@selidiki.id password to ADMIN_INITIAL_PASSWORD from env.\n' +
        '  --stdin      Read a new password for admin@selidiki.id from stdin (never argv).'
    );
    return;
  }

  loadEnv();

  const { ensureSchema } = require('../repositories');
  const AuthService = require('../services/authService');
  const knex = require('../db/knex');

  try {
    await ensureSchema();

    let password;
    let syncPassword = false;

    if (values.stdin) {
      password = await readStdin();
      if (!password) {
        throw new Error('Password dari stdin kosong.');
      }
      if (password.length < 8) {
        throw new Error('Password minimal 8 karakter.');
      }
      if (password.length < 12) {
        console.warn('[manageAdminAccount] Peringatan: untuk keamanan admin disarankan minimal 12 karakter.');
      }
      syncPassword = true;
    } else if (values['sync-env']) {
      if (!process.env.ADMIN_INITIAL_PASSWORD?.trim()) {
        throw new Error('ADMIN_INITIAL_PASSWORD belum diset di environment.');
      }
      syncPassword = true;
    }

    const result = await AuthService.ensurePrimaryAdmin({ password, syncPassword });
    console.log(
      JSON.stringify({
        ok: true,
        email: result.user.email,
        role: result.user.role,
        status: result.user.status,
        created: result.created,
        passwordUpdated: result.passwordUpdated,
      })
    );
  } finally {
    await knex.destroy().catch(() => {});
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[manageAdminAccount] Error:', err?.message || err);
    process.exitCode = 1;
  });
}

module.exports = { main };
