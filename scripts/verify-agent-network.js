#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const files = [
  'functions/api/agent-network.js',
  'functions/api/agent-network-admin.js',
  'functions/_agent-finance.js',
  'functions/api/orders.js',
  'functions/api/partner.js',
  'functions/media/agent/[id].js'
];
let failed = false;
for (const relative of files) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    console.error('FAIL missing:', relative);
    failed = true;
    continue;
  }
  const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: fs.readFileSync(file, 'utf8'),
    encoding: 'utf8'
  });
  if (result.status !== 0) {
    console.error('FAIL syntax:', relative, result.stderr || result.stdout);
    failed = true;
  } else {
    console.log('PASS syntax:', relative);
  }
}
const api = fs.readFileSync(path.join(root, 'functions/api/agent-network.js'), 'utf8');
if (!api.includes("status='delivered'") ||
    !api.includes("status IN ('available','paid')")) {
  console.error('FAIL public profile stats must show delivered sales and approved earnings only.');
  failed = true;
} else {
  console.log('PASS public profile stats use verified sales and approved earnings.');
}
for (const [label, token] of [
  ['leaderboard includes active agents without profile rows', 'FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id LEFT JOIN network_sales ns'],
  ['leaderboard is loaded after authenticated workspace restore', 'loadAgentLeaderboard();if(!networkLoaded)loadNetworkDashboard();'],
  ['leaderboard loader retries after an authentication or network failure', 'id="retryAgentLeaderboard"'],
  ['private agents are anonymised in activity notifications', "ELSE 'Private agent' END display_name"]
]) {
  const source = label === 'leaderboard includes active agents without profile rows' || label === 'private agents are anonymised in activity notifications' ? api : fs.readFileSync(path.join(root, 'agents/network.html'), 'utf8');
  if (!source.includes(token)) {
    console.error('FAIL', label);
    failed = true;
  } else console.log('PASS', label);
}
const admin = fs.readFileSync(path.join(root, 'functions/api/agent-network-admin.js'), 'utf8');
for (const [label, token] of [
  ['admin session protection', 'getAdminSession(request,env)'],
  ['delivered-order commission gate', 'order.status!=="delivered"'],
  ['payout allocation ledger', 'agent_payout_allocations'],
  ['delivery confirmation', "fulfilment_status='confirmed'"]
]) {
  if (!admin.includes(token)) {
    console.error('FAIL missing:', label);
    failed = true;
  } else console.log('PASS', label);
}

const migration = fs.readFileSync(path.join(root, 'd1/migrations/0051_agent_assisted_commissions.sql'), 'utf8');
for (const [label, source, tokens] of [
  ['personal and network withdrawal actions are distinct', api, ['if(action==="payout.request")', 'if(action==="network-payout.request")']],
  ['personal wallet includes approved assisted commissions', api, ["commission_status='available'", 'agent_assisted_payout_allocations']],
  ['assisted sale payouts are traceable', admin, ['agent_assisted_payout_allocations', 'agent_assisted_adjustment_recoveries', 'agent_cross_commission_recoveries']],
  ['assisted sale reversals create recovery balances', admin, ['agent_assisted_wallet_adjustments', "commission_status='reversed'"]],
  ['product cost and profit-cap controls are enforced', admin, ['agent_product_rules', 'commission_profit_cap_pct', "needs_cost"]],
  ['product costs can be configured by an administrator', admin, ['product.rules.save', 'agent_product_commission_rule_updated']],
  ['assisted accounting migration creates allocation and recovery tables', migration, ['agent_assisted_payout_allocations', 'agent_assisted_wallet_adjustments', 'agent_assisted_adjustment_recoveries', 'agent_cross_commission_recoveries']],
  ['admin interface exposes product cost controls', fs.readFileSync(path.join(root, 'agents/admin-network.html'), 'utf8'), ['data-cost-product', 'product.rules.save']]
]) {
  for (const token of tokens) {
    if (!source.includes(token)) {
      console.error('FAIL', label, 'missing:', token);
      failed = true;
    }
  }
  if (tokens.every(token => source.includes(token))) console.log('PASS', label);
}

