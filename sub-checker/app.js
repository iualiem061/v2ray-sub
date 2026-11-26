/* ==========================================================================
   NexusSub — V2Ray Subscription Checker (main thread)
   --------------------------------------------------------------------------
   Independent UI/UX redesign of mehdirzfx/v2ray-sub (Apache 2.0).
   All subscription fetching / parsing / validation / DNS / virtualization
   logic is preserved verbatim; only the surrounding shell, navigation,
   and dashboard layer is new. See NOTICE for full attribution.

   Architecture:
     - Vanilla JS, no framework, no dependencies.
     - Worker (sub-checker/worker.js) handles off-main-thread fetch + parse
       + DNS + reachability probe.
     - Main thread (this file) owns state, rendering, events.
     - LocalStorage keys use nx_* prefix (with one-time migration from
       the legacy sc_* keys of the upstream project).
   ========================================================================== */

(function () {
'use strict';

/* ==========================================================================
   1. Constants
   ========================================================================== */

const REPO = 'https://github.com/iualiem061/v2ray-sub';
const README = 'https://raw.githubusercontent.com/iualiem061/v2ray-sub/main/README.md';
const API_REPO = 'https://api.github.com/repos/iualiem061/v2ray-sub';
const DEPLOY_URL = 'https://iualiem061.github.io/v2ray-sub/sub-checker/';

const CONC = 8;            // concurrent subscription checks
const RH = 52;             // list row height (px) — match styles.css .sub-row
const DRH = 50;            // detail row height (px)

const PROBLEM = new Set(['dead', 'empty', 'invalid']);
const GOOD = new Set(['alive', 'weak', 'opaque']);
const ORD = { dead:0, invalid:1, empty:2, weak:3, opaque:4, skip:5, pending:6, checking:7, alive:8 };
const STI = { alive:'okc', weak:'alert', empty:'inbox', invalid:'alert', opaque:'eyeoff', dead:'xc', skip:'skip', pending:'clock', checking:'spin' };
const STATUS_KEYS = ['alive','weak','empty','invalid','opaque','dead','skip','pending','checking'];

const isSoft = i => i.status === 'dead' && (i.note === 'network' || i.note === 'timeout' || /^HTTP (5|429)/.test(i.note));

/* ==========================================================================
   2. Localization (fa default + en)
   ========================================================================== */

const I18N = {
  en: {
    doc_title: 'NexusSub — V2Ray Subscription Checker',
    title: 'NexusSub',
    nav_section_main: 'Main',
    nav_section_system: 'System',
    nav_overview: 'Overview',
    nav_subscriptions: 'Subscriptions',
    nav_subscriptions_short: 'Subs',
    nav_servers: 'Server Explorer',
    nav_servers_short: 'Servers',
    nav_dns: 'DNS',
    nav_deleted: 'Deleted',
    nav_activity: 'Activity',
    nav_settings: 'Settings',

    overview_title: 'Overview',
    overview_subtitle: 'Real-time status of your subscription pool',
    overview_distribution: 'Status distribution',
    overview_protocols: 'Protocols detected',
    overview_no_data: 'No data yet. Run a check on the Subscriptions view.',
    ov_total: 'Total subscriptions',
    ov_alive: 'Alive',
    ov_dead: 'Dead / problems',
    ov_unknown: 'Unreadable',
    ov_configs: 'Valid configs',
    ov_total_cfg: 'Total configs',
    ov_last_check: 'Last check',

    subs_title: 'Subscriptions',
    subs_subtitle: 'Fetch, parse, validate, filter',

    servers_title: 'Server Explorer',
    servers_subtitle: 'All parsed configs across subscriptions',
    servers_empty_title: 'No configs loaded',
    servers_empty_desc: 'Go to Subscriptions and run a check first.',
    server_search: 'Search host / name',
    col_host: 'Host',
    col_port: 'Port',
    col_protocol: 'Protocol',
    col_transport: 'Transport',
    col_security: 'Security',
    col_dns: 'DNS',
    col_status: 'Status',

    dns_title: 'DNS Tools',
    dns_subtitle: 'Domain resolution via Cloudflare DoH (A / AAAA records)',
    dns_lookup_title: 'DNS Lookup',
    dns_resolve_btn: 'Resolve',
    dns_about_title: 'About this tool',
    dns_about_text: 'This tool queries Cloudflare\'s DNS-over-HTTPS endpoint (cloudflare-dns.com/dns-query) to resolve A and AAAA records for a hostname. The result reflects DNS resolution only — it does NOT test TCP connectivity, TLS handshake, ICMP ping, or UDP reachability.',
    dns_resolving: 'Resolving…',
    dns_ok: 'Resolved',
    dns_bad: 'Domain does not exist (NXDOMAIN)',
    dns_err: 'DNS query failed',
    dns_a_record: 'A (IPv4)',
    dns_aaaa_record: 'AAAA (IPv6)',

    deleted_title: 'Deleted Links',
    deleted_subtitle: 'Restore or permanently remove',
    deleted_readme_title: 'Cleaned README',

    activity_title: 'Activity',
    activity_subtitle: 'Recent operations (this session only)',
    activity_empty_title: 'No activity yet',
    activity_empty_desc: 'Run a subscription check to see activity here.',

    settings_title: 'Settings',
    settings_appearance: 'Appearance',
    settings_theme: 'Theme',
    settings_language: 'Language',
    settings_checking: 'Checking',
    settings_dns_validate: 'Enable DNS validation during checks',
    settings_data: 'Local data',
    settings_clear_data: 'Clear all local data',
    settings_about: 'About NexusSub',
    theme_dark: 'Dark',
    theme_light: 'Light',
    theme_system: 'System',

    // Subscription list
    search: 'Search',
    sort_default: 'Default',
    sort_cfg: 'Most configs',
    sort_ms: 'Fastest',
    sort_st: 'Problems first',
    dns_toggle: 'DNS',
    loading: 'Loading…',
    back: 'Back',
    open_link: 'Open link',
    recheck: 'Check again',
    check_domains: 'Check domains',
    copy: 'Copy',
    b_stop: 'Stop',
    b_start: 'Start check',
    b_again: 'Check again',
    b_purge: 'Remove broken',
    b_copy: 'Copy list',
    b_add: 'Add',
    b_removed: 'Removed',

    f_all: 'All',
    f_alive: 'Alive',
    f_problem: 'Problems',
    f_weak: 'Weak',
    f_opaque: 'Unreadable',
    none_found: 'Nothing found',
    no_links: 'No links loaded',
    readme_fail: 'Could not read the README. Add links manually.',
    valid: 'Valid',
    total_cfg: 'Total configs',
    configs: 'Configs',
    open: 'Open',
    more: 'More',

    copy_link: 'Copy link',
    remove_item: 'Remove from list',
    removed_t: 'Removed',
    m_alive: 'Healthy ones',
    m_bad: 'Problematic ones',
    m_all: 'All',
    m_view: 'Current view',
    found_problems: '{n} problem links found',
    all_fine: 'Everything looks fine',
    purge_confirm: 'Remove {n} broken links from the list?',
    purge_soft: '{n} links are kept because of network errors or timeouts (they may just be blocked on your connection).',

    add_title: 'Add links',
    add_help: 'One URL per line. Lines starting with # are ignored.',
    extra_ph: 'One link per line',
    add_ok: 'Add',
    close: 'Close',
    download: 'Download',
    copied: 'Copied',
    copy_prompt: 'Copy:',
    cancel: 'Cancel',
    purge_title: 'Remove broken links',
    purge_ok: 'Remove',
    clear_title: 'Clear the removed list',
    clear_ok: 'Clear',
    copy_title: 'Copy manually',
    select_all: 'Select & copy',
    worker_err: 'Worker error',

    st_alive: 'Alive',
    st_weak: 'Weak',
    st_empty: 'Empty',
    st_invalid: 'Invalid',
    st_opaque: 'Unreadable',
    st_dead: 'Dead',
    st_skip: 'Skipped',
    st_pending: 'Pending',
    st_checking: 'Checking',

    s_total: 'Total links',
    s_alive: 'Alive',
    s_problem: 'Problems',
    s_opaque: 'Unreadable',
    s_valid: 'Valid configs',

    rem_title: 'Removed links',
    rem_info: '{n} of these links were found in the README and will be removed in the new version',
    rem_noreadme: 'README has not been read yet',
    restore: 'Restore',
    list_empty: 'The list is empty',
    rem_copy: 'Copy links',
    rem_all: 'Restore all',
    rem_clear: 'Clear list',
    rd_copy: 'Copy new README',
    rd_dl: 'Download README',
    rd_edit: 'Edit on GitHub',
    readme_copied: 'New README copied, {n} links removed',
    clear_confirm: 'Clear the removed list? Do this after updating the README, otherwise README links will show up again.',

    d_missing: 'Domain not found',
    d_failed: 'DNS failed',
    d_total: 'Total configs',
    d_alive: 'Alive',
    d_dead: 'Dead',
    d_none: 'Untested',
    d_opaque: 'The content of this link cannot be read by the browser; use the open button to check it.',
    d_checking: 'Checking…',
    all_protos: 'All protocols',

    n_unknown: 'Unknown format',
    n_allbad: 'All configs are invalid',
    n_invalid: '{n} invalid',
    n_html: 'Returned an HTML page (not a subscription)',

    i_addr_empty: 'Empty address',
    i_addr_local: 'Local address',
    i_addr_private: 'Private address',
    i_addr_bad: 'Invalid address',
    i_port_bad: 'Invalid port',
    i_uuid_bad: 'Invalid UUID',
    i_pass_empty: 'Empty password',
    i_struct_partial: 'Incomplete structure',
    i_ss_method: 'Invalid cipher method',
    i_struct_bad: 'Invalid structure',
    i_proto_unknown: 'Unknown protocol',
    i_vmess_net: 'Invalid network type',

    copy_cfg: 'Copy config',
    check_domain: 'Check domain',
    t_start: 'Test configs',
    t_stop: 'Stop',
    t_alive: 'Reachable (HTTP probe)',
    t_dead: 'Unreachable',
    t_udp: 'UDP: cannot be tested from browser',
    why_timeout: 'Timeout',
    why_refused: 'Refused',
    why_dns: 'No DNS',
    why_tls: 'TLS failed',
    why_network: 'Network error',
    why_other: 'Failed',
    api_err: 'Test failed',
    t_done: '{a} alive, {d} dead',

    test_note: 'Beta: this is only a quick HTTP reachability probe and does not guarantee that a config actually works. For full confidence, test the subscription link or config in a real client such as v2rayNG, v2rayN, NekoBox, Karing, or Hiddify.',

    act_check_start: 'Started check on {n} subscriptions',
    act_check_done: 'Check finished: {ok} alive, {bad} problems',
    act_check_stopped: 'Check stopped by user',
    act_sub_removed: 'Removed {n} subscription(s)',
    act_sub_restored: 'Restored {n} subscription(s)',
    act_sub_added: 'Added {n} subscription(s)',
    act_purged: 'Purged {n} broken links',
    act_clear_removed: 'Cleared removed-links list',
    act_data_cleared: 'Cleared all local data',

    lang_to: 'فارسی',
    contribute: 'Contribute',
    star: 'Star'
  },

  fa: {
    doc_title: 'NexusSub — بررسی لینک‌های ساب V2Ray',
    title: 'NexusSub',
    nav_section_main: 'اصلی',
    nav_section_system: 'سیستم',
    nav_overview: 'نمای کلی',
    nav_subscriptions: 'سابسکریپشن‌ها',
    nav_subscriptions_short: 'ساب‌ها',
    nav_servers: 'کاوشگر سرورها',
    nav_servers_short: 'سرورها',
    nav_dns: 'DNS',
    nav_deleted: 'حذف‌شده',
    nav_activity: 'فعالیت',
    nav_settings: 'تنظیمات',

    overview_title: 'نمای کلی',
    overview_subtitle: 'وضعیت زنده‌ی استخر سابسکریپشن‌های شما',
    overview_distribution: 'توزیع وضعیت',
    overview_protocols: 'پروتکل‌های شناسایی‌شده',
    overview_no_data: 'داده‌ای موجود نیست. یک بررسی در صفحه‌ی سابسکریپشن‌ها اجرا کنید.',
    ov_total: 'کل سابسکریپشن‌ها',
    ov_alive: 'سالم',
    ov_dead: 'خراب / مشکل‌دار',
    ov_unknown: 'غیرقابل خواندن',
    ov_configs: 'کانفیگ‌های معتبر',
    ov_total_cfg: 'کل کانفیگ‌ها',
    ov_last_check: 'آخرین بررسی',

    subs_title: 'سابسکریپشن‌ها',
    subs_subtitle: 'دریافت، تجزیه، اعتبارسنجی، فیلتر',

    servers_title: 'کاوشگر سرورها',
    servers_subtitle: 'تمام کانفیگ‌های تجزیه‌شده در سابسکریپشن‌ها',
    servers_empty_title: 'کانفیگی بارگذاری نشده',
    servers_empty_desc: 'به سابسکریپشن‌ها برو و یک بررسی اجرا کن.',
    server_search: 'جستجوی هاست / نام',
    col_host: 'هاست',
    col_port: 'پورت',
    col_protocol: 'پروتکل',
    col_transport: 'انتقال',
    col_security: 'امنیت',
    col_dns: 'DNS',
    col_status: 'وضعیت',

    dns_title: 'ابزار DNS',
    dns_subtitle: 'تفکیک دامنه از طریق Cloudflare DoH (رکوردهای A / AAAA)',
    dns_lookup_title: 'جستجوی DNS',
    dns_resolve_btn: 'تفکیک کن',
    dns_about_title: 'درباره‌ی این ابزار',
    dns_about_text: 'این ابزار از Cloudflare DNS-over-HTTPS (cloudflare-dns.com/dns-query) برای تفکیک رکوردهای A و AAAA استفاده می‌کند. نتیجه فقط تفکیک DNS را نشان می‌دهد — اتصال TCP، TLS handshake، ICMP ping یا UDP را تست نمی‌کند.',
    dns_resolving: 'در حال تفکیک…',
    dns_ok: 'تفکیک شد',
    dns_bad: 'دامنه وجود ندارد (NXDOMAIN)',
    dns_err: 'تفکیک DNS ناموفق بود',
    dns_a_record: 'A (IPv4)',
    dns_aaaa_record: 'AAAA (IPv6)',

    deleted_title: 'لینک‌های حذف‌شده',
    deleted_subtitle: 'بازیابی یا حذف دائمی',
    deleted_readme_title: 'README پاک‌سازی‌شده',

    activity_title: 'فعالیت',
    activity_subtitle: 'عملیات اخیر (فقط این نشست)',
    activity_empty_title: 'فعالیتی ثبت نشده',
    activity_empty_desc: 'یک بررسی سابسکریپشن اجرا کن تا فعالیت اینجا ظاهر بشه.',

    settings_title: 'تنظیمات',
    settings_appearance: 'ظاهر',
    settings_theme: 'تم',
    settings_language: 'زبان',
    settings_checking: 'بررسی',
    settings_dns_validate: 'فعال‌سازی اعتبارسنجی DNS هنگام بررسی',
    settings_data: 'داده‌های محلی',
    settings_clear_data: 'پاک‌کردن همه‌ی داده‌های محلی',
    settings_about: 'درباره‌ی NexusSub',
    theme_dark: 'تاریک',
    theme_light: 'روشن',
    theme_system: 'سیستم',

    search: 'جستجو',
    sort_default: 'پیش‌فرض',
    sort_cfg: 'بیشترین کانفیگ',
    sort_ms: 'سریع‌ترین',
    sort_st: 'مشکل‌دار اول',
    dns_toggle: 'DNS',
    loading: 'در حال خواندن',
    back: 'بازگشت',
    open_link: 'باز کردن لینک',
    recheck: 'بررسی دوباره',
    check_domains: 'بررسی دامنه‌ها',
    copy: 'کپی',
    b_stop: 'توقف',
    b_start: 'شروع بررسی',
    b_again: 'بررسی دوباره',
    b_purge: 'حذف مشکل‌دارها',
    b_copy: 'کپی لیست',
    b_add: 'افزودن',
    b_removed: 'حذف‌شده‌ها',

    f_all: 'همه',
    f_alive: 'سالم',
    f_problem: 'مشکل‌دار',
    f_weak: 'ضعیف',
    f_opaque: 'غیرقابل خواندن',
    none_found: 'موردی پیدا نشد',
    no_links: 'لینکی بارگذاری نشد',
    readme_fail: 'خواندن README ناموفق بود؛ لینک‌ها را دستی اضافه کنید',
    valid: 'معتبر',
    total_cfg: 'کل کانفیگ‌ها',
    configs: 'کانفیگ‌ها',
    open: 'باز کردن',
    more: 'بیشتر',

    copy_link: 'کپی لینک',
    remove_item: 'حذف از لیست',
    removed_t: 'حذف شد',
    m_alive: 'سالم‌ها',
    m_bad: 'مشکل‌دارها',
    m_all: 'همه',
    m_view: 'نمایش فعلی',
    found_problems: '{n} لینک مشکل‌دار پیدا شد',
    all_fine: 'همه چیز سالم است',
    purge_confirm: '{n} لینک خراب از لیست حذف شود؟',
    purge_soft: '{n} لینک به‌خاطر خطای شبکه یا timeout نگه داشته می‌شود (ممکن است روی اینترنت شما فیلتر باشد).',

    add_title: 'افزودن لینک',
    add_help: 'هر خط یک URL. خطوطی که با # شروع می‌شوند نادیده گرفته می‌شوند.',
    extra_ph: 'هر خط یک لینک',
    add_ok: 'افزودن',
    close: 'بستن',
    download: 'دانلود',
    copied: 'کپی شد',
    copy_prompt: 'کپی کنید:',
    cancel: 'انصراف',
    purge_title: 'حذف لینک‌های خراب',
    purge_ok: 'حذف کن',
    clear_title: 'پاک کردن لیست حذف‌شده‌ها',
    clear_ok: 'پاک کن',
    copy_title: 'کپی دستی',
    select_all: 'انتخاب و کپی',
    worker_err: 'خطا در پردازشگر',

    st_alive: 'سالم',
    st_weak: 'ضعیف',
    st_empty: 'خالی',
    st_invalid: 'نامعتبر',
    st_opaque: 'غیرقابل خواندن',
    st_dead: 'خراب',
    st_skip: 'ردشده',
    st_pending: 'در انتظار',
    st_checking: 'در حال بررسی',

    s_total: 'کل لینک‌ها',
    s_alive: 'سالم',
    s_problem: 'مشکل‌دار',
    s_opaque: 'غیرقابل خواندن',
    s_valid: 'کانفیگ معتبر',

    rem_title: 'حذف‌شده‌ها',
    rem_info: '{n} لینک از این لیست در README پیدا شد و در نسخه‌ی جدید حذف می‌شود',
    rem_noreadme: 'README هنوز خوانده نشده',
    restore: 'بازگردانی',
    list_empty: 'لیست خالی است',
    rem_copy: 'کپی لینک‌ها',
    rem_all: 'بازگردانی همه',
    rem_clear: 'پاک‌کردن لیست',
    rd_copy: 'کپی README جدید',
    rd_dl: 'دانلود README',
    rd_edit: 'ویرایش در GitHub',
    readme_copied: 'README جدید کپی شد، {n} لینک حذف شد',
    clear_confirm: 'لیست حذف‌شده‌ها پاک شود؟ این کار را بعد از آپدیت README انجام دهید، وگرنه لینک‌های README دوباره در لیست ظاهر می‌شوند.',

    d_missing: 'دامنه ناموجود',
    d_failed: 'DNS ناموفق',
    d_total: 'کل کانفیگ‌ها',
    d_alive: 'سالم',
    d_dead: 'خراب',
    d_none: 'تست‌نشده',
    d_opaque: 'محتوای این لینک از مرورگر قابل خواندن نیست؛ با دکمه‌ی باز کردن بررسی کنید.',
    d_checking: 'در حال بررسی',
    all_protos: 'همه پروتکل‌ها',

    n_unknown: 'فرمت ناشناخته',
    n_allbad: 'همه کانفیگ‌ها نامعتبر',
    n_invalid: '{n} نامعتبر',
    n_html: 'یک صفحه‌ی HTML برگرداند (نه سابسکریپشن)',

    i_addr_empty: 'آدرس خالی',
    i_addr_local: 'آدرس محلی',
    i_addr_private: 'آدرس خصوصی',
    i_addr_bad: 'آدرس نامعتبر',
    i_port_bad: 'پورت نامعتبر',
    i_uuid_bad: 'UUID نامعتبر',
    i_pass_empty: 'رمز خالی',
    i_struct_partial: 'ساختار ناقص',
    i_ss_method: 'روش رمزنگاری نامعتبر',
    i_struct_bad: 'ساختار نامعتبر',
    i_proto_unknown: 'پروتکل نامشخص',
    i_vmess_net: 'نوع شبکه نامعتبر',

    copy_cfg: 'کپی کانفیگ',
    check_domain: 'بررسی دامنه',
    t_start: 'تست کانفیگ‌ها',
    t_stop: 'توقف',
    t_alive: 'در دسترس (HTTP probe)',
    t_dead: 'در دسترس نیست',
    t_udp: 'UDP؛ از مرورگر قابل تست نیست',
    why_timeout: 'تایم‌اوت',
    why_refused: 'رد شد',
    why_dns: 'DNS ناموجود',
    why_tls: 'خطای TLS',
    why_network: 'خطای شبکه',
    why_other: 'ناموفق',
    api_err: 'تست ناموفق بود',
    t_done: '{a} سالم، {d} خراب',

    test_note: 'نسخه‌ی بتا: این فقط یک بررسی سریع HTTP است و تضمین نمی‌کند کانفیگ واقعاً کار کند. برای اطمینان، لینک سابسکریپشن یا کانفیگ را در برنامه‌هایی مثل v2rayNG، v2rayN، NekoBox، Karing یا Hiddify تست کنید.',

    act_check_start: 'شروع بررسی {n} سابسکریپشن',
    act_check_done: 'بررسی تمام شد: {ok} سالم، {bad} مشکل‌دار',
    act_check_stopped: 'بررسی توسط کاربر متوقف شد',
    act_sub_removed: 'حذف {n} سابسکریپشن',
    act_sub_restored: 'بازیابی {n} سابسکریپشن',
    act_sub_added: 'افزودن {n} سابسکریپشن',
    act_purged: 'حذف {n} لینک خراب',
    act_clear_removed: 'پاک‌کردن لیست حذف‌شده‌ها',
    act_data_cleared: 'پاک‌کردن همه‌ی داده‌های محلی',

    lang_to: 'English',
    contribute: 'مشارکت',
    star: 'ستاره'
  }
};

/* ==========================================================================
   3. State
   ========================================================================== */

// Legacy migration: copy sc_* keys to nx_* if nx_* don't exist yet
const ls = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  getRaw(k, d){ try{ const v = localStorage.getItem(k); return v == null ? d : v; }catch(e){ return d; } },
  setRaw(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
};

(function migrateLegacy(){
  const map = { sc_lang: 'nx_lang', sc_theme: 'nx_theme', sc_dns: 'nx_dns', sc_removed: 'nx_removed', sc_extra: 'nx_extra' };
  for (const oldK in map) {
    const newK = map[oldK];
    if (localStorage.getItem(newK) === null && localStorage.getItem(oldK) !== null) {
      try {
        const v = localStorage.getItem(oldK);
        if (oldK === 'sc_theme') {
          // legacy theme was 'dark'|'light' (no 'system' option) — map to same value
          localStorage.setItem(newK, v);
        } else {
          localStorage.setItem(newK, v);
        }
      } catch(e){}
    }
  }
})();

let lang = (() => { try{ return localStorage.getItem('nx_lang') || 'fa'; }catch(e){ return 'fa'; } })();
// Default to fa per user choice; fall back to fa if invalid
if (lang !== 'fa' && lang !== 'en') lang = 'fa';

let themeMode = (() => {
  try {
    const t = localStorage.getItem('nx_theme');
    return (t === 'dark' || t === 'light' || t === 'system') ? t : 'system';
  } catch(e){ return 'system'; }
})();

let currentView = 'overview';

// Subscription state (preserved from original)
let items = [];
let byUrl = new Map();
let vis = [];
let removed = new Set(ls.get('nx_removed', []));
let extras = ls.get('nx_extra', []);
let T = null;
let loadState = 'loading';
let running = false;
let stopReq = false;
let filter = 'all';
let dnsOn = ls.get('nx_dns', false);
let listY = 0;
let D = null;       // detail view state
let readmeText = '';

// Activity log
let activityLog = [];

/* ==========================================================================
   4. Helpers
   ========================================================================== */

const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const tr = (k, p) => {
  let v = I18N[lang][k] ?? I18N.en[k] ?? k;
  if (p) for (const x in p) v = v.replace('{' + x + '}', p[x]);
  return v;
};

const nf = n => Number(n).toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US');

const LBL = s => tr('st_' + s);

const noteText = n => {
  if (!n) return '';
  if (n === 'unknown') return tr('n_unknown');
  if (n === 'allbad')  return tr('n_allbad');
  if (n === 'html')    return tr('n_html');
  const m = n.match(/^bad:(\d+)$/);
  return m ? tr('n_invalid', { n: nf(m[1]) }) : n;
};

const issueText = c => tr('i_' + c);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ==========================================================================
   5. Icons (SVG strings)
   ========================================================================== */

const P = d => `<svg viewBox="0 0 24 24">${d}</svg>`;

const IC = {
  logo: P('<path d="M12 3l8 4v5c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V7l8-4z"/><path d="M8.5 12l2.5 2.5L16 9.5"/>'),
  grid: P('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  list: P('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  server: P('<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/><path d="M7 7h.01M7 17h.01"/>'),
  globe: P('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>'),
  archive: P('<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 002 2h12a2 2 0 002-2V8"/><path d="M10 12h4"/>'),
  activity: P('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'),
  sun: P('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: P('<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>'),
  play: P('<path d="M6 4l14 8-14 8z"/>'),
  stop: P('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  open: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>'),
  refresh: P('<path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  copy: P('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>'),
  trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  dl: P('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  undo: P('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>'),
  more: P('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  tick: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  back: P('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  x: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  alert: P('<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>'),
  okc: P('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>'),
  xc: P('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  inbox: P('<path d="M4 13l2-8h12l2 8v6H4v-6z"/><path d="M4 13h5l1 2h4l1-2h5"/>'),
  eyeoff: P('<path d="M3 3l18 18"/><path d="M10.6 6.1A10 10 0 0112 6c5 0 9 4 10 6a14 14 0 01-3 3.7M6.6 6.7C4 8.2 2.4 10.4 2 12c1 2 5 6 10 6 1.5 0 2.8-.3 4-.8"/>'),
  skip: P('<path d="M5 4l10 8-10 8z"/><path d="M19 5v14"/>'),
  clock: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  spin: '<svg class="spin" viewBox="0 0 24 24"><path d="M12 3a9 9 0 109 9"/></svg>',
  menu: P('<path d="M3 6h18M3 12h18M3 18h18"/>'),
  collapse: P('<path d="M3 12h12M9 6l-6 6 6 6M21 6v12"/>')
};

const stPill = s => `<span class="status-pill" data-status="${s}" title="${LBL(s)}"><span class="status-pill__dot"></span><span>${LBL(s)}</span></span>`;
const tag = (c, h, t = '') => `<span class="tag tag--${c}" title="${esc(t)}">${h}</span>`;

/* ==========================================================================
   6. Toast
   ========================================================================== */

let toastTimer = 0;
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('toast--visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('toast--visible'), 2400);
}

/* ==========================================================================
   7. Clipboard / download helpers
   ========================================================================== */

async function copyText(t, msg = tr('copied')) {
  try { await navigator.clipboard.writeText(t); toast(msg); }
  catch(e) { askCopy(t); }
}

function askCopy(t) {
  $('cpT').textContent = tr('copy_title');
  $('cpSel').textContent = tr('select_all');
  $('cpA').value = t;
  $('cpSel').onclick = () => {
    $('cpA').focus();
    $('cpA').select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch(e){}
    if (ok) toast(tr('copied'));
  };
  $('dCopy').showModal();
  $('cpA').select();
}

function download(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function pool(list, n, fn, stop = () => false) {
  const q = [...list];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length && !stop()) await fn(q.shift());
  }));
}

function askConfirm({ title, msg, ok, danger = true }) {
  return new Promise(res => {
    const d = $('dConfirm');
    let v = false;
    d.classList.toggle('modal--danger', danger);
    $('cfI').innerHTML = danger ? IC.alert : IC.okc;
    $('cfT').textContent = title;
    $('cfM').textContent = msg;
    $('cfYes').textContent = ok;
    $('cfNo').textContent = tr('cancel');
    $('cfYes').classList.toggle('btn--danger', danger);
    $('cfYes').classList.toggle('btn--primary', !danger);
    const done = () => { d.removeEventListener('close', done); res(v); };
    d.addEventListener('close', done);
    $('cfYes').onclick = () => { v = true; d.close(); };
    $('cfNo').onclick  = () => d.close();
    d.showModal();
    $('cfNo').focus();
  });
}

/* ==========================================================================
   8. Worker bridge (loaded from separate worker.js file)
   ========================================================================== */

let wk, mid = 0, pend = new Map();

function initWorker() {
  try {
    wk = new Worker('worker.js');
  } catch(e) {
    // Fallback: if worker.js can't be loaded (e.g. file:// protocol), create
    // a blob-URL worker from the inline workerMain function. This is a last
    // resort for local development without a server.
    console.warn('worker.js failed to load, falling back to inline blob worker:', e);
    toast(tr('worker_err'));
    return false;
  }
  wk.onmessage = e => {
    const p = pend.get(e.data.id);
    if (p) { pend.delete(e.data.id); p(e.data.r); }
  };
  wk.onerror = () => toast(tr('worker_err'));
  return true;
}

const call = m => new Promise(res => {
  if (!wk) { res(null); return; }
  m.id = ++mid;
  pend.set(m.id, res);
  wk.postMessage(m);
});

/* ==========================================================================
   9. Theme management (tri-state: dark / light / system)
   ========================================================================== */

function resolveTheme(mode) {
  if (mode === 'system') {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return mode;
}

function applyTheme() {
  // When mode is 'system', REMOVE data-theme so the prefers-color-scheme
  // media query in styles.css takes over. When mode is 'dark' or 'light',
  // set data-theme explicitly to override the media query.
  if (themeMode === 'system') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = themeMode;
  }
  const effective = resolveTheme(themeMode);
  // Update toggle button icon
  $('themeIcon').innerHTML = effective === 'dark' ? IC.sun : IC.moon;
  // Update settings chips
  $$('#themeChips .chip').forEach(c => {
    c.dataset.active = (c.dataset.themeValue === themeMode) ? 'true' : 'false';
  });
}

function setTheme(mode) {
  themeMode = mode;
  try { localStorage.setItem('nx_theme', mode); } catch(e){}
  applyTheme();
}

// Listen to system theme changes (only acts if mode is 'system')
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (themeMode === 'system') applyTheme();
});

/* ==========================================================================
   10. Language management
   ========================================================================== */

function ensureVazirFont() {
  if (lang !== 'fa') return;
  // If Vazirmatn stylesheet is already loaded, do nothing
  const links = document.querySelectorAll('link[href*="Vazirmatn"]');
  if (links.length) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap';
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

function applyLang() {
  const d = document.documentElement;
  d.lang = lang;
  d.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.title = tr('doc_title');
  // Static labels
  $$('[data-i18n]').forEach(e => { e.textContent = tr(e.dataset.i18n); });
  $$('[data-i18n-ph]').forEach(e => { e.placeholder = tr(e.dataset.i18nPh); });
  $$('[data-i18n-title]').forEach(e => { e.title = tr(e.dataset.i18nTitle); });
  $$('[data-i18n-aria]').forEach(e => e.setAttribute('aria-label', tr(e.dataset.i18nAria)));
  // Dynamic labels
  $('langLabel').textContent = lang === 'fa' ? 'FA' : 'EN';
  $('langToggle').title = tr('lang_to');
  $$('#langChips .chip').forEach(c => {
    c.dataset.active = (c.dataset.langValue === lang) ? 'true' : 'false';
  });
  // Re-render dynamic views
  render();
  remRender();
  if (D) { detHeader(); detSched(); }
  renderOverview();
  renderServerView();
}

function setLang(l) {
  lang = l;
  try { localStorage.setItem('nx_lang', l); } catch(e){}
  ensureVazirFont();
  applyLang();
}

/* ==========================================================================
   11. Navigation — Vertical Side Dock + animation systems
   ========================================================================== */

function showView(name) {
  currentView = name;
  // Hide all views, show the requested one
  $$('.view').forEach(v => {
    v.dataset.active = (v.dataset.view === name) ? 'true' : 'false';
  });
  // Sync dock items
  $$('.side-dock__item[data-nav]').forEach(n => {
    n.dataset.active = (n.dataset.nav === name) ? 'true' : 'false';
  });
  updateDockIndicator();
  // Per-view refresh
  if (name === 'subscriptions' && $('subsListMode').hidden) {
    // detail mode — do nothing
  } else if (name === 'subscriptions') {
    paintSched();
  } else if (name === 'overview') {
    renderOverview(true);
  } else if (name === 'servers') {
    renderServerView();
  } else if (name === 'deleted') {
    remRender();
  } else if (name === 'activity') {
    renderActivity();
  }
}

/* Animated indicator that glides between dock items */
function updateDockIndicator() {
  const dock = $('sideDock');
  if (!dock) return;
  const active = dock.querySelector('.side-dock__item[data-active="true"]');
  const indicator = $('dockIndicator');
  if (!active || !indicator) return;
  indicator.style.transform = `translateY(${active.offsetTop}px)`;
  indicator.style.height = active.offsetHeight + 'px';
}

function initNavigation() {
  // Event delegation for all dock items
  document.addEventListener('click', e => {
    const n = e.target.closest('[data-nav]');
    if (!n) return;
    showView(n.dataset.nav);
  });
  // Position indicator after fonts/layout settle
  requestAnimationFrame(() => setTimeout(updateDockIndicator, 60));
  addEventListener('resize', () => requestAnimationFrame(updateDockIndicator));
}

/* ==========================================================================
   11b. Animation systems: ripple + count-up + badge pop
   ========================================================================== */

/* Material-style ripple on all buttons / chips / dock items */
function initRipple() {
  document.addEventListener('pointerdown', e => {
    const btn = e.target.closest('.btn, .chip, .side-dock__item, .menu-item, .switch');
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    const size = Math.max(rect.width, rect.height) * 2.2;
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
    btn.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    // Safety cleanup
    setTimeout(() => ripple.isConnected && ripple.remove(), 800);
  }, { passive: true });
}

/* Ease-out-cubic count-up for numeric values */
function animateValue(el, from, to, duration = 700) {
  if (from === to || !el) { if (el) el.textContent = nf(to); return; }
  const t0 = performance.now();
  const step = now => {
    if (!el.isConnected) return;
    const p = Math.min((now - t0) / duration, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = nf(Math.round(from + (to - from) * eased));
    if (p < 1) requestAnimationFrame(step);
    else el.textContent = nf(to);
  };
  requestAnimationFrame(step);
}

/* Badge pop animation when value changes */
const badgePrev = new Map();
function setBadgePop(id, value) {
  const el = $(id);
  if (!el) return;
  const prev = badgePrev.get(id);
  if (prev !== undefined && prev !== value) {
    el.classList.remove('b-pop');
    void el.offsetWidth; // restart animation
    el.classList.add('b-pop');
  }
  badgePrev.set(id, value);
  el.textContent = nf(value);
}

/* ==========================================================================
   12. Subscription loader / parser (preserved from original)
   ========================================================================== */

function toFetchUrl(u) {
  const m = u.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:raw|blob)\/(?:refs\/heads\/)?(.+)$/);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : u;
}

function addLinks(list) {
  let added = 0;
  for (const raw of list) {
    const url = raw.trim().split('#')[0];
    if (!/^https?:\/\/\S+$/.test(url) || byUrl.has(url) || removed.has(url)) continue;
    const it = {
      url,
      fetchUrl: toFetchUrl(url),
      status: 'pending',
      note: '',
      ms: null,
      kind: '',
      total: 0,
      valid: 0,
      protos: {}
    };
    items.push(it);
    byUrl.set(url, it);
    added++;
  }
  return added;
}

function parseReadme(md) {
  const out = [];
  for (const m of md.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    out.push(...m[1].split('\n'));
  }
  return out;
}

/* ==========================================================================
   13. Subscription check / run (preserved from original)
   ========================================================================== */

async function checkItem(it) {
  it.status = 'checking';
  it.note = '';
  it.total = it.valid = 0;
  it.protos = {};
  sched();
  const r = await call({
    t: 'check',
    url: it.url,
    fetchUrl: it.fetchUrl,
    dns: dnsOn,
    skipHttp: location.protocol === 'https:'
  });
  if (r) Object.assign(it, r);
  sched();
  if (D && D.it === it) detSched();
}

async function runAll() {
  if (running) { stopReq = true; return; }
  running = true;
  stopReq = false;
  $('prog').classList.add('is-active');
  items.forEach(i => {
    i.status = 'pending';
    i.note = '';
    i.ms = null;
    i.total = i.valid = 0;
    i.protos = {};
  });
  sched();
  pushActivity(tr('act_check_start', { n: nf(items.length) }));
  await pool(items, CONC, checkItem, () => stopReq);
  running = false;
  stopReq = false;
  $('prog').classList.remove('is-active');
  sched();
  const p = items.filter(i => PROBLEM.has(i.status)).length;
  const ok = items.filter(i => GOOD.has(i.status)).length;
  if (stopReq) {
    pushActivity(tr('act_check_stopped'));
  } else {
    pushActivity(tr('act_check_done', { ok: nf(ok), bad: nf(p) }));
  }
  toast(p ? tr('found_problems', { n: nf(p) }) : tr('all_fine'));
}

function removeItems(list) {
  list.forEach(i => {
    removed.add(i.url);
    byUrl.delete(i.url);
    extras = extras.filter(u => u !== i.url);
    call({ t: 'drop', url: i.url });
  });
  items = items.filter(i => !removed.has(i.url));
  ls.set('nx_removed', [...removed]);
  ls.set('nx_extra', extras);
}

/* ==========================================================================
   14. List view rendering (virtualized, preserved from original)
   ========================================================================== */

let rt = 0;
function sched() {
  if (rt) return;
  rt = setTimeout(() => { rt = 0; render(); }, running ? 150 : 16);
}

let praf = 0;
const paintSched = () => {
  cancelAnimationFrame(praf);
  praf = requestAnimationFrame(paint);
};

function computeVis() {
  const q = $('q').value.trim().toLowerCase();
  const s = $('sort').value;
  let v = items.filter(i => {
    if (filter === 'problem' && !PROBLEM.has(i.status)) return false;
    if (filter !== 'all' && filter !== 'problem' && i.status !== filter) return false;
    return !q || i.url.toLowerCase().includes(q);
  });
  if (s === 'cfg') v.sort((a, b) => b.valid - a.valid);
  else if (s === 'ms') v.sort((a, b) => (a.ms ?? 1e9) - (b.ms ?? 1e9));
  else if (s === 'st') v.sort((a, b) => ORD[a.status] - ORD[b.status]);
  vis = v;
}

function rowHtml(i) {
  let host = i.url, path = '';
  try { const u = new URL(i.fetchUrl); host = u.host; path = u.pathname + u.search; } catch(e){}
  const pr = Object.entries(i.protos || {}).slice(0, 3)
    .map(([k, x]) => `<span class="sub-row__proto">${esc(k)} ${nf(x)}</span>`).join('');
  const counts = i.total
    ? `<span class="sub-row__count" title="${tr('valid')} / ${tr('total_cfg')}"><b>${nf(i.valid)}</b> / ${nf(i.total)}</span>`
    : '';
  const ms = i.ms != null ? `<span class="sub-row__ms">${nf(i.ms)}ms</span>` : '';
  const nt = !i.total && i.note ? `<span class="sub-row__note">${esc(noteText(i.note))}</span>` : '';
  return `<article class="sub-row" data-u="${esc(i.url)}">
    ${stPill(i.status)}
    <div class="sub-row__host">
      <b>${esc(host)}</b>
      <small>${esc(path)}</small>
    </div>
    <div class="sub-row__meta">${pr}${counts}${ms}${nt}</div>
    <div class="sub-row__actions">
      <a class="btn btn--sm btn--icon btn--ghost" data-view-detail href="#v=${encodeURIComponent(i.url)}" title="${tr('configs')}">${IC.list}</a>
      <button class="btn btn--sm btn--icon btn--ghost" data-a="check" title="${tr('recheck')}">${IC.refresh}</button>
      <a class="btn btn--sm btn--icon btn--ghost" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer" title="${tr('open')}">${IC.open}</a>
      <button class="btn btn--sm btn--icon btn--ghost" data-a="more" data-menu title="${tr('more')}">${IC.more}</button>
    </div>
  </article>`;
}

function paint() {
  if ($('subsListMode').hidden) return;
  const vl = $('vl');
  const top = vl.getBoundingClientRect().top + scrollY;
  const start = Math.max(0, Math.floor((scrollY - top) / RH) - 4);
  const cnt = Math.ceil(innerHeight / RH) + 10;
  $('win').style.transform = `translateY(${start * RH}px)`;
  $('win').innerHTML = vis.slice(start, start + cnt).map(rowHtml).join('');
}

function render() {
  const n = items.length;
  const S = {};
  let tc = 0, vc = 0;
  for (const i of items) {
    S[i.status] = (S[i.status] || 0) + 1;
    tc += i.total;
    vc += i.valid;
  }
  const c = s => S[s] || 0;
  const done = n - c('pending') - c('checking');
  const prob = c('dead') + c('empty') + c('invalid');

  // Toolbar buttons
  $('run').innerHTML = running
    ? IC.stop + `<span>${tr('b_stop')}</span>`
    : IC.play + `<span>${done === n && n && done > 0 ? tr('b_again') : tr('b_start')}</span>`;
  $('run').classList.toggle('btn--primary', !running);
  $('run').classList.toggle('btn--danger', running);

  const hard = items.reduce((a, i) => a + (PROBLEM.has(i.status) && !isSoft(i) ? 1 : 0), 0);
  $('purge').innerHTML = IC.trash + `<span>${tr('b_purge')}</span>` + (hard ? `<span class="chip__count">${nf(hard)}</span>` : '');
  $('purge').disabled = !hard;

  $('copy').innerHTML = IC.copy + `<span>${tr('b_copy')}</span>`;
  $('copy').dataset.menu = '1';
  $('add').innerHTML = IC.plus + `<span>${tr('b_add')}</span>`;
  $('rem').innerHTML  = IC.archive + `<span>${tr('b_removed')}</span>` + (removed.size ? `<span class="chip__count">${nf(removed.size)}</span>` : '');

  // Filter chips
  const chips = [
    ['all',      tr('f_all'),      n],
    ['alive',    tr('f_alive'),    c('alive')],
    ['problem',  tr('f_problem'),  prob],
    ['weak',     tr('f_weak'),     c('weak')],
    ['opaque',   tr('f_opaque'),   c('opaque')]
  ];
  $('chips').innerHTML = chips.map(([k, l, x]) =>
    `<button class="chip" data-f="${k}" ${filter === k ? 'data-active="true"' : ''}>${l}<span class="chip__count">${nf(x)}</span></button>`
  ).join('');

  // Progress bar
  $('prog').style.width = (n ? done / n * 100 : 0) + '%';

  // Dock badges (with pop animation on change)
  setBadgePop('badgeSubs', n);
  setBadgePop('badgeDeleted', removed.size);

  // List height + empty state
  computeVis();
  $('vl').style.height = vis.length * RH + 'px';
  const msg = $('msg');
  msg.hidden = vis.length > 0;
  if (!vis.length) {
    msg.querySelector('.empty-state__title').textContent =
      n ? tr('none_found')
        : loadState === 'loading' ? tr('loading')
        : loadState === 'fail' ? tr('readme_fail')
        : tr('no_links');
  }
  paint();

  // Overview + server views also need refresh
  renderOverview();
  if (currentView === 'servers') renderServerView();
}

/* List click events (delegated) */
function initListEvents() {
  $('win').addEventListener('click', async e => {
    if (e.target.closest('[data-view-detail]')) { listY = scrollY; return; }
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const it = byUrl.get(b.closest('.sub-row').dataset.u);
    if (!it) return;
    if (b.dataset.a === 'check') checkItem(it);
    else if (b.dataset.a === 'more') {
      openMenu(b, [
        { label: tr('copy_link'), icon: IC.copy, fn: () => copyText(it.url) },
        { label: tr('remove_item'), icon: IC.trash, danger: true, fn: () => {
            removeItems([it]);
            pushActivity(tr('act_sub_removed', { n: 1 }));
            sched();
            toast(tr('removed_t'));
          }
        }
      ]);
    }
  });

  $('chips').addEventListener('click', e => {
    const b = e.target.closest('[data-f]');
    if (b) { filter = b.dataset.f; render(); }
  });

  $('run').addEventListener('click', runAll);
  $('q').addEventListener('input', render);
  $('sort').addEventListener('change', render);

  $('dnsOn').addEventListener('change', e => {
    dnsOn = e.target.checked;
    ls.set('nx_dns', dnsOn);
    // Also reflect in Settings view
    const s = $('dnsOnSetting');
    if (s) s.checked = dnsOn;
  });

  $('copy').addEventListener('click', e => {
    const mk = (label, icon, f, file) => ({
      label, icon, count: items.filter(f).length, file,
      get: () => items.filter(f).map(i => i.url).join('\n')
    });
    openMenu(e.currentTarget, [
      mk(tr('m_alive'), IC.okc, i => GOOD.has(i.status),     'alive-subs.txt'),
      mk(tr('m_bad'),   IC.xc,  i => PROBLEM.has(i.status),  'bad-subs.txt'),
      mk(tr('m_all'),   IC.list, () => true,                  'all-subs.txt'),
      { label: tr('m_view'), icon: IC.more, count: vis.length, file: 'view-subs.txt',
        get: () => vis.map(i => i.url).join('\n') }
    ]);
  });

  $('purge').addEventListener('click', async () => {
    const p = items.filter(i => PROBLEM.has(i.status) && !isSoft(i));
    if (!p.length) return;
    const soft = items.filter(i => PROBLEM.has(i.status) && isSoft(i)).length;
    if (!await askConfirm({
      title: tr('purge_title'),
      msg: tr('purge_confirm', { n: nf(p.length) }) + (soft ? '\n\n' + tr('purge_soft', { n: nf(soft) }) : ''),
      ok: tr('purge_ok')
    })) return;
    removeItems(p);
    pushActivity(tr('act_purged', { n: nf(p.length) }));
    render();
    remRender();
  });

  $('add').addEventListener('click', () => $('dAdd').showModal());
  $('addOk').addEventListener('click', () => {
    const l = $('extra').value.split('\n').map(s => s.trim().split('#')[0]).filter(Boolean);
    l.forEach(u => removed.delete(u));
    ls.set('nx_removed', [...removed]);
    const before = items.length;
    addLinks(l);
    const added = items.length - before;
    if (added > 0) pushActivity(tr('act_sub_added', { n: nf(added) }));
    extras = [...new Set([...extras, ...items.slice(before).map(i => i.url)])];
    ls.set('nx_extra', extras);
    $('extra').value = '';
    $('dAdd').close();
    render();
  });

  $('rem').addEventListener('click', () => { showView('deleted'); });
}

/* ==========================================================================
   15. Detail view (preserved from original, with hash routing)
   ========================================================================== */

function cRow(r) {
  const dt = r.d === 'bad' ? tag('bad', IC.x + tr('d_missing'))
    : r.d === 'ok' || r.d === 'ip' ? tag('ok', IC.globe, 'DNS')
    : r.d === 'err' ? tag('warn', IC.alert + tr('d_failed'))
    : r.d === 'pending' ? tag('mute', IC.spin) : '';

  const iss = r.issues.length
    ? tag('bad', IC.alert + esc(issueText(r.issues[0])),
          r.issues.map(issueText).join(lang === 'fa' ? '، ' : ', '))
    : '';

  const L = r.l;
  const lv = L
    ? (L.s === 'ok'
        ? tag(L.ms < 250 ? 'ok' : L.ms < 700 ? 'warn' : 'bad',
              IC.okc + nf(L.ms) + 'ms', tr('t_alive'))
        : L.s === 'dead'
          ? tag('bad', IC.xc + tr('why_' + (L.why || 'other')), tr('t_dead'))
          : L.s === 'udp'
            ? (L.tcp && L.tcp.ms != null
                ? tag('ok', IC.globe + nf(L.tcp.ms) + 'ms', tr('t_udp'))
                : tag('mute', IC.globe + 'UDP', tr('t_udp')))
            : '')
    : '';
  const ok = !r.bad && !L ? tag('ok', IC.tick, tr('valid')) : '';

  return `<div class="sub-row" style="height: ${DRH}px;">
    <span class="sub-row__proto">${esc(r.proto)}</span>
    <div class="sub-row__host">
      <b title="${esc(r.name)}">${esc(r.name || r.host)}</b>
      <small>${esc(r.host)}${r.port ? ':' + r.port : ''}</small>
    </div>
    <div class="sub-row__meta">
      ${r.net ? `<span class="sub-row__proto">${esc(r.net)}</span>` : ''}
      ${r.sec ? `<span class="sub-row__proto">${esc(r.sec)}</span>` : ''}
      ${iss}${dt}${lv}${ok}
    </div>
    <div class="sub-row__actions">
      <button class="btn btn--sm btn--icon btn--ghost" data-a="ccheck" data-i="${r.i}" title="${tr('check_domain')}">${IC.globe}</button>
      <button class="btn btn--sm btn--icon btn--ghost" data-a="ccopy" data-i="${r.i}" title="${tr('copy_cfg')}">${IC.copy}</button>
    </div>
  </div>`;
}

let draf = 0;
const detSched = () => { cancelAnimationFrame(draf); draf = requestAnimationFrame(detLoad); };

async function detLoad() {
  if (!D || $('subsDetailMode').hidden) return;
  const box = $('dvl');
  const top = box.getBoundingClientRect().top + scrollY;
  const first = Math.max(0, Math.floor((scrollY - top) / DRH) - 6);
  const lim = Math.ceil(innerHeight / DRH) + 14;
  const tok = ++D.tok;
  const r = await call({ t: 'list', url: D.it.url, filter: D.filter, q: D.q, proto: D.proto, offset: first, limit: lim });
  if (!D || tok !== D.tok) return;
  if (!r) return;
  box.style.height = r.count * DRH + 'px';
  $('dwin').style.transform = `translateY(${first * DRH}px)`;
  $('dwin').innerHTML = r.rows.map(cRow).join('');
  const none = !r.count;
  $('dmsg').hidden = !none;
  if (none) {
    const it = D.it;
    $('dmsg').querySelector('.empty-state__title').textContent =
      it.status === 'opaque' ? tr('d_opaque')
      : (it.status === 'checking' || it.status === 'pending') ? tr('d_checking')
      : (!it.total ? (noteText(it.note) || LBL(it.status)) : tr('none_found'));
  }
}

function detHeader() {
  if (!D) return;
  const it = D.it;
  let host = it.url, path = '';
  try { const u = new URL(it.fetchUrl); host = u.host; path = u.pathname + u.search; } catch(e){}
  $('dhost').textContent = host;
  $('dpath').textContent = path;
  const st = $('dst');
  st.dataset.status = it.status;
  st.title = LBL(it.status);
  st.innerHTML = `<span class="status-pill__dot"></span><span>${LBL(it.status)}</span>`;
  $('dopen').href = it.url;
  $('dstats').innerHTML = [
    { tone: '',       v: nf(it.total),       l: tr('d_total') },
    { tone: 'success', v: nf(it.alive || 0), l: tr('d_alive') },
    { tone: 'danger',  v: nf(it.dead  || 0), l: tr('d_dead')  },
    { tone: 'neutral', v: nf(it.none  || 0), l: tr('d_none')  }
  ].map(s => `<div class="stat-card" data-tone="${s.tone}">
    <div class="stat-card__body">
      <div class="stat-card__label">${s.l}</div>
      <div class="stat-card__value">${s.v || '&nbsp;'}</div>
    </div>
  </div>`).join('');
  $('dchips').innerHTML = [
    ['all',    tr('f_all'),     it.total],
    ['alive',  tr('d_alive'),   it.alive || 0],
    ['dead',   tr('d_dead'),    it.dead  || 0],
    ['none',   tr('d_none'),    it.none  || 0]
  ].map(([k, l, x]) =>
    `<button class="chip" data-df="${k}" ${D.filter === k ? 'data-active="true"' : ''}>${l}<span class="chip__count">${nf(x)}</span></button>`
  ).join('');
  const ps = Object.entries(it.protos || {});
  const cur = D.proto;
  $('dp').innerHTML = `<option value="">${tr('all_protos')}</option>` +
    ps.map(([k, x]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(k)} (${nf(x)})</option>`).join('');
  $('dp').hidden = ps.length < 2;
  $('dtest').innerHTML = T ? IC.stop + `<span>${tr('t_stop')}</span>` : IC.play + `<span>${tr('t_start')}</span>`;
  $('dtest').classList.toggle('btn--primary', !T);
  $('dtest').classList.toggle('btn--danger', !!T);
}

async function showDetail(it) {
  const same = D && D.it === it;
  $('subsListMode').hidden = true;
  $('subsDetailMode').hidden = false;
  if (!same) D = { it, filter: 'all', q: '', proto: '', tok: 0 };
  $('dq').value = D.q;
  detHeader();
  scrollTo(0, 0);
  if (it.status === 'pending') await checkItem(it);
  else detSched();
  detHeader();
  detSched();
}

function showList() {
  if (T) { T.stop = true; T = null; $('dprog').style.width = '0'; }
  const wasDetail = !$('subsDetailMode').hidden;
  $('subsDetailMode').hidden = true;
  $('subsListMode').hidden = false;
  D = null;
  render();
  if (wasDetail) { scrollTo(0, listY); paint(); }
}

function route() {
  const m = location.hash.match(/^#v=(.+)$/);
  if (m) {
    const it = byUrl.get(decodeURIComponent(m[1]));
    if (it) { showView('subscriptions'); showDetail(it); return; }
  }
  if (!$('subsDetailMode').hidden) showList();
}

function initDetailEvents() {
  $('back').addEventListener('click', e => {
    e.preventDefault();
    history.replaceState(null, '', location.pathname + location.search);
    showList();
  });

  $('dchips').addEventListener('click', e => {
    const b = e.target.closest('[data-df]');
    if (b) { D.filter = b.dataset.df; detHeader(); scrollTo(0, 0); detSched(); }
  });

  $('dq').addEventListener('input', e => { D.q = e.target.value.trim(); scrollTo(0, 0); detSched(); });
  $('dp').addEventListener('change', e => { D.proto = e.target.value; scrollTo(0, 0); detSched(); });
  $('dre').addEventListener('click', () => checkItem(D.it));

  $('ddns').addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    b.innerHTML = IC.spin;
    await runDns();
    b.disabled = false;
    b.innerHTML = IC.globe;
  });

  $('dcopy').dataset.menu = '1';
  $('dcopy').addEventListener('click', e => {
    const it = D.it;
    const mk = (label, icon, count, p, file) => ({
      label, icon, count, file,
      get: () => call({ t: 'raws', url: it.url, ...p }).then(r => r ? r.text : '')
    });
    openMenu(e.currentTarget, [
      mk(tr('d_alive'), IC.okc, it.alive || 0, { filter: 'alive' }, 'alive-configs.txt'),
      mk(tr('d_dead'),  IC.xc,  it.dead  || 0, { filter: 'dead'  }, 'dead-configs.txt'),
      mk(tr('m_all'),   IC.list, it.total,     { filter: 'all'   }, 'all-configs.txt'),
      mk(tr('m_view'),  IC.more, null,         { filter: D.filter, q: D.q, proto: D.proto }, 'view-configs.txt')
    ]);
  });

  $('dwin').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const i = +b.dataset.i;
    if (b.dataset.a === 'ccopy') {
      const r = await call({ t: 'raws', url: D.it.url, idx: i });
      if (r) copyText(r.text);
    } else if (b.dataset.a === 'ccheck') {
      runDns([i]);
    }
  });

  $('dtest').addEventListener('click', runTest);
}

async function runDns(idxs) {
  const it = D.it;
  if (!it.total) return;
  const iv = setInterval(detSched, 700);
  const r = await call({ t: 'dns', url: it.url, idxs });
  clearInterval(iv);
  if (r) { Object.assign(it, r); sched(); }
  detHeader();
  detSched();
}

async function runTest() {
  if (T) { T.stop = true; return; }
  const it = D && D.it;
  if (!it || !it.total) return;
  T = { stop: false };
  const me = T;
  detHeader();
  const init = await call({ t: 'tinit', url: it.url });
  if (init) Object.assign(it, init);
  detHeader();
  detSched();
  let err = false;
  while (!me.stop) {
    const r = await call({ t: 'tstep', url: it.url, n: 16 });
    if (!r || r.err) { err = true; break; }
    Object.assign(it, r);
    $('dprog').style.width = (r.tt ? r.tp / r.tt * 100 : 100) + '%';
    detHeader();
    detSched();
    if (r.done) break;
  }
  T = null;
  $('dprog').style.width = '0';
  detHeader();
  detSched();
  if (err) toast(tr('api_err'));
  else if (!me.stop) toast(tr('t_done', { a: nf(it.alive), d: nf(it.dead) }));
}

/* ==========================================================================
   16. Removed-links view (in Deleted view, not modal)
   ========================================================================== */

function cleanReadme() {
  let inCode = false, dropped = 0;
  const text = readmeText.split('\n').filter(line => {
    if (/^\s*```/.test(line)) { inCode = !inCode; return true; }
    if (!inCode) return true;
    if (removed.has(line.trim().split('#')[0])) { dropped++; return false; }
    return true;
  }).join('\n');
  return { text, dropped };
}

function remRender() {
  const info = $('remInfo2');
  info.textContent = !removed.size ? '' : (readmeText ? tr('rem_info', { n: nf(cleanReadme().dropped) }) : tr('rem_noreadme'));

  const list = $('remList2');
  if (!removed.size) {
    list.innerHTML = `<div class="empty-state"><div class="empty-state__icon">${IC.inbox}</div>
      <div class="empty-state__title">${tr('list_empty')}</div></div>`;
  } else {
    list.innerHTML = [...removed].map(u =>
      `<div class="sub-row" style="height: auto; min-height: 48px; padding: var(--space-2) var(--space-3);">
        <div class="sub-row__host" style="flex: 1 1 auto;">
          <small class="mono" style="direction: ltr;">${esc(u)}</small>
        </div>
        <div class="sub-row__actions">
          <button class="btn btn--sm btn--icon btn--ghost" data-r="${esc(u)}" title="${tr('restore')}">${IC.undo}</button>
        </div>
      </div>`
    ).join('');
  }

  // Buttons
  $('remAll2').innerHTML   = IC.undo + `<span>${tr('rem_all')}</span>`;
  $('remCopy2').innerHTML  = IC.copy + `<span>${tr('rem_copy')}</span>`;
  $('remClear2').innerHTML = IC.trash + `<span>${tr('rem_clear')}</span>`;
  $('rdCopy2').innerHTML   = IC.copy + `<span>${tr('rd_copy')}</span>`;
  $('rdDl2').innerHTML     = IC.dl + `<span>${tr('rd_dl')}</span>`;
  $('rdEdit2').innerHTML   = IC.open + `<span>${tr('rd_edit')}</span>`;

  // Badges
  setBadgePop('badgeDeleted', removed.size);
}

function initDeletedEvents() {
  $('remList2').addEventListener('click', e => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const u = b.dataset.r;
    removed.delete(u);
    ls.set('nx_removed', [...removed]);
    addLinks([u]);
    pushActivity(tr('act_sub_restored', { n: 1 }));
    remRender();
    render();
  });

  $('remAll2').addEventListener('click', () => {
    if (!removed.size) return;
    const l = [...removed];
    removed.clear();
    ls.set('nx_removed', []);
    addLinks(l);
    pushActivity(tr('act_sub_restored', { n: nf(l.length) }));
    remRender();
    render();
  });

  $('remCopy2').addEventListener('click', () => {
    if (!removed.size) return;
    copyText([...removed].join('\n'));
  });

  $('remClear2').addEventListener('click', async () => {
    if (!removed.size) return;
    if (!await askConfirm({ title: tr('clear_title'), msg: tr('clear_confirm'), ok: tr('clear_ok') })) return;
    removed.clear();
    ls.set('nx_removed', []);
    pushActivity(tr('act_clear_removed'));
    remRender();
    render();
  });

  $('rdCopy2').addEventListener('click', () => {
    if (!readmeText) return toast(tr('rem_noreadme'));
    const r = cleanReadme();
    copyText(r.text, tr('readme_copied', { n: nf(r.dropped) }));
  });

  $('rdDl2').addEventListener('click', () => {
    if (!readmeText) return toast(tr('rem_noreadme'));
    download(cleanReadme().text, 'README.md');
  });
}

