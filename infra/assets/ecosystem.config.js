// pm2 process list for the TORQQ app server. /opt/torqq/current is a symlink to
// the active release; env for the backend comes from current/.env.prod.
const root = '/opt/torqq/current';
const common = {
  exp_backoff_restart_delay: 2000,
  max_restarts: 1000,
  merge_logs: true,
  time: true,
};
const logs = (name) => ({
  out_file: `/opt/torqq/logs/${name}.out.log`,
  error_file: `/opt/torqq/logs/${name}.err.log`,
});

module.exports = {
  apps: [
    {
      ...common,
      ...logs('backend'),
      name: 'backend',
      cwd: root,
      script: 'server.js',
      env: { NODE_ENV: 'production', LOG_DIR: '/opt/torqq/logs' },
      max_memory_restart: '600M',
    },
    {
      ...common,
      ...logs('client'),
      name: 'client',
      cwd: `${root}/client`,
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      env: { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
      max_memory_restart: '450M',
    },
    {
      ...common,
      ...logs('admin'),
      name: 'admin',
      cwd: `${root}/admin`,
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 8000 -H 127.0.0.1',
      env: { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
      max_memory_restart: '450M',
    },
  ],
};
