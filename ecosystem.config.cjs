'use strict';

module.exports = {
  apps: [
    {
      name: 'selidiki-app',
      script: './server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '300M',
      node_args: '--max-old-space-size=320',
      kill_timeout: 8000,
      env: {
        NODE_ENV: 'development',
        HOST: '127.0.0.1',
        PORT: 3004,
        ENABLE_CRON: 'false',
        MONETIZATION_ENABLED: 'false',
        TRUST_PROXY: '1',
      },
      env_production: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3004,
        ENABLE_CRON: 'false',
        MONETIZATION_ENABLED: 'false',
        TRUST_PROXY: '1',
        NODE_OPTIONS: '--max-old-space-size=320',
      },
    },
  ],
};