/* ==========================================================================
   17. Overview dashboard (real data + count-up animations)
   ========================================================================== */

const ovPrev = { total: 0, alive: 0, dead: 0, opaque: 0, configs: 0 };

function renderOverview(animate = false) {
  const n = items.length;
  const S = {};
  let tc = 0, vc = 0;
  for (const i of items) {
    S[i.status] = (S[i.status] || 0) + 1;
    tc += i.total;
    vc += i.valid;
  }
  const c = s => S[s] || 0;
  const prob = c('dead') + c('empty') + c('invalid');

  const stats = [
    { key: 'total',   tone: '',        icon: IC.list,   v: n,           l: tr('ov_total'),   m: '' },
    { key: 'alive',   tone: 'success', icon: IC.okc,    v: c('alive'),  l: tr('ov_alive'),   m: '' },
    { key: 'dead',    tone: 'danger',  icon: IC.xc,     v: prob,        l: tr('ov_dead'),    m: '' },
    { key: 'opaque',  tone: 'neutral', icon: IC.eyeoff, v: c('opaque'), l: tr('ov_unknown'), m: '' },
    { key: 'configs', tone: 'success', icon: IC.tick,   v: vc,          l: tr('ov_configs'), m: `<i>${IC.list}</i> ${nf(tc)} ${tr('ov_total_cfg')}` }
  ];

  $('overviewStats').innerHTML = stats.map((s, idx) => `<div class="stat-card" data-tone="${s.tone}">
    <div class="stat-card__icon">${s.icon}</div>
    <div class="stat-card__body">
      <div class="stat-card__label">${s.l}</div>
      <div class="stat-card__value" id="ovv-${s.key}">${nf(s.v)}</div>
      <div class="stat-card__meta">${s.m}</div>
    </div>
  </div>`).join('');

  // Count-up animation (from previous value to new value)
  for (const s of stats) {
    const el = $('ovv-' + s.key);
    if (!el) continue;
    if (animate || ovPrev[s.key] !== s.v) {
      animateValue(el, ovPrev[s.key], s.v, 750);
    } else {
      el.textContent = nf(s.v);
    }
    ovPrev[s.key] = s.v;
  }

  // Distribution chips
  $('overviewChips').innerHTML = STATUS_KEYS.map(k => {
    const cnt = c(k);
    if (!cnt) return '';
    return `<span class="chip" data-status="${k}">
      <span class="status-pill__dot" style="background: currentColor; color: var(--st-${k}-fg);"></span>
      <span>${LBL(k)}</span>
      <span class="chip__count">${nf(cnt)}</span>
    </span>`;
  }).join('') || `<span class="empty-state__description">${tr('overview_no_data')}</span>`;

  // Protocol chips (aggregated)
  const protos = {};
  for (const i of items) {
    for (const p in i.protos) {
      protos[p] = (protos[p] || 0) + i.protos[p];
    }
  }
  const protoEntries = Object.entries(protos).sort((a, b) => b[1] - a[1]);
  $('overviewProtos').innerHTML = protoEntries.length
    ? protoEntries.map(([k, x]) =>
        `<span class="chip"><span class="sub-row__proto">${esc(k)}</span><span class="chip__count">${nf(x)}</span></span>`
      ).join('')
    : `<span class="empty-state__description">${tr('overview_no_data')}</span>`;
}

