#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sitemapPath = path.join(root, 'sitemap.xml');
const indexPath = path.join(root, 'content', 'products', 'index.json');
const catalogPath = path.join(root, 'content', 'products', 'catalog.json');
const requiredPages = [
  'index.html', 'shop.html', 'cart.html', 'checkout.html', 'account.html',
  'product.html', 'blog.html', 'blog-post.html', 'advertise/index.html',
  'advertiser/index.html', 'admin/index.html'
];
function fail(message) { console.error('FAIL:', message); process.exitCode = 1; }
function pass(message) { console.log('PASS:', message); }

for (const file of requiredPages) {
  if (!fs.existsSync(path.join(root, file))) fail('Required page missing: ' + file);
}
if (process.exitCode) process.exit();

let slugs;
try {
  slugs = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  if (!Array.isArray(slugs) || slugs.some(s => typeof s !== 'string' || !/^[^\s/\?#]{1,150}$/u.test(s))) {
    throw new Error('Product index must be an array of valid product slugs.');
  }
  if (new Set(slugs).size !== slugs.length) throw new Error('Product index contains duplicate slugs.');
  pass('Product index parses and contains unique, valid slugs (' + slugs.length + ').');
} catch (error) {
  fail('Product index validation failed: ' + error.message);
  process.exit();
}

try {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  if (!Array.isArray(catalog) || catalog.length !== slugs.length) throw new Error('Product catalogue count does not match product index.');
  const requiredSalesFields = ['sales_hook', 'offer_label', 'offer_details', 'sales_priority'];
  if (!catalog.every(product => product.visibility && typeof product.visibility.blog === 'boolean' && typeof product.visibility.community === 'boolean')) throw new Error('Every product must include explicit Blog and Community visibility settings.');
  for (const product of catalog) {
    if (!product || !slugs.includes(product.slug)) throw new Error('Catalogue contains a product absent from the index.');
    if (requiredSalesFields.some(field => typeof product[field] !== 'string')) throw new Error('Sales messaging fields are missing for ' + product.slug + '.');
    if (!Number.isFinite(Number(product.price)) || Number(product.price) < 0) throw new Error('Invalid price for ' + product.slug + '.');
  }
  pass('Product catalogue includes all products and CMS-managed sales fields (' + catalog.length + ').');
} catch (error) {
  fail('Product catalogue validation failed: ' + error.message);
}


const homepagePath = path.join(root, 'index.html');
try {
  const homepage = fs.readFileSync(homepagePath, 'utf8');
  if (!/const productCount = items\.reduce\(\(total, product\) => \{[\s\S]*?quantity > 0 \? quantity : 1\);[\s\S]*?\}, 0\);/.test(homepage)) {
    fail('Homepage Products metric must count physical stock units and one catalogue unit for each sold-out listing.');
  }
  if (!/const inStockProducts = items\.reduce\(\(total, product\) => total \+ stockQuantity\(product\), 0\);/.test(homepage)) {
    fail('Homepage In stock metric must sum only actual positive physical stock quantities.');
  }
  if (/const productCount = items\.length;|const inStockProducts = items\.filter/.test(homepage)) {
    fail('Homepage product metrics must use unit quantities, not listing counts.');
  }
  pass('Homepage Products and In stock metrics count catalogue units and available physical units separately.');
} catch (error) {
  fail('Homepage catalogue analytics could not be validated: ' + error.message);
}

let xml;
try { xml = fs.readFileSync(sitemapPath, 'utf8'); }
catch { fail('sitemap.xml is missing. Run node generate-sitemap.js first.'); process.exit(); }
if (!/^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">[\s\S]*<\/urlset>\s*$/.test(xml)) {
  fail('Sitemap XML envelope is malformed.');
} else {
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  if (!urls.length) fail('Sitemap has no URLs.');
  if (new Set(urls).size !== urls.length) fail('Sitemap contains duplicate URLs.');
  if (urls.some(url => !/^https:\/\/phoneya2\.pages\.dev\//.test(url))) fail('Sitemap contains an unexpected origin.');
  if (!urls.includes('https://phoneya2.pages.dev/')) fail('Sitemap does not include the homepage.');
  pass('Sitemap envelope and URL list checked (' + urls.length + ' unique URLs).');
}

const seasonalPath = path.join(root, 'content', 'settings', 'seasonal-campaigns.json');
try {
  const seasonal = JSON.parse(fs.readFileSync(seasonalPath, 'utf8'));
  if (seasonal.enabled && seasonal.scheduled) {
    const validDay = value => typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + 'T00:00:00.000Z')) &&
      new Date(value + 'T00:00:00.000Z').toISOString().slice(0, 10) === value;
    if (!validDay(seasonal.start) || !validDay(seasonal.end) || seasonal.start > seasonal.end) {
      fail('Enabled scheduled seasonal campaign has an invalid date window.');
    } else {
      pass('Seasonal campaign schedule is valid (' + seasonal.start + ' to ' + seasonal.end + ').');
    }
  } else {
    pass('Seasonal campaign configuration parses.');
  }
} catch (error) {
  fail('Seasonal campaign configuration is invalid: ' + error.message);
}

const notificationApiPath = path.join(root, 'functions', 'api', 'store-notifications.js');
try {
  const api = fs.readFileSync(notificationApiPath, 'utf8');
  for (const [label, pattern] of [
    ['idempotent notification upsert', /ON CONFLICT\(event_key\) DO UPDATE/],
    ['metadata merge protection', /json_valid\(store_notifications\.metadata_json\)/],
    ['scheduled campaign date validation', /seasonal\.scheduled===true/],
    ['campaign expiry', /expires_at/]
  ]) {
    if (!pattern.test(api)) fail('Store notification API is missing ' + label + '.');
  }
  pass('Store notification persistence and schedule safeguards are present.');
} catch (error) {
  fail('Store notification API could not be validated: ' + error.message);
}

const funnelTrackingPath = path.join(root, 'store-funnel-tracking.js');
try {
  const tracker = fs.readFileSync(funnelTrackingPath, 'utf8');
  const notificationApi = fs.readFileSync(path.join(root, 'functions', 'api', 'store-notifications.js'), 'utf8');
  for (const [label, pattern] of [
    ['visitor identity', /py2_store_visitor_v1/],
    ['product view, search, checkout and purchase event tracking', /"product_view","search","checkout_start","purchase"/]
  ]) {
    if (!pattern.test(tracker)) fail('Funnel tracking is missing ' + label + '.');
  }
  if (!notificationApi.includes('"cart_recovered","purchase"')) fail('Store event API must accept purchase conversion events.');
  if (/(?:email|phone|address)\s*:/i.test(tracker)) fail('Funnel tracking must not transmit customer contact details.');
  for (const page of ['shop.html','product.html','checkout.html']) {
    if (!fs.readFileSync(path.join(root, page), 'utf8').includes('/store-funnel-tracking.js?v=20261217-funnel1')) fail(page + ' must load the shared funnel tracker.');
  }
  new Function(tracker);
  pass('Store funnel tracking covers product views, searches, checkout starts and purchases with privacy-minimal events.');
} catch (error) {
  fail('Store funnel tracking validation failed: ' + error.message);
}

const migrationPath = path.join(root, 'd1', 'migrations', '0023_store_notification_engine.sql');
try {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  for (const table of ['store_notifications', 'store_notification_snapshots', 'store_notification_state', 'store_visitor_events', 'store_cart_sessions']) {
    if (!migration.includes('CREATE TABLE IF NOT EXISTS ' + table)) {
      fail('Store notification migration is missing table ' + table + '.');
    }
  }
  pass('Store notification D1 migration includes all required tables.');
} catch (error) {
  fail('Store notification D1 migration is missing or unreadable: ' + error.message);
}

const workQueueMigrationPath = path.join(root, 'd1', 'migrations', '0024_command_centre_work_queue.sql');
try {
  const migration = fs.readFileSync(workQueueMigrationPath, 'utf8');
  const notificationsBase = fs.readFileSync(path.join(root, 'd1', 'migrations', '0015_admin_notifications.sql'), 'utf8');
  const communicationsBase = fs.readFileSync(path.join(root, 'd1', 'migrations', '0014_unified_communications.sql'), 'utf8');
  for (const [source, required] of [
    [notificationsBase, "image_url TEXT NOT NULL DEFAULT ''"],
    [communicationsBase, "source_key TEXT NOT NULL DEFAULT ''"],
    [communicationsBase, "hero_image_url TEXT NOT NULL DEFAULT ''"],
    [communicationsBase, "archived_at TEXT"],
    [migration, 'CREATE TABLE IF NOT EXISTS admin_work_items']
  ]) {
    if (!source.includes(required)) fail('Command Centre schema is missing: ' + required);
  }
  pass('Command Centre schema includes notification thumbnails, prepared campaigns and persistent tasks.');
} catch (error) {
  fail('Command Centre work-queue migration is missing or unreadable: ' + error.message);
}

const workQueueApiPath = path.join(root, 'functions', 'api', 'admin-work-queue.js');
try {
  const api = fs.readFileSync(workQueueApiPath, 'utf8');
  for (const [label, pattern] of [
    ['product newsletter draft preparation', /prepareProductCampaign/],
    ['article newsletter draft preparation', /prepareBlogCampaign/],
    ['campaign draft deduplication', /source_key/],
    ['owner ignore action', /action==="ignore"/]
  ]) {
    if (!pattern.test(api)) fail('Command Centre work queue is missing ' + label + '.');
  }
  pass('Prepared-work API supports product/article drafts and owner review actions.');
} catch (error) {
  fail('Command Centre work-queue API is missing or unreadable: ' + error.message);
}

const commandCentrePath = path.join(root, 'admin', 'command-center.html');
const storefrontNotificationsPath = path.join(root, 'store-notifications.js');
try {
  const commandCentre = fs.readFileSync(commandCentrePath, 'utf8');
  const storefrontNotifications = fs.readFileSync(storefrontNotificationsPath, 'utf8');
  const nativeCommunications = fs.readFileSync(path.join(root, 'admin', 'command-center-communications.js'), 'utf8');
  const nativeCampaigns = fs.readFileSync(path.join(root, 'admin', 'command-center-campaigns.js'), 'utf8');
  const nativeOrders = fs.readFileSync(path.join(root, 'admin', 'command-center-orders.js'), 'utf8');
  const nativeAgents = fs.readFileSync(path.join(root, 'admin', 'command-center-agents.js'), 'utf8');
  const nativePartners = fs.readFileSync(path.join(root, 'admin', 'command-center-partners.js'), 'utf8');
  const nativeComments = fs.readFileSync(path.join(root, 'admin', 'command-center-comments.js'), 'utf8');
  const workQueue = fs.readFileSync(path.join(root, 'admin', 'work-queue.js'), 'utf8');
  const customerStudio = fs.readFileSync(path.join(root, 'admin', 'customer-studio.js'), 'utf8');
  const seasonalStudio = fs.readFileSync(path.join(root, 'admin', 'seasonal-studio.js'), 'utf8');
  const navigationController = fs.readFileSync(path.join(root, 'admin', 'command-center-extreme.js'), 'utf8');
  const navigationStyles = fs.readFileSync(path.join(root, 'admin', 'command-center-extreme.css'), 'utf8');
  if (!commandCentre.includes('command-center-communications.js') || !commandCentre.includes('PY2NativeCommunications.mount')) fail('Communication Centre must mount as a native Command Centre section.');
  if (!commandCentre.includes('command-center-campaigns.js') || !commandCentre.includes('PY2NativeCampaigns.mount')) fail('Campaign Studio must mount as a native Command Centre section.');
  if (!commandCentre.includes('command-center-orders.js') || !commandCentre.includes('PY2NativeOrders.mount') || !nativeOrders.includes('/api/orders?admin=1')) fail('Order Desk must mount natively and use the existing authenticated orders API.');
  if (!commandCentre.includes('command-center-agents.js') || !commandCentre.includes('PY2NativeAgents.mount') || !nativeAgents.includes('agent-network-admin')) fail('Agent Network must mount natively and preserve its admin API.');
  if (!commandCentre.includes('command-center-partners.js') || !commandCentre.includes('PY2NativePartners.mount') || !nativePartners.includes('partner-admin')) fail('Partner Network must mount natively and preserve its admin API.');
  if (!commandCentre.includes('command-center-comments.js') || !commandCentre.includes('PY2NativeComments.mount') || !nativeComments.includes('/api/blog-comments')) fail('Blog Comments must mount natively and use the existing moderation API.');
  if (!commandCentre.includes("['comments','Comments'" ) || !commandCentre.includes("['content','Website Content'")) fail('All existing admin content and moderation dashboards must be discoverable as Command Centre sections.');
  if (!commandCentre.includes('function ensureWorkspaceModule(id)') || !commandCentre.includes('script.async=true') || !commandCentre.includes('window.PY2EnsureWorkspaceModule=ensureWorkspaceModule')) fail('Large native workspaces must be lazy-loaded when their sections are opened.');
  if (/<iframe\b/i.test(commandCentre) || commandCentre.includes('partner-network-embed.js')) fail('Command Centre must not embed separate admin pages in iframes.');
  if (commandCentre.includes('workspace-modal') || commandCentre.includes('openWorkspaceModal(') || commandCentre.includes('data-dashboard-embed')) fail('Command Centre must not use the generic iframe workspace modal.');
  if (commandCentre.includes('mountAdminWorkspace(targets.communications') || commandCentre.includes('mountAdminWorkspace(targets.campaigns')) fail('Communications and Campaigns must not be mounted in iframes.');
  if (!commandCentre.includes('data-approve-notification') || !commandCentre.includes("action:'approve_campaign'") || !commandCentre.includes('notificationWorkItems')) fail('Notification approvals must connect to a real linked campaign action.');
  if (!nativeCampaigns.includes('focusCampaign') || !nativeCampaigns.includes('window.PY2NativeCampaigns={mount,focusCampaign}')) fail('Native Campaign Studio must support work-queue deep links.');
  if (!commandCentre.includes('command-center-campaigns.js?v=20261213-performance-overview1')) fail('Campaign Studio must use a fresh cache-busting version after load-state fixes.');
  if (!commandCentre.includes("mark.textContent='All caught up'") || !commandCentre.includes('notificationRows=notificationRows.map(item=>({...item,is_read:1')) fail('Mark all as read must update the visible notification state immediately after server confirmation.');
  if (!fs.readFileSync(path.join(root, 'functions', 'api', 'admin-notifications.js'), 'utf8').includes('SELECT content_slug FROM admin_content_snapshots WHERE source_type=?')) fail('Notification content sync must load each source snapshot index in one D1 query.');
  if (!nativeCommunications.includes('data-review-drafts') || !nativeCommunications.includes('tab-campaigns')) fail('Communications automation review must open the pending campaign draft.');
  if (!commandCentre.includes('id="cc-menu-toggle"') || !commandCentre.includes('id="cc-menu-drawer"') || !commandCentre.includes('id="cc-menu-backdrop"') || !commandCentre.includes('const openCommandMenu=') || !commandCentre.includes("sectionToggle.addEventListener('click'")) fail('The independent Command Centre drawer must have a working, accessible menu control.');
  if (!navigationController.includes("nav.parentElement!==drawer") || !navigationController.includes('drawer.append(nav)') || !navigationController.includes("nav.hidden=false")) fail('Workspace section navigation must remain visible inside the independent menu drawer.');
  if (!commandCentre.includes('command-center-extreme.css?v=20261213-drawerfix4') || !commandCentre.includes('command-center-extreme.js?v=20261213-drawerfix4') || !commandCentre.includes('const ensureCommandMenuSections=') || !commandCentre.includes("try{setupWorkspace();}catch(error)")) fail('Drawer navigation fixes must use fresh assets and recover if workspace initialization fails.');
  if (!commandCentre.includes("if(document.readyState==='loading')await new Promise(resolve=>document.addEventListener('DOMContentLoaded'" ) || !commandCentre.includes("/admin/customer-studio.js") ) fail('Customer Desk and Seasonal Studio must mount after their scripts are ready.');
  const activationStart = commandCentre.indexOf('function activateWorkspaceTab(');
  const activationEnd = commandCentre.indexOf('function recordTabVisit', activationStart);
  const activation = activationStart >= 0 && activationEnd > activationStart ? commandCentre.slice(activationStart, activationEnd) : '';
  if (!activation.includes('window.PY2EnsureWorkspaceModule') || activation.includes('nativeWorkspaceModules[id]') || activation.includes('ensureWorkspaceModule(id)')) fail('Workspace tab activation must use the registered module loader from the correct scope.');
  
  if (!commandCentre.includes("badge.className='notification-count'") || !commandCentre.includes("badge.id='cc-'+(v[0]==='inventory'?'inventory':v[0])+'-badge'")) fail('Menu fallback tabs must preserve notification badge targets.');
  if (!navigationController.includes("nav.parentElement!==drawer") || !navigationController.includes('drawer.append(nav)') || !navigationController.includes("nav.setAttribute('aria-hidden','false')")) fail('Drawer navigation observer must keep the section list visible and accessible.');
  if (!commandCentre.includes("e.target.closest('[data-open-partner-workspace]')") || !commandCentre.includes("['/ads-admin','/ads-admin/'") || !commandCentre.includes("'/partners-admin/'") || !commandCentre.includes("url.pathname==='/agents/admin-network.html'")) fail('Partner, advertising and agent administration shortcuts must route into their native Command Centre sections.');
  const activationContext = {
    window: { PY2EnsureWorkspaceModule: () => Promise.resolve(), scrollTo: () => {} },
    document: { querySelectorAll: () => [] },
    $: () => ({ children: [] }),
    localStorage: { setItem: () => {} },
    recordTabVisit: () => {}, requestAnimationFrame: () => {},
    drawChart: () => {}, drawTrafficSourceChart: () => {}, renderGa4Pages: () => {},
    drawProductPerformanceChart: () => {}, renderJourneyInsights: () => {}, renderOrderStatusDonut: () => {},
    refreshGa4: () => {}, checkHealth: () => {}, loadAdminNotifications: () => {},
    matchMedia: () => ({ matches: true }), ga4Summary: null, session: null, ga4ReportData: null, console
  };
  try {
    const activate = vm.runInNewContext('(' + activation + ')', activationContext);
    for (const id of ['overview','actions','money','analytics','conversion','orders','inventory','network','agents','health','resources','notifications','communications','comments','content','campaigns']) activate(id, false);
    pass('All 16 visible Command Centre tabs activate without scope errors.');
  } catch (error) {
    fail('Command Centre tab activation runtime smoke test failed: ' + error.message);
  }
  if (!customerStudio.includes("tab.id='tab-customers'") || !customerStudio.includes('host.append(panel)') || commandCentre.includes('/admin/seasonal-studio.js') || commandCentre.includes("['seasonal-studio','Seasonal Studio'")) fail('Customer Retention must remain available while Seasonal Studio stays out of the Command Centre.');
  if (!nativeOrders.includes("window.addEventListener('py2-admin-ready',loadOrders)") || !nativeAgents.includes('window.addEventListener(\\\"py2-admin-ready\\\"') || !nativePartners.includes("baseDocument.addEventListener('py2-admin-logout'") || !nativePartners.includes("window.addEventListener('py2-admin-ready'") || !nativePartners.includes('host.parentElement') || !nativeCommunications.includes("window.addEventListener('py2-admin-ready',load)") || !nativeComments.includes("window.addEventListener('py2-admin-ready',init)") || !nativeCampaigns.includes("window.addEventListener('py2-admin-ready',load)")) fail('Native workspaces must refresh after reauthentication; Partner polling must stop while signed out or inactive.');
  if (!commandCentre.includes('window.PY2CommandCentreSignOut=signOut') || !nativePartners.includes('PY2CommandCentreSignOut') || !nativeComments.includes("document.addEventListener('py2-admin-logout'")) fail('Embedded Partner and Comments workspaces must use the shared Command Centre sign-out lifecycle.');
  if (!commandCentre.includes('command-center-partners.js?v=20261213-event-target2') || !commandCentre.includes('command-center-comments.js?v=20261213-comments-authfix2')) fail('Updated embedded sign-out modules must use fresh cache-busting versions.');
  if (nativeComments.includes("$('signout').addEventListener") || nativeComments.includes("$('signout').classList")) fail('Comments workspace must not reference a missing standalone sign-out control; it uses the shared Command Centre session.');
  if (!nativeCampaigns.includes('Campaign data loaded · ') || !fs.readFileSync(path.join(root, 'functions', 'api', 'campaigns.js'), 'utf8').includes('Promise.allSettled')) fail('Campaign content must load independently of optional audience and engagement summaries.');
  if (!fs.readFileSync(path.join(root, 'functions', 'api', 'campaigns.js'), 'utf8').includes('Campaign operation failed: ' )) fail('Campaign API must return an administrator-visible database error when campaign data cannot load.');
  if (!commandCentre.includes('command-center-orders.js?v=20261213-event-target2') || !commandCentre.includes('command-center-agents.js?v=20261217-agent-api-fix1') || !commandCentre.includes('command-center-communications.js?v=20261213-event-target2') || !commandCentre.includes('command-center-campaigns.js?v=20261213-performance-overview1')) fail('Native workspace scripts must use fresh cache-busting versions after lifecycle updates.');
  if (!commandCentre.includes("$('dashboard').classList.remove('hidden');try{setupWorkspace();}catch(error){console.error('Command Centre workspace initialization failed after sign-in:',error);}window.dispatchEvent(new Event('py2-admin-ready'))")) fail('Workspace sections must initialize after the dashboard is visible and before admin-ready modules mount.');
  if (!workQueue.includes('window.addEventListener("py2-admin-ready"')) fail('Work Queue must listen on the same event target as the main dashboard.');
  if (commandCentre.includes("['assistant','AI Assistant'") || commandCentre.includes("['growth','Growth Insights'") || commandCentre.includes("['experiments','Growth Lab'")) fail('AI Assistant, Growth Insights and Growth Lab must not appear as visible Command Centre tabs.');
  if (!commandCentre.includes("['assistant','growth','experiments'].forEach(id=>") || !nativeCampaigns.includes("cache:'no-store'") || !nativeCampaigns.includes('data-retry')) fail('Hidden legacy helper panels must remain isolated and Campaign Studio must expose retryable load errors.');
  pass('Command Centre visible sections, hidden helper isolation, notification badges, admin routes and dynamic workspaces are regression-checked.');

  if (!commandCentre.includes('/admin/work-queue.js')) fail('Command Centre does not load its prepared-work interface.');
  if (!commandCentre.includes('notification-thumb')) fail('Command Centre notification thumbnails are missing.');
  if (!storefrontNotifications.includes('py2-notify-thumb') || !storefrontNotifications.includes('py2-notify-popup-image')) {
    fail('Storefront notification thumbnails or popup images are missing.');
  }
  for (const [label, pattern] of [
    ['category-based notification filters', /data-filter="products".*data-filter="updates".*data-filter="offers".*data-filter="blog".*data-filter="community".*data-filter="discounts"/s],
    ['staggered notification queue', /queueNewNotifications[\s\S]*popupQueue/],
    ['notification filters remain above the scrollable list', /py2-notify-tabs\{position:relative;z-index:3;flex:0 0 auto[\s\S]*?py2-notify-list\{position:relative;z-index:1;flex:1 1 auto;min-height:0/]
  ]) if (!pattern.test(storefrontNotifications)) fail('Storefront notification interface is missing ' + label + '.');
  if (storefrontNotifications.includes('py2-notify-sound') || storefrontNotifications.includes('Sound off')) fail('Storefront notification sound control should be removed.');
  if (!workQueue.includes('function adminActive()') || !workQueue.includes('function stopRefreshTimers()') || !workQueue.includes('py2-admin-logout') || !commandCentre.includes("new Event('py2-admin-logout')") || !workQueue.includes('refreshTimer=setInterval(()=>{if(adminActive())load(section,true);},90000)')) fail('Work Queue must pause requests while signed out and clean up timers on admin logout.');
  if (!commandCentre.includes('command-center-extreme.js?v=20261213-drawerfix4') || !commandCentre.includes('work-queue.js?v=20261213-event-target2')) fail('Updated Command Centre scripts must use fresh cache-busting versions.');
  for (const [label, pattern] of [
    ['clear empty-queue message', /Nothing needs your attention right now/],
    ['live new-work popups', /showWorkPopup/],
    ['periodic work-queue refresh', /90000/],
    ['optional work alert sound', /work-sound/]
  ]) if (!pattern.test(workQueue)) fail('Command Centre work queue is missing ' + label + '.');
  pass('Command Centre and storefront notification image, filter, popup and sound interfaces are wired.');
} catch (error) {
  fail('Notification/work-queue interface validation failed: ' + error.message);
}

const schedulerPath = path.join(root, 'workers', 'notification-scheduler', 'wrangler.toml');
try {
  const scheduler = fs.readFileSync(schedulerPath, 'utf8');
  if (!scheduler.includes('name = "phoneya2-notification-scheduler"') ||
      !scheduler.includes('crons = ["*/15 * * * *"]')) {
    fail('Notification scheduler worker is missing its expected 15-minute cron configuration.');
  } else {
    pass('Notification scheduler configuration is present.');
  }
} catch (error) {
  fail('Notification scheduler configuration is missing or unreadable: ' + error.message);
}

const schedulerWorkerPath = path.join(root, 'workers', 'notification-scheduler', 'index.js');
try {
  const worker = fs.readFileSync(schedulerWorkerPath, 'utf8');
  for (const [label, pattern] of [
    ['D1-backed scheduled automation', /if\(!env\.DB\)throw new Error/],
    ['published-content change detection', /async function syncPublished/],
    ['new-order detection', /async function syncOrders/],
    ['ageing pending-order alerts', /order-stale:/],
    ['low-stock and out-of-stock detection', /async function syncInventory[\s\S]*?stock-out:[\s\S]*?stock-low:/],
    ['automatic campaign and work preparation', /async function prepareWork/],
    ['product and blog newsletter generation', /prepareCampaign\(db,"product"|prepareCampaign\(db,"blog"/],
    ['scheduled work preparation cycle', /await prepareWork\(env\.DB,products,posts\)/],
    ['failure reporting', /automation cycle failed/]
  ]) if (!pattern.test(worker)) fail('Scheduled automation worker is missing ' + label + '.');
  const workerConfig = fs.readFileSync(path.join(root, 'workers', 'notification-scheduler', 'wrangler.toml'), 'utf8');
  if (!workerConfig.includes('binding = "DB"') || !workerConfig.includes('database_name = "phoneya2-core"')) {
    fail('Notification scheduler is not connected to the PhoneYa2 D1 database.');
  }
  pass('Scheduled worker monitors published content and prepares deduplicated campaigns and work in D1.');
} catch (error) {
  fail('Scheduled Command Centre automation could not be validated: ' + error.message);
}

try {
  const workQueue = fs.readFileSync(path.join(root, 'admin', 'work-queue.js'), 'utf8');
  for (const [label, pattern] of [
    ['image-backed popup alerts', /work-popup-image/],
    ['searchable prepared-work list', /work-search/],
    ['category filters', /work-filter/],
    ['generic task review action', /Mark reviewed/],
    ['completion and ignore actions', /data-work-action="complete"|data-work-action="ignore"/],
    ['deduplicated staggered popups', /detectNewWork[\s\S]*popupQueue/]
  ]) if (!pattern.test(workQueue)) fail('Prepared-work interface is missing ' + label + '.');
  const api = fs.readFileSync(path.join(root, 'functions', 'api', 'admin-work-queue.js'), 'utf8');
  if (!/approve:"approved"/.test(api) || !/campaignId\?"A newsletter draft has been created/.test(api)) {
    fail('Prepared-work API is missing approval handling or truthful campaign status.');
  }
  pass('Prepared-work interface includes image alerts, search, filters and owner-controlled task actions.');
  if (!api.includes('action==="approve_campaign"')) fail('Prepared-work API must expose a real campaign approval action.');
  const campaignApi = fs.readFileSync(path.join(root, 'functions', 'api', 'campaigns.js'), 'utf8');
  if (!campaignApi.includes('deliveryChannels.includes("email")')) fail('Campaign send endpoint must enforce the saved email delivery channel server-side.');
  pass('Campaign email delivery is restricted by the saved server-side channel selection.');
  if (campaignApi.includes('sendSms(') || campaignApi.includes('communication_activity') || campaignApi.includes('BREVO_SMS_SENDER')) fail('Campaign send endpoint must not send SMS unless SMS is explicitly selectable as a campaign channel.');
  if (!/TRIM\(COALESCE\(email,''\)\)<>''/.test(campaignApi) || !campaignApi.includes('recipients.filter(r=>r.email&&!sentSet.has(r.email))')) fail('Campaign recipients must be filtered to unsent email addresses only.');
  if (!campaignApi.includes('const attemptedSet=new Set(') || !campaignApi.includes('recipients.sort((a,b)=>Number(attemptedSet.has(a.email))-Number(attemptedSet.has(b.email)))')) fail('Campaign batches must prioritize recipients never attempted before retrying failures.');
  pass('Campaign delivery uses only email recipients; unselected SMS delivery is disabled.');
  if (!campaignApi.includes('INSERT INTO campaign_send_locks') || !campaignApi.includes('DELETE FROM campaign_send_locks WHERE campaign_id=? AND lock_token=?')) fail('Campaign send endpoint must acquire and release its D1 concurrency lock.');
  pass('Campaign delivery batches are protected against concurrent send requests.');
} catch (error) {
  fail('Prepared-work interaction validation failed: ' + error.message);
}


try {
  const migration = fs.readFileSync(path.join(root, 'd1', 'migrations', '0040_customer_identity.sql'), 'utf8');
  for (const table of ['customer_accounts', 'customer_auth_tokens', 'customer_sessions', 'customer_auth_attempts']) {
    if (!migration.includes('CREATE TABLE IF NOT EXISTS ' + table)) fail('Customer identity migration is missing ' + table + '.');
  }
  if (!migration.includes('token_hash TEXT NOT NULL UNIQUE') || !migration.includes('revoked_at TEXT')) {
    fail('Customer identity migration must store hashed one-time tokens and revocable sessions.');
  }
  const auth = fs.readFileSync(path.join(root, 'functions', 'api', 'customer-auth.js'), 'utf8');
  for (const [label, pattern] of [
    ['PBKDF2 password hashing', /PBKDF2[\s\S]*?iterations:100000/],
    ['customer password registration', /action === "register"[\s\S]*?registerCustomer/],
    ['customer password login', /action === "login"[\s\S]*?loginCustomer/],
    ['hashed session tokens', /digest\(raw\)/],
    ['host-only HttpOnly secure customer cookie', /__Host-py2_customer[\s\S]*?HttpOnly; Secure; SameSite=Lax/],
    ['origin protection for state changes', /if\s*\(!sameOrigin\(request\)\)/],
    ['IP and email sign-in throttling', /customer_auth_attempts[\s\S]*?email_hash/],
    ['customer session revocation', /SET revoked_at=\?/]
  ]) if (!pattern.test(auth)) fail('Customer authentication API is missing ' + label + '.');
  if (auth.includes('PHONEYA2_ADMIN_PASSWORD') || auth.includes('py2_admin') || auth.includes('partner_sessions')) {
    fail('Customer authentication must remain independent from administrator and partner authentication.');
  }
  const privacy = fs.readFileSync(path.join(root, 'privacy-policy.html'), 'utf8');
  if (!privacy.includes('Customer accounts and secure sign-in') || !privacy.includes('password') || !privacy.includes('session cookie')) {
    fail('Privacy policy must disclose password-based customer accounts and session cookies.');
  }
  const account = fs.readFileSync(path.join(root, 'customer-dashboard.html'), 'utf8');
  const legacyAccount = fs.readFileSync(path.join(root, 'account.html'), 'utf8');
  if (!legacyAccount.includes('/customer-dashboard.html')) fail('Legacy Account route must redirect to the independent customer dashboard.');
  for (const id of ['customer-register-form', 'customer-login-form', 'customer-register-password', 'customer-register-confirm', 'customer-login-identifier', 'customer-signout-button', 'customer-login-message']) {
    if (!account.includes('id="' + id + '"')) fail('Customer account page is missing ' + id + '.');
  }
  if (!account.includes('/api/customer-auth') || !account.includes('data-password-toggle') || account.includes('customer-login-verify') || account.includes('pendingLoginToken')) {
    fail('Customer account page must use password registration/login with password visibility and no verification flow.');
  }
  const customerOrders = fs.readFileSync(path.join(root, 'functions', 'api', 'customer.js'), 'utf8');
  if (!customerOrders.includes('__Host-py2_customer') ||
      !customerOrders.includes('JOIN customer_accounts a ON a.id=s.customer_id') ||
      !customerOrders.includes('signedIn: true') ||
      !customerOrders.includes('s.revoked_at IS NULL')) {
    fail('Customer order API must load existing orders only from a valid, active customer-account session.');
  }
  if (!account.includes('data.signedIn') ||
      !account.includes('await loadOrders();') ||
      !account.includes('Do not mix another browser user')) {
    fail('Customer account UI must refresh verified account orders and keep them separate from local device receipts.');
  }
  const customerFeatureMigrations = [
    ['0041_customer_wishlist.sql', 'customer_wishlist'],
    ['0042_customer_recently_viewed.sql', 'customer_recently_viewed'],
    ['0043_customer_addresses.sql', 'customer_addresses'],
    ['0044_customer_notifications.sql', 'customer_notifications'],
    ['0045_customer_rewards.sql', 'customer_reward_ledger'],
    ['0046_customer_preferences.sql', 'customer_preferences']
  ];
  for (const [file, table] of customerFeatureMigrations) {
    const sql = fs.readFileSync(path.join(root, 'd1', 'migrations', file), 'utf8');
    if (!sql.includes('CREATE TABLE IF NOT EXISTS ' + table)) fail('Customer feature migration is missing ' + table + '.');
  }
  for (const action of [
    'wishlist-sync', 'wishlist-add', 'wishlist-remove', 'wishlist-clear',
    'recently-viewed-sync', 'recently-viewed-add', 'recently-viewed-remove', 'recently-viewed-clear',
    'address-list', 'address-create', 'address-update', 'address-delete',
    'notification-list', 'notification-read', 'notification-read-all', 'notification-dismiss', 'notification-clear-read',
    'rewards-summary', 'preferences-get', 'preferences-update',
    'session-list', 'session-revoke', 'session-revoke-others'
  ]) if (!auth.includes(action)) fail('Customer account API is missing ' + action + '.');
  for (const id of [
    'customer-wishlist-section', 'customer-recent-section',
    'customer-recommendations-section', 'customer-addresses-section',
    'customer-notifications-section', 'customer-rewards-section',
    'customer-preferences-form', 'customer-dashboard-nav', 'customer-sessions'
  ]) if (!account.includes('id="' + id + '"') && !account.includes('class="' + id + '"')) fail('Customer dashboard is missing ' + id + '.');
  const productPage = fs.readFileSync(path.join(root, 'product.html'), 'utf8');
  if (!productPage.includes('trackRecentlyViewed(slug)') || !productPage.includes('py2_recently_viewed')) {
    fail('Product page must record recently viewed products locally and sync signed-in activity.');
  }
  const checkout = fs.readFileSync(path.join(root, 'checkout.html'), 'utf8');
  if (!checkout.includes('loadSavedCustomerAddresses') || !checkout.includes('address-list')) {
    fail('Checkout must allow signed-in customers to select a saved delivery address.');
  }
  const customerNav = fs.readFileSync(path.join(root, 'customer-nav.js'), 'utf8');
  if (!customerNav.includes('data-customer-nav') || !customerNav.includes('PROFILE') || !customerNav.includes('LOGIN')) {
    fail('Shared customer navigation must switch between LOGIN and PROFILE.');
  }
  for (const [label, pattern] of [
    ['full-screen customer dashboard drawer', /py2-customer-dashboard-drawer/],
    ['same-page dashboard close message', /phoneya2:customer-dashboard-close/],
    ['highlighted blue login control', /py2-customer-login-highlight/],
    ['standalone dashboard iframe route', /customer-dashboard\.html\?drawer=1/],
    ['header account-link removal', /removeHeaderAccountLink/]
  ]) if (!pattern.test(customerNav)) fail('Customer navigation is missing ' + label + '.');
  for (const [label, pattern] of [
    ['recently viewed individual removal', /data-recent-remove/],
    ['recently viewed clear-all control', /id="clear-recent"/],
    ['wishlist clear-all control', /id="clear-wishlist"/],
    ['notification dismissal control', /dismissCustomerNotification/],
    ['read-notification cleanup control', /id="clear-read-notifications"/],
    ['active dashboard section navigation', /initDashboardSectionNavigation/]
  ]) if (!pattern.test(account)) fail('Customer dashboard is missing ' + label + '.');
  const homeNav = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const quickNavStart = homeNav.indexOf('<nav class="py2-quick-tabs"');
  const quickNavEnd = homeNav.indexOf('</nav>', quickNavStart);
  if (quickNavStart >= 0 && quickNavEnd > quickNavStart && homeNav.slice(quickNavStart, quickNavEnd).includes('/account.html')) {
    fail('The Account link must not appear in the header-attached quick navigation.');
  }
  pass('Customer wishlist, browsing history, recommendations, saved addresses, notifications, rewards, preferences and navigation are wired.');
  pass('Verified customer sessions connect to existing email-matched orders without merging another device user’s receipts.');
  const passwordMigration = fs.readFileSync(path.join(root, 'd1', 'migrations', '0047_customer_passwords.sql'), 'utf8');
  if (!passwordMigration.includes('customer_password_credentials') || !passwordMigration.includes('password_hash')) fail('Customer password migration is missing its credential table.');
  if (!auth.includes('PBKDF2') || !auth.includes('100000') || !auth.includes('action === "register"') || !auth.includes('action === "login"')) fail('Customer password authentication must use PBKDF2 and support registration and login.');
  for (const id of ['customer-register-form', 'customer-login-form', 'customer-register-password', 'customer-register-confirm', 'customer-login-identifier']) {
    if (!account.includes('id="' + id + '"')) fail('Customer account UI is missing ' + id + '.');
  }
  if (!account.includes('data-password-toggle') || account.includes('customer-login-verify') || account.includes('pendingLoginToken')) fail('Customer account UI must provide password visibility and no email verification step.');
  pass('Customer identity migration, password registration/login API, and account sign-in UI are present.');
} catch (error) {
  fail('Customer identity validation failed: ' + error.message);
}


const conversionApi = fs.readFileSync(path.join(root, 'functions', 'api', 'admin-conversion-intelligence.js'), 'utf8');
const conversionUi = fs.readFileSync(path.join(root, 'admin', 'command-center-conversion.js'), 'utf8');
const commandCentre = fs.readFileSync(path.join(root, 'admin', 'command-center.html'), 'utf8');
if (!conversionApi.includes('getAdminSession') || !conversionApi.includes('sameOrigin') ||
    !conversionApi.includes('store_visitor_events') || !conversionApi.includes('COUNT(DISTINCT visitor_id)')) {
  fail('Conversion Intelligence API must use admin authentication and aggregate privacy-safe visitor events.');
}
if (conversionApi.includes('SELECT customer_email') || conversionApi.includes('SELECT phone_number') || conversionApi.includes('SELECT delivery_address') ||
    conversionApi.includes('json_object(\'email\'') || conversionApi.includes('json_object(\'phone\'')) {
  fail('Conversion Intelligence API must not retrieve or expose customer contact or delivery details.');
}
if (!conversionUi.includes('window.PY2NativeConversion={mount}') ||
    !conversionUi.includes('/api/admin-conversion-intelligence') ||
    !conversionUi.includes('data-funnel') || !conversionUi.includes('data-searches')) {
  fail('Conversion Intelligence module must register, load aggregate funnel data and show search insights.');
}
if (!commandCentre.includes("['conversion','Conversion','⌁']") ||
    !commandCentre.includes('command-center-conversion.js') ||
    !commandCentre.includes('targets.conversion')) {
  fail('Conversion Intelligence must be registered inside the existing Command Centre workspace.');
}
try { new vm.Script(conversionUi, { filename: 'command-center-conversion.js' }); }
catch (error) { fail('Conversion Intelligence JavaScript syntax failed: ' + error.message); }
try { new vm.Script(conversionApi.replace(/^export\s+/m, ''), { filename: 'admin-conversion-intelligence.js' }); }
catch (error) { fail('Conversion Intelligence API JavaScript syntax failed: ' + error.message); }
pass('Conversion Intelligence API authentication, aggregate privacy safeguards, dashboard module and Command Centre integration are present.');



if (!conversionApi.includes('period_customers') || !conversionApi.includes('returning_customers') || !conversionApi.includes('returning_revenue_minor') || !conversionUi.includes('data-returning-customers') || !conversionUi.includes('data-first-time-customers') || !conversionUi.includes('data-returning-revenue')) {
  fail('Customer retention reporting must aggregate returning customers and recorded revenue without exposing contact details.');
}
pass('Customer retention reporting distinguishes first-time and returning customers using aggregate order history.');
if (!conversionApi.includes('FROM order_items i JOIN orders o') || !conversionApi.includes("o.status<>'cancelled'") ||
    !conversionApi.includes('agent_product_codes') || !conversionApi.includes('marketingOpportunities') ||
    !conversionUi.includes('data-market-sales') || !conversionUi.includes('data-market-opportunities') ||
    !conversionUi.includes('no campaign is created, published or sent automatically')) {
  fail('Smart Marketing Intelligence must compare real order-line sales with central stock and shopper interest without sending campaigns.');
}
pass('Smart Marketing Intelligence uses non-cancelled order items, central stock and aggregate product interest for recommendations only.');


if (!conversionApi.includes('store_cart_sessions') || !conversionApi.includes('checkoutDrops') ||
    !conversionApi.includes('stale_products') || !conversionApi.includes("datetime(updated_at)<datetime('now','-24 hours')")) {
  fail('Cart recovery reporting must aggregate active/stale saved carts and mature checkout drop-offs.');
}
if (!conversionUi.includes('data-saved-carts') || !conversionUi.includes('data-stale-carts') ||
    !conversionUi.includes('data-checkout-drops') || !conversionUi.includes('data-stale-products') ||
    !conversionUi.includes('No email or SMS is sent from this report')) {
  fail('Conversion Intelligence must show transparent, privacy-safe cart recovery insights without sending reminders.');
}
pass('Cart abandonment reporting uses saved cart snapshots, 24-hour inactivity and aggregate checkout drop-offs.');

const checkoutTrust = fs.readFileSync(path.join(root, 'checkout.html'), 'utf8');
const contactTrust = fs.readFileSync(path.join(root, 'contact.html'), 'utf8');
if (!checkoutTrust.includes('checkout-confidence') ||
    !checkoutTrust.includes('No payment is taken on this page') ||
    !checkoutTrust.includes('MTN or Airtel Money, bank transfer, or cash on delivery within Lusaka') ||
    !checkoutTrust.includes('/return-policy.html')) {
  fail('Checkout must clearly explain pending-order confirmation, accepted payment options and the published return policy.');
}
if (contactTrust.includes('same-day delivery within Lusaka') ||
    contactTrust.includes('no questions asked') ||
    !contactTrust.includes('eligible under our <a href="/return-policy.html">Return & Refund Policy</a>')) {
  fail('Contact FAQs must not promise unsupported same-day delivery or unconditional refunds, and must link to the actual return policy.');
}
pass('Checkout reassurance and customer FAQs align with the published payment, delivery and return terms.');

if (!process.exitCode) console.log('PhoneYa2 repository integrity checks passed.');
