'use strict';

const { execFileSync } = require('node:child_process');

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function write(method, path, fields) {
  execFileSync('gh', ['api', '-X', method, path, '--input', '-'], {
    input: JSON.stringify(fields), stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function reconcile({ state, mode, repo, runId, server, detail }) {
  const label = 'automation-alert';
  const title = `[SELIDIKI automation] ${mode}`;
  const issues = gh('api', '--paginate', `repos/${repo}/issues?state=all&labels=${label}&per_page=100`,
    '--jq', '.[] | select(.pull_request == null and .user.login == "github-actions[bot]") | [.number,.title,.state] | @tsv');
  const issue = issues.split('\n').map((line) => line.split('\t')).find(([, t]) => t === title);
  const url = `${server}/${repo}/actions/runs/${runId}`;
  const issuePath = issue && `repos/${repo}/issues/${issue[0]}`;
  if (state === 'success') {
    if (issue?.[2] === 'open') {
      write('POST', `${issuePath}/comments`, { body: `Pulih: ${url}` });
      write('PATCH', issuePath, { state: 'closed', state_reason: 'completed' });
    }
    return;
  }
  const body = `Workflow: ${mode}\n\nRun gagal: ${url}\n\nError: ${detail || 'Langkah setup gagal atau job dihentikan; lihat run.'}`;
  if (issue) {
    write('PATCH', issuePath, { state: 'open', body });
    write('POST', `${issuePath}/comments`, { body });
  } else {
    gh('label', 'create', label, '-R', repo, '--color', 'B60205', '--description', 'Gangguan otomatisasi berkala SELIDIKI', '--force');
    write('POST', `repos/${repo}/issues`, { title, body, labels: [label] });
  }
}

try {
  reconcile({ state: process.argv[2], mode: process.argv[3], repo: process.env.GITHUB_REPOSITORY,
    runId: process.env.GITHUB_RUN_ID, server: process.env.GITHUB_SERVER_URL, detail: process.env.FAILURE_REASON });
} catch (error) {
  // gh stderr stays private; it may contain API response data.
  console.error(`Automation alert reconciliation failed (gh exit ${Number.isInteger(error.status) ? error.status : 'unknown'})`);
  process.exitCode = 1;
}