/* ==========================================================================
   18. Server Explorer (aggregates all configs across subscriptions)
   ========================================================================== */

let serverViewCache = null;  // { items: [{url, configs}], ts }
let serverFilter = { q: '', proto: '', status: '' };

async function buildServerCache() {
  // For each checked subscription, fetch its config list from the worker.
  // We only do this when the user opens the Server Explorer view, and we
  // cache the result until items[] changes.
  if (serverViewCache && serverViewCache.ts > Date.now() - 60_000) return serverViewCache;

  const validItems = items.filter(i => i.total > 0);
  const results = await Promise.all(validItems.map(async it => {
    const r = await call({ t: 'list', url: it.url, filter: 'all', offset: 0, limit: 10000 });
    return r ? { url: it.url, rows: r.rows || [] } : { url: it.url, rows: [] };
  }));

  serverViewCache = { items: results, ts: Date.now() };
  return serverViewCache;
}

async function renderServerView() {
  const empty = $('serverEmpty');
  const tbody = $('serverRows');
  if (!items.length || !items.some(i => i.total > 0)) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: var(--space-6);">
    <span class="spin" style="display: inline-block;"></span> Loading…
  </td></tr>`;

  const cache = await buildServerCache();
  const allRows = cache.items.flatMap(it => it.rows.map(r => ({ ...r, url: it.url })));

  // Apply filters
  const q = serverFilter.q.toLowerCase();
  const filtered = allRows.filter(r => {
    if (serverFilter.proto && r.proto !== serverFilter.proto) return false;
    if (serverFilter.status && r.st !== serverFilter.status) return false;
    if (q && !((r.name + ' ' + r.host).toLowerCase().includes(q))) return false;
    return true;
  });

  // Cap to first 500 rows to keep DOM size reasonable
  const capped = filtered.slice(0, 500);

  tbody.innerHTML = capped.map(r =>
    `<tr>
      <td class="mono" title="${esc(r.url)}">${esc(r.host)}</td>
      <td class="mono">${esc(r.port || '')}</td>
      <td><span class="sub-row__proto">${esc(r.proto)}</span></td>
      <td class="mono">${esc(r.net || '—')}</td>
      <td class="mono">${esc(r.sec || '—')}</td>
      <td>${r.d === 'ok' || r.d === 'ip' ? tag('ok', 'OK', 'DNS') : r.d === 'bad' ? tag('bad', 'NX', 'NXDOMAIN') : r.d === 'err' ? tag('warn', 'Err', 'Failed') : '—'}</td>
      <td>${stPill(r.st)}</td>
    </tr>`
  ).join('') || `<tr><td colspan="7" style="text-align: center; padding: var(--space-6); color: var(--text-tertiary);">${tr('none_found')}</td></tr>`;

  // Populate protocol filter
  const protos = [...new Set(allRows.map(r => r.proto))].sort();
  const curProto = serverFilter.proto;
  const protoSelect = $('serverProto');
  if (protoSelect.children.length !== protos.length + 1) {
    protoSelect.innerHTML = `<option value="">${tr('all_protos')}</option>` +
      protos.map(p => `<option value="${esc(p)}" ${p === curProto ? 'selected' : ''}>${esc(p)}</option>`).join('');
  } else {
    // Just update selection
    [...protoSelect.options].forEach(o => o.selected = (o.value === curProto));
  }

  // Dock badge
  setBadgePop('badgeServers', allRows.length);
}

function initServerViewEvents() {
  $('serverQ').addEventListener('input', e => { serverFilter.q = e.target.value.trim(); renderServerView(); });
  $('serverProto').addEventListener('change', e => { serverFilter.proto = e.target.value; renderServerView(); });
  $('serverStatus').addEventListener('change', e => { serverFilter.status = e.target.value; renderServerView(); });
}

/* ==========================================================================
   19. DNS Tools (manual lookup using worker)
   ========================================================================== */

async function resolveDnsManual(host) {
  const result = $('dnsResult');
  result.innerHTML = `<div class="card-body" style="color: var(--text-tertiary);">${IC.spin} ${tr('dns_resolving')}</div>`;

  // Try A and AAAA in parallel using the Cloudflare DoH endpoint directly
  // (we don't route through the worker because the worker's resolveHost
  // returns a status string, not the actual records).
  try {
    const [aRes, aaaaRes] = await Promise.all([
      fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(8000)
      }).then(r => r.json()).catch(() => null),
      fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=AAAA`, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(8000)
      }).then(r => r.json()).catch(() => null)
    ]);

    if (aRes && aRes.Status === 3 && aaaaRes && aaaaRes.Status === 3) {
      result.innerHTML = `<div class="card-body" style="color: var(--danger-text);">
        ${IC.xc} ${tr('dns_bad')}
      </div>`;
      return;
    }

    const aRecords = (aRes && aRes.Answer || []).filter(a => a.type === 1).map(a => a.data);
    const aaaaRecords = (aaaaRes && aaaaRes.Answer || []).filter(a => a.type === 28).map(a => a.data);

    if (!aRecords.length && !aaaaRecords.length) {
      result.innerHTML = `<div class="card-body" style="color: var(--text-tertiary);">
        ${IC.alert} ${tr('dns_err')}
      </div>`;
      return;
    }

    result.innerHTML = `
      <div class="dns-result-appear" style="display: grid; grid-template-columns: 1fr; gap: var(--space-2);">
        ${aRecords.length ? `<div class="card" style="background: var(--success-subtle); border-color: var(--success-border);">
          <div class="card-body">
            <div style="font-size: var(--text-xs); color: var(--success-text); font-weight: 600; margin-bottom: var(--space-1);">${tr('dns_a_record')}</div>
            <div class="mono" style="direction: ltr;">${aRecords.map(r => esc(r)).join('<br>')}</div>
          </div>
        </div>` : ''}
        ${aaaaRecords.length ? `<div class="card" style="background: var(--success-subtle); border-color: var(--success-border);">
          <div class="card-body">
            <div style="font-size: var(--text-xs); color: var(--success-text); font-weight: 600; margin-bottom: var(--space-1);">${tr('dns_aaaa_record')}</div>
            <div class="mono" style="direction: ltr;">${aaaaRecords.map(r => esc(r)).join('<br>')}</div>
          </div>
        </div>` : ''}
      </div>
    `;
  } catch(e) {
    result.innerHTML = `<div class="card-body" style="color: var(--danger-text);">${IC.alert} ${tr('dns_err')}</div>`;
  }
}

