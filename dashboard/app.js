// Lumen Ledger. Renders window.RADAR, written beside this folder by main.ts.
// impliedValue multiplies TVL by the category multiple, the growth factor, and
// the tenure factor. farm steps on each row are the board file's own strings.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA) {
    app.textContent = 'Lumen Ledger has no data.js beside this folder. Run node main.ts, then open the page from that output.';
    return;
  }
  var PAGE = 15;
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'board', sort: 'implied', dir: -1, page: 0, selected: '' };

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var sign = n < 0 ? '-' : '';
    var v = Math.abs(n);
    if (v >= 1e9) return sign + '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return sign + '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return sign + '$' + (v / 1e3).toFixed(1) + 'K';
    return sign + '$' + Math.round(v);
  }
  function exact(n) {
    return '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) { return d === null || d === undefined ? 'unreported' : d + 'd'; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  function readHash() {
    var q = new URLSearchParams(location.hash.replace(/^#/, ''));
    state.q = q.get('q') || '';
    state.category = q.get('category') || 'all';
    state.chain = q.get('chain') || 'all';
    state.watch = q.get('watch') === '1';
    state.tab = q.get('tab') === 'live' ? 'live' : 'board';
    state.sort = q.get('sort') || 'implied';
    state.dir = q.get('dir') === '1' ? 1 : -1;
    state.page = Math.max(0, parseInt(q.get('page') || '0', 10) || 0);
    state.selected = q.get('p') || '';
  }
  function writeHash() {
    var q = new URLSearchParams();
    if (state.q) q.set('q', state.q);
    if (state.category !== 'all') q.set('category', state.category);
    if (state.chain !== 'all') q.set('chain', state.chain);
    if (state.watch) q.set('watch', '1');
    if (state.tab === 'live') q.set('tab', 'live');
    if (state.sort !== 'implied') q.set('sort', state.sort);
    if (state.dir === 1) q.set('dir', '1');
    if (state.page) q.set('page', String(state.page));
    if (state.selected) q.set('p', state.selected);
    var next = q.toString();
    history.replaceState(null, '', next ? '#' + next : location.pathname + location.search);
  }

  // Same arithmetic main.ts stored on the row: TVL x multiple x growth x tenure.
  function pageImplied(row) {
    var raw = Math.round(row.tvl_usd * row.multiple * row.growth_factor * row.tenure_factor);
    return Math.max(1, raw);
  }
  function thesis(row) {
    var peers = row.sample + ' token-bearing peer' + (row.sample === 1 ? '' : 's');
    var mult = row.category || 'Uncategorized';
    var blend = row.blended ? ' blended with the global median' : '';
    var growth = row.change_7d === null ? 'Seven-day TVL change is unreported, so the growth factor is ' + row.growth_factor.toFixed(4) + '.' : 'Seven-day TVL change is ' + fmtPct(row.change_7d) + ', a growth factor of ' + row.growth_factor.toFixed(4) + '.';
    var age = row.age_days === null ? 'Days listed are unreported, so the tenure factor stays 1.00.' : 'It has been listed ' + row.age_days + ' days with no token on record, a tenure factor of ' + row.tenure_factor.toFixed(2) + '.';
    return row.name + ' records no token. The ' + mult + ' multiple is ' + row.multiple.toFixed(4) + 'x TVL from ' + peers + blend + '. ' + growth + ' ' + age;
  }
  function splitStep(s) {
    var costAt = s.lastIndexOf(' Cost: ');
    var timeAt = s.lastIndexOf(' Time: ');
    if (costAt < 0 || timeAt < 0) return { text: s, cost: '', time: '' };
    return { text: s.slice(0, costAt), cost: s.slice(costAt + 7, timeAt).replace(/\.$/, ''), time: s.slice(timeAt + 7).replace(/\.$/, '') };
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, r.chains.join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -1e99 : a.change_7d; bv = b.change_7d === null ? -1e99 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? 1e99 : a.age_days; bv = b.age_days === null ? 1e99 : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return cmp(a.slug, b.slug);
    });
  }
  function categories() {
    var set = {};
    DATA.rows.forEach(function (r) { set[r.category || 'Uncategorized'] = 1; });
    return Object.keys(set).sort(cmp);
  }
  function chains() {
    var set = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { set[c] = 1; }); });
    return Object.keys(set).sort(cmp);
  }
  function covered() {
    var n = 0;
    DATA.rows.forEach(function (r) { if (r.on_watchlist) n += 1; });
    return n;
  }

  function rail() {
    var cats = categories().map(function (name) {
      var rec = DATA.comparables[name];
      var sample = rec ? rec.sample : 0;
      var used = DATA.rows.find(function (r) { return (r.category || 'Uncategorized') === name; });
      return { name: name, sample: sample, multiple: used ? used.multiple : DATA.global_median };
    }).sort(function (a, b) { return b.sample - a.sample || cmp(a.name, b.name); }).slice(0, 14);
    return el('aside', { class: 'rail' },
      el('div', { class: 'mark' }, el('div', { class: 'word' }, 'Lumen', el('small', { text: 'LEDGER' }))),
      el('div', { class: 'kicker', text: 'Snapshot ' + DATA.as_of + ' · records no token, not a price' }),
      el('div', { class: 'formula' },
        el('b', { text: 'Implied value' }),
        el('div', { class: 'eq', text: 'round(TVL × category multiple × growth factor × tenure factor)' }),
        el('p', { text: 'Category multiple is the median mcap/TVL of token-bearing peers. Under 4 peers, it blends with the global median (' + DATA.global_median.toFixed(3) + '×, n=' + DATA.comparable_count + '). No name is special-cased.' })
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist' }), el('b', { text: covered() + '/' + DATA.watchlist_size })),
        el('div', { class: 'stat' }, el('span', { text: 'Rows' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'stat' }, el('span', { text: 'Off the watchlist' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'stat' }, el('span', { text: 'Token set aside' }), el('b', { text: String(DATA.set_aside) }))
      ),
      el('div', { class: 'multiples' }, cats.map(function (c) {
        return el('div', { class: 'mult' }, el('span', { text: c.name }), el('b', { text: c.multiple.toFixed(2) + '× · ' + c.sample }));
      })),
      el('div', { class: 'legend' }, el('div', null, el('i', { class: 'dot wl' }), 'Watchlist, at or above the floor'), el('div', null, el('i', { class: 'dot early' }), 'Off the watchlist, still pre-token'))
    );
  }


  function controls(shown, total) {
    var search = el('input', { id: 'q', type: 'search', value: state.q, placeholder: 'Name, slug, chain', 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; state.page = 0; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories().map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; state.page = 0; state.selected = ''; writeHash(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains().map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chain.addEventListener('change', function () { state.chain = chain.value; state.page = 0; writeHash(); render(); });
    var watch = el('input', { type: 'checkbox', id: 'watch' });
    if (state.watch) watch.checked = true;
    watch.addEventListener('change', function () { state.watch = watch.checked; state.page = 0; writeHash(); render(); });
    function tab(id, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === id ? 'true' : 'false', text: label, onclick: function () { state.tab = id; state.selected = ''; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('label', { class: 'check' }, watch, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Set' }), el('div', { class: 'tabs' }, tab('board', 'Launch board'), tab('live', 'Already trading'))),
      el('span', { class: 'count', text: state.tab === 'live' ? DATA.live.length + ' shown of ' + DATA.set_aside + ' with a token' : shown + ' of ' + total + ' rows' })
    );
  }
  function chips() {
    var items = [];
    if (state.category !== 'all') items.push('Category: ' + state.category);
    if (state.chain !== 'all') items.push('Chain: ' + state.chain);
    if (state.watch) items.push('Watchlist only');
    if (state.q) items.push('Search: ' + state.q);
    if (!items.length) return null;
    return el('div', { class: 'chips' }, items.map(function (t) { return el('span', { class: 'chip', text: t }); }));
  }
  function sortBtn(key, label) {
    var mark = state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return el('th', { class: key === 'name' ? '' : 'num', scope: 'col' },
      el('button', { type: 'button', text: label + mark, onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        state.page = 0; writeHash(); render();
      } })
    );
  }


  function openRow(slug) { state.selected = slug; writeHash(); render(); }
  function boardTable(list) {
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (state.page > pages - 1) state.page = 0;
    var slice = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
    var body = el('tbody', null, slice.map(function (r) {
      var g = r.change_7d;
      return el('tr', { class: 'row', tabindex: '0', onclick: function () { openRow(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter') openRow(r.slug); } },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('i', { class: r.on_watchlist ? 'dot wl' : 'dot early' }), r.name), el('div', { class: 'subname', text: (r.category || 'Uncategorized') + ' · ' + (r.chains[0] || '—') })),
        el('td', { class: 'num', text: money(r.tvl_usd) }),
        el('td', { class: 'num ' + (g > 0 ? 'up' : g < 0 ? 'down' : ''), text: fmtPct(g) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: money(r.implied_value_usd) })
      );
    }));
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, sortBtn('rank', 'Rank'), sortBtn('name', 'Protocol'), sortBtn('tvl', 'TVL'), sortBtn('growth', '7d'), sortBtn('age', 'Listed'), sortBtn('implied', 'Implied'))),
        body
      )),
      el('div', { class: 'pager' },
        el('button', { type: 'button', text: 'Previous', onclick: function () { state.page = Math.max(0, state.page - 1); writeHash(); render(); } }),
        el('span', { text: 'Page ' + (state.page + 1) + ' of ' + pages }),
        el('button', { type: 'button', text: 'Next', onclick: function () { state.page = Math.min(pages - 1, state.page + 1); writeHash(); render(); } })
      )
    );
  }
  function detail(row) {
    var check = pageImplied(row);
    var ok = check === row.implied_value_usd;
    return el('div', { class: 'panel detail' },
      el('button', { class: 'back', type: 'button', text: '← Back to the board', onclick: function () { state.selected = ''; writeHash(); render(); } }),
      el('h1', { text: row.name }),
      el('div', { class: 'badges' },
        el('span', { class: 'badge', text: 'Rank ' + row.rank }),
        el('span', { class: 'badge', text: row.category || 'Uncategorized' }),
        el('span', { class: 'badge', text: row.on_watchlist ? 'Watchlist' : (row.tvl_usd < DATA.floor_usd ? 'Early, below the floor' : 'Off the watchlist') }),
        el('span', { class: 'badge', text: 'Records no token' })
      ),
      el('div', { class: 'hero' },
        el('div', { class: 'value' }, el('span', { text: 'Implied value' }), el('b', { text: exact(row.implied_value_usd) }), el('em', { text: DATA.model_version + ' · not a market price' })),
        el('div', { class: 'math' },
          el('p', { text: thesis(row) }),
          el('code', { text: 'round(' + exact(row.tvl_usd) + ' × ' + row.multiple.toFixed(4) + ' × ' + row.growth_factor.toFixed(4) + ' × ' + row.tenure_factor.toFixed(2) + ') = ' + exact(check) }),
          el('div', { class: 'match', text: ok ? 'Page check matches the board file.' : 'Page check differs by $' + Math.abs(check - row.implied_value_usd) + '.' })
        )
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'TVL' }), el('b', { text: exact(row.tvl_usd) })),
        el('div', { class: 'fact' }, el('span', { text: '7-day change' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'fact' }, el('span', { text: 'Listed' }), el('b', { text: row.listed_at || 'unreported' })),
        el('div', { class: 'fact' }, el('span', { text: 'Chains' }), el('b', { text: row.chains.slice(0, 3).join(', ') || '—' }))
      ),
      el('div', { class: 'steps' }, row.farm_steps.map(function (s, i) {
        var part = splitStep(s);
        return el('div', { class: 'step' }, el('div', { class: 'n', text: String(i + 1) }), el('div', null, el('p', { text: part.text }), el('div', { class: 'meta', text: part.cost + ' · ' + part.time })));
      })),
      el('p', { class: 'rules', text: 'Plan rules, same for every row: capital follows TVL bands, gas follows the first chain, hold follows days listed, and the action follows the category. No name is special-cased.' })
    );
  }


  function liveTable() {
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { text: 'Protocol' }), el('th', { text: 'Category' }),
          el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }), el('th', { class: 'num', text: 'Mcap / TVL' })
        )),
        el('tbody', null, DATA.live.map(function (r) {
          return el('tr', null,
            el('td', null, el('div', { class: 'name', text: r.name }), el('div', { class: 'subname', text: 'Token on record · not ranked' })),
            el('td', { text: r.category || 'Uncategorized' }),
            el('td', { class: 'num', text: money(r.tvl_usd) }),
            el('td', { class: 'num', text: money(r.mcap_usd) }),
            el('td', { class: 'num', text: r.ratio.toFixed(2) + '×' })
          );
        }))
      )),
      el('p', { class: 'rules', text: 'These protocols already have a symbol or CoinGecko id, so they are off the launch board. Their market caps, outside CEX, bridge, and liquid-staking categories, are the peers behind each category multiple.' })
    );
  }
  function render() {
    var active = document.activeElement && document.activeElement.id;
    var caret = active === 'q' && document.getElementById('q') ? document.getElementById('q').selectionStart : null;
    var list = sorted(filtered());
    var selected = state.selected ? DATA.rows.find(function (r) { return r.slug === state.selected; }) : null;
    var body;
    if (state.tab === 'live') body = liveTable();
    else if (selected) body = detail(selected);
    else if (!list.length) body = el('div', { class: 'panel empty', text: 'No protocol matches this filter.' });
    else body = boardTable(list);
    var showControls = !(selected && state.tab === 'board');
    app.replaceChildren(rail(), el('main', { class: 'stage', id: 'board' }, showControls ? controls(list.length, DATA.rows.length) : null, state.tab === 'board' && !selected ? chips() : null, body));
    app.setAttribute('aria-busy', 'false');
    if (active === 'q') {
      var box = document.getElementById('q');
      if (box) { box.focus(); if (caret !== null) box.setSelectionRange(caret, caret); }
    }
  }
  readHash();
  render();
  window.addEventListener('hashchange', function () { readHash(); render(); });
})();