const finance = fs.readFileSync(path.join(root, 'functions/_agent-finance.js'), 'utf8');
for (const [label, token] of [
  ['idempotent reward inserts', 'INSERT OR IGNORE INTO agent_network_reward_ledger'],
  ['commission-funded network rewards', 'buildAgentNetworkRewardStatements'],
  ['network reward chain falls back to approved account referral links', 'COALESCE(r1.parent_agent_id,a.referred_by_agent_id) level1'],
  ['network wallet query failures cannot silently report zero balances', 'Agent network wallet is temporarily unavailable. Refresh later; no wallet balance has been changed.'],
  ['assisted-sale network deductions are kept separate from online commission deductions', "source_type='assisted_sale' AND status='available'"],
  ['network reward reversals', 'reverseAgentNetworkRewards'],
  ['online commission debt can recover from assisted sales', 'agent_cross_commission_recoveries'],
  ['network reward debt recovery', 'applyAgentNetworkRecoveries'],
  ['pending withdrawals cancelled when paid rewards are reversed', "Automatically cancelled because a network reward reversal created a recovery balance"]
]) {
  const source = label.startsWith('network wallet query') || label.startsWith('assisted-sale network deductions') ? api : finance;
  if (!source.includes(token)) {
    console.error('FAIL missing:', label);
    failed = true;
  } else console.log('PASS', label);
}
for (const [label, file, tokens] of [
  ['agent signup records permanent network relationships', 'functions/api/agent-network.js', ['agent_network_relationships', 'agent_network_reward_ledger', 'network_deductions']],
  ['admin network controls and payouts', 'functions/api/agent-network-admin.js', ['network.settings.save', 'network-payout.review', 'network-rewards']],
  ['agent network wallet interface', 'agents/network.html', ['networkWithdrawalForm', 'networkWalletAvailable', 'networkRewardHistory']],
  ['network recovery is applied before withdrawal reservation', 'functions/api/agent-network.js', ['await applyAgentNetworkRecoveries(db,agentId)', 'await applyAgentNetworkRecoveries(db,agent.agent_id)']],
  ['admin network rewards interface', 'agents/admin-network.html', ['network-rewards', 'saveNetworkRewards', 'data-network-payout']],
  ['agent applications require admin approval', 'functions/api/agent-network.js', ['url.searchParams.get("referrers")', "'pending',NULL,'',", 'if(a.status==="pending"){const token=await createSession', 'if(agent.status==="pending"){const profile=await db.prepare', 'agent-recruit-applied:', 'agent-application:']],
  ['referral ownership is created only after approval', 'functions/api/agent-network-admin.js', ['referred_by_agent_id', 'INSERT OR IGNORE INTO agent_network_relationships', 'agent-recruit-approved:', 'agent-recruit-rejected:']],
  ['agent signup offers an active-agent referral selector', 'agents/network.html', ['id="invitedBy"', 'loadAgentReferrers()', 'invited_by:$("invitedBy").value', 'Your application has been submitted']],
  ['agent notifications are acknowledged and refreshed', 'agents/network.html', ['acknowledgeAgentNotice', 'notification.read', 'startAgentActivityPolling', 'setInterval(()=>{if(!document.hidden&&data)showRecentAgentNotifications();},60000)', 'py2-agent-seen-store-']],
  ['admin application cards identify referral source', 'agents/admin-network.html', ['referred_by_name', 'Independent application', 'Referred by ']],
  ['Command Centre exposes agent communications', 'admin/command-center-agents.js', ['Agent communications', 'agent.broadcast', 'referred_by_name', 'broadcastAgentWrap', 'Send announcement']],
  ['agent growth calculator uses live reward settings', 'functions/api/agent-network.js', ['level1_rate_bps', 'level2_rate_bps', 'settings:{enabled:']],
  ['agent network dashboard includes an earnings simulator', 'agents/network.html', ['networkEarningsSimulator', 'simNetworkTotal', 'Current reward rates:', 'Recruitment by itself does not earn commission']],
  ['administrator broadcast API supports targeted audiences', 'functions/api/agent-network-admin.js', ['agent.broadcast', 'audience==="inactive"', 'audience==="new"', 'audience==="selling"', 'audience==="individual"', 'admin-broadcast:']],
  ['online referral orders notify the selling agent', 'functions/api/orders.js', ['agent-order-attributed:', 'A customer ordered through your link', 'agent_notifications']],
  ['approved network rewards notify upline agents', 'functions/api/agent-network-admin.js', ['network-reward:sale:', 'network-reward:order:', 'Your network generated a reward']]
]) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  for (const token of tokens) {
    if (!source.includes(token)) {
      console.error('FAIL', label, 'missing:', token);
      failed = true;
    }
  }
  if (tokens.every(token => source.includes(token))) console.log('PASS', label);
}
const nativeModule = fs.readFileSync(path.join(root, 'admin/command-center-agents.js'), 'utf8');
const runnerStart = nativeModule.indexOf('const runnerCode=');
const runnerEnd = runnerStart < 0 ? -1 : nativeModule.indexOf('";' + String.fromCharCode(10) + 'function mount', runnerStart);
if (runnerStart < 0 || runnerEnd < 0) {
  console.error('FAIL Command Centre Agent Network runner source is missing.');
  failed = true;
} else {
  const runnerLiteral = nativeModule.slice(runnerStart + 'const runnerCode='.length, runnerEnd + 1);
  const runnerSource = JSON.parse(runnerLiteral);
  const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: runnerSource,
    encoding: 'utf8'
  });
  if (syntax.status !== 0) {
    console.error('FAIL Command Centre Agent Network runner syntax:', syntax.stderr || syntax.stdout);
    failed = true;
  } else console.log('PASS Command Centre Agent Network runner syntax.');
}
for (const file of ['agents/network.html', 'agents/admin-network.html']) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!scripts.length) {
    console.error('FAIL no inline scripts found:', file);
    failed = true;
    continue;
  }
  for (let i = 0; i < scripts.length; i++) {
    const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: scripts[i][1],
      encoding: 'utf8'
    });
    if (result.status !== 0) {
      console.error('FAIL inline script syntax:', file, 'block', i + 1, result.stderr || result.stdout);
      failed = true;
    }
  }
  if (!failed) console.log('PASS inline script syntax:', file);
}
if (failed) process.exit(1);
console.log('PhoneYa2 Agent Network verification passed.');