function initDnsToolsEvents() {
  $('dnsResolve').addEventListener('click', () => {
    const h = $('dnsInput').value.trim();
    if (h) resolveDnsManual(h);
  });
  $('dnsInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const h = $('dnsInput').value.trim();
      if (h) resolveDnsManual(h);
    }
  });
}

/* ==========================================================================
   20. Activity log (session-only)
   ========================================================================== */

function pushActivity(text) {
  const entry = { text, ts: Date.now() };
  activityLog.unshift(entry);
  if (activityLog.length > 50) activityLog.pop();
  if (currentView === 'activity') renderActivity();
}

function renderActivity() {
  const list = $('activityList');
  if (!activityLog.length) {
    list.innerHTML = `<div class="empty-state">
      <div class="empty-state__icon">${IC.clock}</div>
      <div class="empty-state__title">${tr('activity_empty_title')}</div>
      <div class="empty-state__description">${tr('activity_empty_desc')}</div>
    </div>`;
    return;
  }
  list.innerHTML = `<div style="display: flex; flex-direction: column; gap: var(--space-1);">` +
    activityLog.map(e => {
      const dt = new Date(e.ts);
      const time = dt.toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-US');
      return `<div class="activity-entry" style="display: flex; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); background: var(--bg-input);">
        <span class="mono" style="color: var(--text-tertiary); font-size: var(--text-xs); flex: none;">${time}</span>
        <span style="font-size: var(--text-sm); color: var(--text-secondary);">${esc(e.text)}</span>
      </div>`;
    }).join('') + `</div>`;
}

/* ==========================================================================
   21. Settings view events
   ========================================================================== */

function initSettingsEvents() {
  $$('#themeChips .chip').forEach(c => {
    c.addEventListener('click', () => setTheme(c.dataset.themeValue));
  });
  $$('#langChips .chip').forEach(c => {
    c.addEventListener('click', () => setLang(c.dataset.langValue));
  });

  // Sync dnsOnSetting with dnsOn
  const sync = () => { $('dnsOnSetting').checked = dnsOn; };
  sync();
  $('dnsOnSetting').addEventListener('change', e => {
    dnsOn = e.target.checked;
    ls.set('nx_dns', dnsOn);
    $('dnsOn').checked = dnsOn;
  });

  $('clearData').addEventListener('click', async () => {
    if (!await askConfirm({
      title: tr('settings_clear_data'),
      msg: tr('clear_confirm'),
      ok: tr('clear_ok'),
      danger: true
    })) return;
    try {
      const keys = ['nx_lang','nx_theme','nx_dns','nx_removed','nx_extra','nx_sidebarCollapsed','nx_stars','nx_nudge'];
      // Also clear legacy keys
      keys.push('sc_lang','sc_theme','sc_dns','sc_removed','sc_extra','sc_stars','sc_nudge');
      keys.forEach(k => localStorage.removeItem(k));
    } catch(e){}
    pushActivity(tr('act_data_cleared'));
    toast(tr('act_data_cleared'));
    setTimeout(() => location.reload(), 600);
  });
}

/* ==========================================================================
   22. Floating menu
   ========================================================================== */

let menuItems = [];

function openMenu(btn, its) {
  menuItems = its;
  const m = $('menu');
  m.innerHTML = its.map((x, i) => {
    if (x.href) {
      return `<a class="menu-item" data-mi="${i}" href="${esc(x.href)}" target="_blank" rel="noopener noreferrer">
        <span class="menu-item__icon">${x.icon || ''}</span>
        <span class="menu-item__label">${x.label}</span>
      </a>`;
    }
    if (x.get) {
      return `<div class="menu-item" data-mi="${i}" style="cursor: pointer;">
        <span class="menu-item__icon">${x.icon || ''}</span>
        <span class="menu-item__label">${x.label}</span>
        <span class="menu-item__count">${x.count != null ? nf(x.count) : ''}</span>
        <button class="btn btn--sm btn--icon btn--ghost" data-dl="${i}" title="${tr('download')}">${IC.dl}</button>
      </div>`;
    }
    return `<button class="menu-item ${x.danger ? 'menu-item--danger' : ''}" data-mi="${i}">
      <span class="menu-item__icon">${x.icon || ''}</span>
      <span class="menu-item__label">${x.label}</span>
    </button>`;
  }).join('');
  m.hidden = false;
  const r = btn.getBoundingClientRect();
  const w = m.offsetWidth;
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
}

const closeMenu = () => { $('menu').hidden = true; };

function initMenuEvents() {
  $('menu').addEventListener('click', async e => {
    const dl = e.target.closest('[data-dl]');
    const row = e.target.closest('[data-mi]');
    if (dl) {
      const x = menuItems[+dl.dataset.dl];
      closeMenu();
      const v = await x.get();
      download(v, x.file || 'list.txt');
      return;
    }
    if (row) {
      const x = menuItems[+row.dataset.mi];
      closeMenu();
      if (x.href) return;
      if (x.get) {
        const v = await x.get();
        copyText(v);
      } else if (x.fn) x.fn();
    }
  });
  document.addEventListener('click', e => {
    if (!$('menu').hidden && !e.target.closest('#menu') && !e.target.closest('[data-menu]')) closeMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
}

/* ==========================================================================
   23. Header / global events
   ========================================================================== */

function initHeaderEvents() {
  $('themeToggle').addEventListener('click', () => {
    // Cycle: dark -> light -> system -> dark
    const order = ['dark', 'light', 'system'];
    const idx = order.indexOf(themeMode);
    setTheme(order[(idx + 1) % order.length]);
    toast(tr('theme_' + themeMode));
  });

  $('langToggle').addEventListener('click', () => {
    setLang(lang === 'fa' ? 'en' : 'fa');
  });

  // Dialog backdrop click = close
  $$('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
  });
  $$('[data-close]').forEach(b => {
    b.addEventListener('click', () => b.closest('dialog').close());
  });
}

/* ==========================================================================
   24. Hash routing + scroll/resize
   ========================================================================== */

function initRoutingEvents() {
  addEventListener('hashchange', route);
  addEventListener('scroll', () => {
    if (!$('subsDetailMode').hidden) detSched();
    else if (currentView === 'subscriptions') paintSched();
  }, { passive: true });
  addEventListener('resize', () => {
    if (!$('subsDetailMode').hidden) detSched();
    else if (currentView === 'subscriptions') paintSched();
  });
}

/* ==========================================================================
   25. Bootstrap
   ========================================================================== */

function bootstrap() {
  // Place icons in static slots
  $('headerLogo').innerHTML   = IC.logo;

  // Init worker (separate file)
  if (!initWorker()) {
    // Worker failed to load — we can still show the UI, just no checks will work
    loadState = 'fail';
  }

  // Init all event listeners
  initNavigation();
  initRipple();
  initHeaderEvents();
  initListEvents();
  initDetailEvents();
  initDeletedEvents();
  initServerViewEvents();
  initDnsToolsEvents();
  initSettingsEvents();
  initMenuEvents();
  initRoutingEvents();

  // Apply theme + language
  applyTheme();
  ensureVazirFont();
  applyLang();

  // Set DNS checkbox state
  $('dnsOn').checked = dnsOn;

  // Load user-added extras
  const addedExtras = addLinks(extras);

  // Fetch README from new repo
  fetch(README, { cache: 'no-store' })
    .then(r => r.ok ? r.text() : Promise.reject())
    .then(md => {
      readmeText = md;
      loadState = 'ready';
      const addedReadme = addLinks(parseReadme(md));
      render();
      route();
    })
    .catch(() => {
      loadState = 'fail';
      render();
    });

  // Initial render
  render();
  renderOverview();
  remRender();
  renderActivity();

  // Route to detail if hash present
  route();
}

// Wait for DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}

})();
