(function () {
  'use strict';

  var C = window.SKILL_CONFIG || {};
  var API = String(C.API_BASE || '').replace(/\/+$/, '');
  // Allowed values come from skills.json, which takes them from server/lib/validate.js.
  var DOMAINS = [];
  var STATUSES = [];
  var ACTIVATIONS = [];
  var BRANCH = C.REPO_BRANCH || 'main';
  var TOKEN_KEY = 'srr_token';
  var LOCAL_LIB_KEY = 'srr_library';
  var TEXT_EXT = /\.(md|txt|json|jsonl|yaml|yml|csv)$/i;

  // ------------------------------------------------------------------ helpers

  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(label, cls, onClick) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function link(text, href, external) {
    var a = el('a', null, text);
    a.href = href;
    if (external) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  function httpsOnly(u) { return /^https:\/\/[^\s]+$/.test(u || '') ? u : null; }
  function row(dl, k, v) { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v)); }
  function day(d) { return d ? new Date(d).toISOString().slice(0, 10) : ''; }
  function lines(t) { return String(t || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, 5000);
  }

  // ------------------------------------------------------------------ data

  // Published skills come from skills.json, built from skills/<id>/ by scripts/build-index.mjs.
  var skills = [];
  var byId = {};
  var skillsError = '';

  function loadSkills() {
    return fetch('skills.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        var a = data.allowed || {};
        STATUSES = a.statuses || [];
        DOMAINS = a.domains || [];
        ACTIVATIONS = a.activations || [];
        skills = (data.skills || []).map(function (s) {
          s.verification = s.verified || null; // the meta.json object, or null
          s.verified = !!s.verified;
          s.version = s.version || 1;
          s.owners = s.owners || [];
          s.authors = s.authors || [];
          s.keywords = s.keywords || [];
          s.domains = s.domains || [];
          s.files = s.files || [];
          return s;
        });
        byId = {};
        skills.forEach(function (s) { byId[s.id] = s; });
      })
      .catch(function (e) {
        skillsError = 'Could not load the skill list (' + e.message + '). Reload the page to try again.';
      });
  }

  function repoFileUrl(s, file) {
    var base = httpsOnly(C.REPO_URL);
    return base ? base.replace(/\/+$/, '') + '/blob/' + encodeURIComponent(BRANCH) + '/skills/' + s.id + '/' + file : null;
  }

  var me = null;          // signed-in user from GET /me
  var library = {};       // skill_id -> { skill_id, saved_at, saved_version, saved_verified, note }
  var mine = { submissions: [], claims: [] };
  var apiDown = false;
  var editing = null;     // editor state on the My skills tab

  // ------------------------------------------------------------------ API

  function token() { return store(TOKEN_KEY) || ''; }

  function api(method, path, body) {
    var headers = { Authorization: 'Bearer ' + token() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: method, headers: headers, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (r.status === 401 && token()) clearSession();
          if (!r.ok) {
            var e = new Error(data.error || ('Request failed (' + r.status + ')'));
            e.status = r.status; e.data = data;
            throw e;
          }
          return data;
        });
      }, function () {
        apiDown = true;
        renderHeader();
        var e = new Error('Cannot reach the account service. Browsing still works.');
        e.status = 0;
        throw e;
      });
  }

  function clearSession() {
    store(TOKEN_KEY, null);
    me = null;
    library = store(LOCAL_LIB_KEY) || {};
    mine = { submissions: [], claims: [] };
    editing = null;
    renderAll();
  }

  function signIn() {
    if (!API) return toast('Accounts are not set up on this site yet. See the Guidelines tab to submit by pull request.');
    location.href = API + '/auth/github/start?return=' + encodeURIComponent(location.href);
  }

  function signOut() {
    var done = function () { clearSession(); location.hash = '#skills'; toast('Signed out.'); };
    api('POST', '/auth/logout', {}).then(done, done);
  }

  // After GitHub, the API sends people back with #login=<one-time code>&to=<hash>.
  function finishLogin() {
    var m = location.hash.match(/^#login=([^&]+)&to=(.*)$/);
    if (!m) return Promise.resolve();
    var to = decodeURIComponent(m[2] || '');
    history.replaceState(null, '', location.pathname + location.search + (to ? '#' + to : ''));
    return api('POST', '/auth/exchange', { code: m[1] })
      .then(function (r) { store(TOKEN_KEY, r.token); }, function (e) { toast('Sign in failed: ' + e.message); });
  }

  function loadAccount() {
    library = store(LOCAL_LIB_KEY) || {};
    if (!API || !token()) return Promise.resolve();
    return api('GET', '/me').then(function (r) {
      me = r.user;
      var local = store(LOCAL_LIB_KEY) || {};
      var ids = Object.keys(local);
      var p = ids.length
        ? api('POST', '/me/library/merge', { items: ids.map(function (id) { return local[id]; }) })
        : api('GET', '/me/library');
      return p.then(function (lib) {
        if (ids.length) { store(LOCAL_LIB_KEY, null); toast(ids.length + ' skill(s) saved on this device were added to your library.'); }
        library = {};
        lib.items.forEach(function (x) { library[x.skill_id] = x; });
        return loadMine();
      });
    }).catch(function () { /* signed out or API down; header shows it */ });
  }

  function loadMine() {
    if (!me) return Promise.resolve();
    return api('GET', '/me/skills').then(function (r) { mine = r; });
  }

  // ------------------------------------------------------------------ library actions

  function isSaved(id) { return !!library[id]; }

  function toggleSave(s) {
    var saved = isSaved(s.id);
    if (me) {
      var p = saved
        ? api('DELETE', '/me/library/' + encodeURIComponent(s.id)).then(function () { delete library[s.id]; })
        : api('PUT', '/me/library/' + encodeURIComponent(s.id), { saved_version: s.version, saved_verified: s.verified })
          .then(function (r) { library[s.id] = r.item; });
      p.then(refreshLists, function (e) { toast(e.message); });
    } else {
      if (saved) delete library[s.id];
      else library[s.id] = { skill_id: s.id, saved_at: new Date().toISOString(), saved_version: s.version, saved_verified: s.verified, note: '' };
      store(LOCAL_LIB_KEY, library);
      refreshLists();
      if (!saved && API) toast('Saved on this device. Sign in to keep your library on every device.');
    }
  }

  function saveNote(id, note) {
    if (!library[id] || library[id].note === note) return;
    library[id].note = note;
    if (me) api('PUT', '/me/library/' + encodeURIComponent(id), { note: note }).then(function () { toast('Note saved.'); }, function (e) { toast(e.message); });
    else store(LOCAL_LIB_KEY, library);
  }

  function libraryFlags(s) {
    var x = library[s.id], out = [];
    if (!x) return out;
    if (x.saved_version != null && s.version > x.saved_version) out.push('Updated since you saved it');
    if (x.saved_verified === false && s.verified) out.push('Now verified by authors');
    if (x.saved_verified === true && !s.verified) out.push('Verified badge removed');
    return out;
  }

  // ------------------------------------------------------------------ skill rows

  function isOwner(s) { return !!me && s.owners.some(function (o) { return o && o.github_id === me.github_id; }); }

  function saveButton(s, inSummary) {
    var saved = isSaved(s.id);
    var b = btn(saved ? '★ Saved' : '☆ Save', 'small' + (saved ? '' : ' ghost'), function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleSave(s);
    });
    b.setAttribute('aria-pressed', saved ? 'true' : 'false');
    b.setAttribute('aria-label', (saved ? 'Remove ' : 'Save ') + s.name + (saved ? ' from' : ' to') + ' your library');
    if (inSummary) b.classList.add('save');
    return b;
  }

  function render(s, ctx) {
    var d = el('details', 'skill');
    d.dataset.id = s.id;
    var sum = el('summary');
    sum.appendChild(el('span', 'name', s.name));
    var b = el('span', 'badges');
    b.appendChild(el('span', 'badge ' + (s.verified ? 'b-ver' : 'b-unver'), s.verified ? 'Verified by authors' : 'Not verified'));
    b.appendChild(el('span', 'badge ' + (s.status === 'Published' ? 'b-pub' : 'b-rev'), s.status));
    b.appendChild(saveButton(s, true));
    sum.appendChild(b);
    sum.appendChild(el('span', 'cite', s.short + ' · ' + (s.authors[0] || '') + (s.authors.length > 1 ? ' et al.' : '') + ' · ' + s.venue));
    var tg = el('span', 'tags');
    tg.appendChild(document.createTextNode('Domain:'));
    s.domains.forEach(function (t) { tg.appendChild(el('span', 'tag', t)); });
    tg.appendChild(document.createTextNode('Activation:'));
    tg.appendChild(el('span', 'tag type', s.activation));
    if (ctx === 'library') libraryFlags(s).forEach(function (f) { tg.appendChild(el('span', 'tag flag', f)); });
    sum.appendChild(tg);
    d.appendChild(sum);

    var body = el('div', 'body'), left = el('div'), right = el('div');
    left.appendChild(el('h3', null, 'What it does'));
    left.appendChild(el('p', null, s.description));
    left.appendChild(el('h3', null, 'Paper'));
    var p = el('p');
    var href = httpsOnly(s.url);
    p.appendChild(href ? link(s.paper, href, true) : el('span', null, s.paper));
    p.appendChild(document.createTextNode('. ' + s.authors.join(', ') + '. ' + s.venue + '.'));
    left.appendChild(p);
    left.appendChild(el('h3', null, s.keywords_source === 'paper' ? 'Paper keywords (verbatim from the paper)' : 'Keywords (added by submitter; the paper lists none)'));
    left.appendChild(el('p', null, s.keywords.join(', ')));
    left.appendChild(el('h3', null, 'SKILL.md'));
    var text = s.skill_md;
    left.appendChild(el('pre', null, text));
    if (s.files.length) {
      left.appendChild(el('h3', null, 'Other files'));
      var ul = el('ul', 'files');
      s.files.forEach(function (f) {
        var li = el('li');
        var u = repoFileUrl(s, f);
        li.appendChild(u ? link(f, u, true) : el('span', 'path', f));
        ul.appendChild(li);
      });
      left.appendChild(ul);
    }
    var act = el('div', 'actions');
    act.appendChild(btn('Download SKILL.md', null, function () { download('SKILL.md', text, 'text/markdown'); }));
    act.appendChild(saveButton(s, false));
    act.appendChild(link('Link to this skill', '#skill/' + s.id));
    if (isOwner(s)) act.appendChild(btn('Edit', 'ghost', function () { openEditor('edit', s); }));
    act.appendChild(el('span', 'path', 'skills/' + s.id + '/'));
    left.appendChild(act);

    if (ctx === 'library' && library[s.id]) {
      var x = library[s.id];
      right.appendChild(el('h3', null, 'In your library'));
      right.appendChild(el('p', null, 'Saved ' + day(x.saved_at)));
      var lab = el('label', 'field', 'Private note');
      var ta = el('textarea');
      ta.rows = 3;
      ta.maxLength = 1000;
      ta.value = x.note || '';
      ta.addEventListener('change', function () { saveNote(s.id, ta.value); });
      lab.appendChild(ta);
      right.appendChild(lab);
    }

    right.appendChild(el('h3', null, 'Verification'));
    var v = el('dl');
    var vd = s.verification;
    if (vd) {
      row(v, 'Verified by', vd.by || '');
      row(v, 'Date', vd.date || '');
      row(v, 'Generated with', vd.generator || '');
      row(v, 'Verified on', (vd.models || []).join(', '));
      row(v, 'Conditions', vd.conditions || '');
      var tests = s.files.filter(function (f) { return f.indexOf('tests/') === 0; });
      var td = el('dd');
      var tu = tests.length && repoFileUrl(s, 'tests');
      if (tu) td.appendChild(link('tests/ (' + tests.length + (tests.length === 1 ? ' file)' : ' files)'), tu.replace('/blob/', '/tree/'), true));
      else td.textContent = tests.length ? 'tests/' : 'None yet';
      v.appendChild(el('dt', null, 'Tests'));
      v.appendChild(td);
    } else {
      row(v, 'Verified by', 'No one yet');
    }
    right.appendChild(v);
    var note = el('p', 'note', s.verified
      ? 'Outside the listed conditions the skill has not been tested by the authors. Test it yourself before use. '
      : 'Generated by the pipeline and not checked by the paper’s authors. Test it before use. ');
    if (s.verified) note.appendChild(link('Guidelines for users', '#guidelines'));
    else {
      var rv = el('a', null, 'Are you an author? Request verification');
      rv.href = '#mine';
      rv.addEventListener('click', function (e) { e.preventDefault(); openEditor('verify', s); });
      note.appendChild(rv);
    }
    right.appendChild(note);
    right.appendChild(el('h3', null, 'Paper status'));
    right.appendChild(el('p', null, s.status));
    right.appendChild(el('h3', null, 'Activation'));
    right.appendChild(el('p', null, s.activation));

    body.appendChild(left);
    body.appendChild(right);
    d.appendChild(body);
    return d;
  }

  // ------------------------------------------------------------------ search and filters (section 6 of the spec)

  function makeBrowser(root, opts) {
    var controls = el('div', 'controls');
    function labelled(text, input, cls) {
      var l = el('label', cls, text);
      l.appendChild(input);
      controls.appendChild(l);
      return input;
    }
    function select(options) {
      var s = el('select');
      s.appendChild(el('option', null, 'All')).value = '';
      options.forEach(function (o) {
        var opt = el('option', null, o[1]);
        opt.value = o[0];
        s.appendChild(opt);
      });
      return s;
    }
    var pairs = function (xs) { return xs.map(function (x) { return [x, x]; }); };
    var q = el('input');
    q.type = 'search';
    q.placeholder = opts.placeholder || 'e.g. caregiving, n-of-1, chatbots';
    labelled('Search', q, 'grow');
    var fVer = labelled('Verification', select([['yes', 'Author-verified'], ['no', 'Not verified']]));
    var fStatus = labelled('Paper status', select(pairs(STATUSES)));
    var fDomain = labelled('Domain', select(pairs(DOMAINS)));
    var fType = labelled('Activation', select(pairs(ACTIVATIONS)));
    var countP = el('p', 'count');
    var count = el('span');
    count.setAttribute('aria-live', 'polite');
    countP.appendChild(count);
    countP.appendChild(document.createTextNode(' · '));
    countP.appendChild(link('How search works', '#how'));
    var list = el('div', 'box list');
    root.appendChild(controls);
    root.appendChild(countP);
    root.appendChild(list);

    function update() {
      var words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      var openIds = {};
      list.querySelectorAll('details[open]').forEach(function (d) { openIds[d.dataset.id] = true; });
      var shown = opts.source().filter(function (s) {
        if (fVer.value && (fVer.value === 'yes') !== s.verified) return false;
        if (fStatus.value && fStatus.value !== s.status) return false;
        if (fDomain.value && s.domains.indexOf(fDomain.value) < 0) return false;
        if (fType.value && fType.value !== s.activation) return false;
        var hay = [s.name, s.short, s.description, s.paper, s.venue, s.activation]
          .concat(s.authors, s.keywords, s.domains, opts.extraHay ? [opts.extraHay(s)] : []).join(' ').toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      }).sort(function (a, b) { return (b.verified - a.verified) || a.name.localeCompare(b.name); });

      list.textContent = '';
      if (skillsError) list.appendChild(el('p', 'empty', skillsError));
      else if (!shown.length) list.appendChild(el('p', 'empty', opts.source().length
        ? 'No skills match. Search matches exact letters only, so try a shorter word or clear a filter.'
        : opts.emptyText));
      shown.forEach(function (s) {
        var d = render(s, opts.ctx);
        if (openIds[s.id]) d.open = true;
        list.appendChild(d);
      });
      var nv = shown.filter(function (s) { return s.verified; }).length;
      count.textContent = shown.length + (shown.length === 1 ? ' skill' : ' skills') + ' · ' + nv + ' author-verified';
    }
    function reset() { q.value = ''; [fVer, fStatus, fDomain, fType].forEach(function (s) { s.value = ''; }); update(); }
    [q, fVer, fStatus, fDomain, fType].forEach(function (c) { c.addEventListener('input', update); });
    update();
    return { update: update, reset: reset, list: list };
  }

  // Created once skills.json has loaded, because the filters need the allowed values.
  var mainBrowser = null, libBrowser = null;
  function makeBrowsers() {
    mainBrowser = makeBrowser($('#skillsBrowser'), {
      ctx: 'skills',
      source: function () { return skills; },
      emptyText: 'No skills yet.',
    });
    libBrowser = makeBrowser($('#libraryBrowser'), {
      ctx: 'library',
      placeholder: 'Search your saved skills and notes',
      source: function () { return skills.filter(function (s) { return isSaved(s.id); }); },
      extraHay: function (s) { return (library[s.id] && library[s.id].note) || ''; },
      emptyText: 'Your library is empty. Choose “☆ Save” on any skill to add it here.',
    });
  }

  function renderLibraryExtras() {
    var info = $('#libraryInfo');
    info.textContent = '';
    if (!me) {
      var p = el('p', 'note', API
        ? 'Saved on this device only. Sign in to keep your library on every device. Skills you save now are added to your account when you sign in. '
        : 'Saved in this browser only.');
      if (API) p.appendChild(btn('Sign in with GitHub', 'small', signIn));
      info.appendChild(p);
    }
    var gone = skillsError ? [] : Object.keys(library).filter(function (id) { return !byId[id]; });
    if (gone.length) {
      var box = el('div', 'box pad');
      box.appendChild(el('h2', null, 'No longer available'));
      box.appendChild(el('p', 'who', 'These saved skills were removed from the repository.'));
      gone.forEach(function (id) {
        var r = el('div', 'actions');
        r.appendChild(el('span', 'path', id));
        r.appendChild(btn('Remove', 'small ghost', function () { toggleSave({ id: id }); }));
        box.appendChild(r);
      });
      info.appendChild(box);
    }
  }

  function refreshLists() {
    if (!mainBrowser) return;
    mainBrowser.update();
    libBrowser.update();
    renderLibraryExtras();
    $('#libCount').textContent = Object.keys(library).length ? ' (' + Object.keys(library).length + ')' : '';
  }

  // ------------------------------------------------------------------ header

  function renderHeader() {
    var acct = $('#acct');
    acct.textContent = '';
    if (me) {
      var menu = el('details', 'menu');
      var sum = el('summary', 'btn ghost');
      var av = httpsOnly(me.avatar_url);
      if (av) {
        var img = el('img', 'avatar');
        img.src = av;
        img.alt = '';
        sum.appendChild(img);
      }
      sum.appendChild(document.createTextNode(me.display_name || me.github_login));
      menu.appendChild(sum);
      var pop = el('div', 'menu-pop');
      [['Library', '#library'], ['My skills', '#mine'], ['Account', '#account']].concat(me.maintainer ? [['Review dashboard', '#review']] : [])
        .forEach(function (x) {
          var a = link(x[0], x[1]);
          a.addEventListener('click', function () { menu.open = false; });
          pop.appendChild(a);
        });
      var so = btn('Sign out', 'linkish', function () { menu.open = false; signOut(); });
      pop.appendChild(so);
      menu.appendChild(pop);
      acct.appendChild(menu);
    } else {
      var b = btn('Sign in with GitHub', null, signIn);
      b.title = 'New here? Signing in for the first time creates your account.';
      acct.appendChild(b);
    }
    $('#tabReview').hidden = !(me && me.maintainer);
    $('#apiDown').hidden = !apiDown;
  }

  // ------------------------------------------------------------------ My skills

  var STATE_TEXT = { draft: 'Draft', submitted: 'Submitted', changes_requested: 'Changes requested', merged: 'Published', closed: 'Closed', rejected: 'Rejected', withdrawn: 'Withdrawn' };
  var KIND_TEXT = { new: 'New skill', edit: 'Edit', verify: 'Verification' };

  function signInPrompt(root, text) {
    var box = el('div', 'box pad');
    box.appendChild(el('p', null, text));
    box.appendChild(btn('Sign in with GitHub', null, signIn));
    box.appendChild(el('p', 'who', 'New here? Signing in for the first time creates your account. The site never sees your GitHub password.'));
    root.appendChild(box);
  }

  function noAccounts(root) {
    var p = el('p', 'note', 'Accounts are not set up on this site yet. You can still submit a skill by opening a pull request on GitHub. ');
    p.appendChild(link('See the author guidelines', '#guidelines'));
    root.appendChild(p);
  }

  // The two ways to add a skill, shown side by side at the top of My skills.
  function addSkillChoices(root, signedIn) {
    var box = el('div', 'box pad');
    box.appendChild(el('h2', null, 'Add a skill'));
    box.appendChild(el('p', 'who', 'Choose one. Either way you get a private draft to check, and submitting opens a pull request that a maintainer reviews before it is published.'));
    var cols = el('div', 'cols');
    box.appendChild(cols);

    var manual = el('div', 'choice');
    manual.appendChild(el('h3', null, 'Enter it manually'));
    manual.appendChild(el('p', 'who', 'Fill in the paper details, write or paste SKILL.md, and upload files for references/ and tests/.'));
    manual.appendChild(signedIn ? btn('Start a new skill', null, function () { openEditor('new', null); }) : btn('Sign in with GitHub to start', 'ghost', signIn));
    cols.appendChild(manual);

    var imp = el('form', 'choice');
    imp.appendChild(el('h3', null, 'Import from a GitHub repository'));
    imp.appendChild(el('p', 'who', 'Paste a public repository or the folder that holds SKILL.md. The site copies SKILL.md, meta.json, and the text files in references/ and tests/, and lists anything it skipped.'));
    var impUrl = el('input');
    impUrl.type = 'url';
    impUrl.placeholder = 'https://github.com/owner/repo/tree/main/my-skill';
    impUrl.setAttribute('aria-label', 'GitHub repository or folder link');
    impUrl.disabled = !signedIn;
    var impBtn = signedIn ? btn('Import', null) : btn('Sign in with GitHub to import', 'ghost', signIn);
    if (signedIn) impBtn.type = 'submit';
    var row = el('div', 'actions');
    row.appendChild(impUrl);
    row.appendChild(impBtn);
    imp.appendChild(row);
    imp.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!signedIn) return;
      if (!impUrl.value.trim()) return impUrl.focus();
      impBtn.disabled = true;
      impBtn.textContent = 'Importing…';
      api('POST', '/submissions/import', { url: impUrl.value.trim() }).then(function (r) {
        editing = { sub: r.submission, errors: [] };
        renderMine();
      }, function (err) {
        impBtn.disabled = false;
        impBtn.textContent = 'Import';
        toast(err.message);
      });
    });
    cols.appendChild(imp);

    if (!signedIn) box.appendChild(el('p', 'who', 'Signing in for the first time creates your account. The site never sees your GitHub password. After signing in, this tab also lists your drafts, pull requests, and published skills.'));
    root.appendChild(box);
  }

  // Drop a submission under review: closes its pull request. Returns true when withdrawn.
  function withdraw(s) {
    if (!confirm('Withdraw "' + (s.name || s.skill_id) + '"? Its pull request will be closed and the maintainer will not review it. You can delete the record afterwards.')) return Promise.resolve(false);
    return api('POST', '/submissions/' + s.id + '/withdraw', {}).then(function () {
      toast('Submission withdrawn.');
      editing = null;
      return loadMine().then(renderMine).then(function () { return true; });
    }, function (e) { toast(e.message); return false; });
  }

  function renderMine() {
    var root = $('#mineBody');
    root.textContent = '';
    if (!API) return noAccounts(root);
    if (skillsError) return root.appendChild(el('p', 'note', skillsError));
    if (!me) return addSkillChoices(root, false);
    if (editing) return renderEditor(root);

    addSkillChoices(root, true);

    var owned = skills.filter(isOwner);
    var b1 = el('div', 'box pad');
    b1.appendChild(el('h2', null, 'Published skills you own'));
    if (!owned.length) b1.appendChild(el('p', 'who', 'None yet. Skills appear here once a pull request that lists you in owners is merged.'));
    owned.forEach(function (s) {
      var r = el('div', 'item');
      r.appendChild(el('b', null, s.name));
      r.appendChild(el('span', 'badge ' + (s.verified ? 'b-ver' : 'b-unver'), s.verified ? 'Verified by authors' : 'Not verified'));
      r.appendChild(link('View', '#skill/' + s.id));
      r.appendChild(btn('Edit', 'small ghost', function () { openEditor('edit', s); }));
      if (!s.verified) r.appendChild(btn('Request verification', 'small ghost', function () { openEditor('verify', s); }));
      b1.appendChild(r);
    });
    root.appendChild(b1);

    var b2 = el('div', 'box pad');
    b2.appendChild(el('h2', null, 'Drafts and submissions'));
    if (!mine.submissions.length) b2.appendChild(el('p', 'who', 'Nothing yet.'));
    else {
      var t = el('table');
      var th = el('thead'), tr = el('tr');
      ['Skill', 'Kind', 'State', 'Updated', 'Pull request', ''].forEach(function (h) { tr.appendChild(el('th', null, h)); });
      th.appendChild(tr);
      t.appendChild(th);
      var tb = el('tbody');
      mine.submissions.forEach(function (s) {
        var r = el('tr');
        r.appendChild(el('td', null, (s.name || '(untitled)') + (s.skill_id ? ' · ' + s.skill_id : '')));
        r.appendChild(el('td', null, KIND_TEXT[s.kind] || s.kind));
        var st = el('td');
        st.appendChild(el('span', 'badge st-' + s.state, STATE_TEXT[s.state] || s.state));
        if (s.review_note) st.appendChild(el('div', 'who', s.review_note));
        r.appendChild(st);
        r.appendChild(el('td', null, day(s.updated_at)));
        var prc = el('td');
        var pr = httpsOnly(s.pr_url);
        if (pr) prc.appendChild(link('#' + s.pr_number, pr, true));
        r.appendChild(prc);
        var ac = el('td');
        if (['draft', 'submitted', 'changes_requested'].indexOf(s.state) >= 0)
          ac.appendChild(btn('Edit', 'small ghost', function () { openSubmission(s.id); }));
        if (['submitted', 'changes_requested'].indexOf(s.state) >= 0)
          ac.appendChild(btn('Withdraw', 'small danger', function () { withdraw(s); }));
        else
          ac.appendChild(btn('Delete', 'small ghost', function () {
            if (!confirm('Delete this ' + (s.state === 'draft' ? 'draft' : 'record') + '? Published skills stay on the site.')) return;
            api('DELETE', '/submissions/' + s.id).then(loadMine).then(renderMine, function (e) { toast(e.message); });
          }));
        r.appendChild(ac);
        tb.appendChild(r);
      });
      t.appendChild(tb);
      b2.appendChild(t);
    }
    root.appendChild(b2);

    if (mine.claims && mine.claims.length) {
      var b3 = el('div', 'box pad');
      b3.appendChild(el('h2', null, 'Authorship claims'));
      mine.claims.forEach(function (c) {
        var r = el('div', 'item');
        r.appendChild(el('span', null, c.skill_id));
        r.appendChild(el('span', 'badge st-' + c.state, c.state === 'pending' ? 'Waiting for a maintainer' : c.state === 'approved' ? 'Confirmed' : 'Not confirmed'));
        if (c.reason) r.appendChild(el('span', 'who', c.reason));
        b3.appendChild(r);
      });
      root.appendChild(b3);
    }
  }

  // ------------------------------------------------------------------ editor

  function metaFromSkill(s) {
    return {
      name: s.name, short: s.short, description: s.description, paper: s.paper,
      authors: s.authors.slice(),
      venue: s.venue, url: s.url, status: s.status, keywords: s.keywords.slice(),
      keywords_source: s.keywords_source, domains: s.domains.slice(), activation: s.activation, verified: null,
    };
  }

  function openEditor(kind, s) {
    if (!API) { location.hash = '#mine'; return; }
    if (!me) { location.hash = '#mine'; return toast('Sign in first.'); }
    var existing = s && mine.submissions.filter(function (x) {
      return x.skill_id === s.id && x.kind === kind && ['draft', 'submitted', 'changes_requested'].indexOf(x.state) >= 0;
    })[0];
    if (existing) return openSubmission(existing.id);
    editing = {
      sub: {
        id: null, kind: kind, state: 'draft', skill_id: s ? s.id : '',
        meta: s ? metaFromSkill(s) : { status: 'Published', keywords_source: 'paper', activation: 'Triggered', domains: [], authors: [], keywords: [], verified: null },
        skill_md: s ? s.skill_md : '---\nname: \ndescription: \n---\n\n# Skill name\n\n## When to use\n\n## Steps\n\n## Limits\n',
        files: [], evidence: '',
      },
      errors: [],
    };
    if (kind === 'verify') editing.sub.meta.verified = { by: me.display_name || '', date: new Date().toISOString().slice(0, 10), generator: '', models: [], conditions: '' };
    location.hash = '#mine';
    renderMine();
  }

  function openSubmission(id) {
    api('GET', '/submissions/' + id).then(function (r) {
      editing = { sub: r.submission, errors: r.submission.validation_errors || [] };
      location.hash = '#mine';
      renderMine();
    }, function (e) { toast(e.message); });
  }

  function renderEditor(root) {
    var sub = editing.sub, m = sub.meta || {};
    var locked = ['draft', 'submitted', 'changes_requested'].indexOf(sub.state) < 0;
    var form = el('form', 'editor box pad');
    form.noValidate = true;
    form.addEventListener('submit', function (e) { e.preventDefault(); });

    var titles = { new: 'New skill', edit: 'Edit skill', verify: 'Request verification' };
    form.appendChild(el('h2', null, titles[sub.kind] + (sub.skill_id ? ': ' + sub.skill_id : '')));
    var intro = {
      new: 'Fill in the details from your paper. Saving keeps a private draft. Submitting opens a pull request for review.',
      edit: 'Changes open a pull request. The verified badge stays only if you are confirmed as an author of this paper.',
      verify: 'Record how you tested the skill. A maintainer confirms that you are an author of the paper before the badge is added.',
    }[sub.kind];
    form.appendChild(el('p', 'who', intro));
    if (sub.state !== 'draft') form.appendChild(el('p', 'note', 'State: ' + (STATE_TEXT[sub.state] || sub.state) + (sub.pr_url ? ' · pull request #' + sub.pr_number : '') + (sub.review_note ? ' · Reviewer: ' + sub.review_note : '')));

    if (sub.source) {
      var src = el('div', 'note');
      src.appendChild(document.createTextNode('Imported from '));
      var su = httpsOnly(sub.source.url);
      var label = sub.source.repo + '@' + String(sub.source.sha || '').slice(0, 7) + (sub.source.path ? ' / ' + sub.source.path : '');
      src.appendChild(su ? link(label, su, true) : el('span', null, label));
      src.appendChild(document.createTextNode('. Check every field below before submitting.'));
      (sub.import_notes || []).forEach(function (n) { src.appendChild(el('div', 'who', n)); });
      form.appendChild(src);
    }

    var errBox = el('div', 'errors');
    errBox.setAttribute('role', 'alert');
    form.appendChild(errBox);

    var inputs = {};
    function field(name, label, input, help, parent) {
      var l = el('label', 'field', label);
      if (help) l.appendChild(el('span', 'help', help));
      input.name = name;
      l.appendChild(input);
      var err = el('span', 'err');
      err.dataset.for = name;
      l.appendChild(err);
      (parent || grid).appendChild(l);
      inputs[name] = input;
      return input;
    }
    function text(v, max) { var i = el('input'); i.type = 'text'; i.value = v || ''; if (max) i.maxLength = max; return i; }
    function area(v, rows, max) { var t = el('textarea'); t.rows = rows; t.value = v || ''; if (max) t.maxLength = max; return t; }
    function sel(v, options) {
      var s = el('select');
      options.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); });
      s.value = v || options[0][0];
      return s;
    }
    var pairs = function (xs) { return xs.map(function (x) { return [x, x]; }); };

    var grid = el('div', 'grid2');
    form.appendChild(grid);
    var idIn = field('skill_id', 'Skill ID', text(sub.skill_id, 64), 'Lowercase letters, digits, and hyphens. Never reused.');
    idIn.disabled = sub.kind !== 'new' || !!sub.pr_number;
    field('name', 'Skill name', text(m.name, 120));
    field('short', 'Short paper or system name', text(m.short, 60));
    field('venue', 'Venue and year, or arXiv ID', text(m.venue, 200));
    field('paper', 'Full paper title', text(m.paper, 400));
    field('url', 'Paper link (https)', text(m.url, 500), 'DOI or arXiv link.');
    field('description', 'What the skill does', area(m.description, 3, 600), 'One or two sentences.');
    field('authors', 'Authors', area((m.authors || []).join('\n'), 3), 'One per line, in paper order.');
    field('status', 'Paper status', sel(m.status, pairs(STATUSES)));
    field('activation', 'Activation', sel(m.activation, pairs(ACTIVATIONS)));
    field('keywords', 'Keywords', area((m.keywords || []).join('\n'), 3), 'One per line. Copy them exactly as printed in the paper.');
    field('keywords_source', 'Keywords come from', sel(m.keywords_source, [['paper', 'The paper'], ['submitter', 'Me (the paper prints none)']]));

    var dom = el('fieldset', 'field');
    dom.appendChild(el('legend', null, 'Domains'));
    var domBoxes = DOMAINS.map(function (d) {
      var l = el('label', 'check');
      var c = el('input');
      c.type = 'checkbox';
      c.value = d;
      c.checked = (m.domains || []).indexOf(d) >= 0;
      l.appendChild(c);
      l.appendChild(document.createTextNode(' ' + d));
      dom.appendChild(l);
      return c;
    });
    var domErr = el('span', 'err');
    domErr.dataset.for = 'domains';
    dom.appendChild(domErr);
    grid.appendChild(dom);

    var md = field('skill_md', 'SKILL.md', area(sub.skill_md, 16), null, form);
    md.classList.add('mono');

    // Files in references/ and tests/
    var files = (sub.files || []).slice();
    var fbox = el('fieldset', 'field');
    fbox.appendChild(el('legend', null, 'Files (optional; tests/ is required for verification)'));
    var flist = el('div');
    fbox.appendChild(flist);
    function drawFiles() {
      flist.textContent = '';
      if (!files.length) flist.appendChild(el('p', 'who', 'No files added. Existing files in the repository are kept.'));
      files.forEach(function (f, i) {
        var r = el('div', 'item');
        r.appendChild(el('span', 'path', f.path));
        r.appendChild(el('span', 'who', Math.ceil(f.content.length / 1024) + ' KB'));
        r.appendChild(btn('Remove', 'small ghost', function () { files.splice(i, 1); drawFiles(); changed(); }));
        flist.appendChild(r);
      });
    }
    drawFiles();
    var addRow = el('div', 'actions');
    var folder = sel('tests', [['tests', 'tests/'], ['references', 'references/']]);
    folder.setAttribute('aria-label', 'Folder');
    var picker = el('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.md,.txt,.json,.jsonl,.yaml,.yml,.csv';
    picker.setAttribute('aria-label', 'Add files');
    picker.addEventListener('change', function () {
      Array.prototype.forEach.call(picker.files, function (file) {
        if (!TEXT_EXT.test(file.name)) return toast(file.name + ': only text files (.md, .txt, .json, .jsonl, .yaml, .csv).');
        if (file.size > 200000) return toast(file.name + ' is over 200 KB.');
        file.text().then(function (content) {
          var path = folder.value + '/' + file.name.replace(/[^A-Za-z0-9._-]/g, '-');
          files = files.filter(function (f) { return f.path !== path; }).concat([{ path: path, content: content }]);
          drawFiles();
          changed();
        });
      });
      picker.value = '';
    });
    addRow.appendChild(folder);
    addRow.appendChild(picker);
    fbox.appendChild(addRow);
    var fErr = el('span', 'err');
    fErr.dataset.for = 'files';
    fbox.appendChild(fErr);
    form.appendChild(fbox);

    // Verification block
    var showVer = sub.kind === 'verify' || (sub.kind === 'new');
    var verOn = null, verWrap = el('div');
    if (showVer) {
      var vf = el('fieldset', 'field');
      vf.appendChild(el('legend', null, 'Author verification'));
      if (sub.kind === 'new') {
        var vl = el('label', 'check');
        verOn = el('input');
        verOn.type = 'checkbox';
        verOn.checked = !!m.verified;
        vl.appendChild(verOn);
        vl.appendChild(document.createTextNode(' I am an author of this paper and have tested this skill'));
        vf.appendChild(vl);
        verOn.addEventListener('change', function () { verWrap.hidden = !verOn.checked; });
      }
      var vm = m.verified || {};
      var vg = el('div', 'grid2');
      verWrap.appendChild(vg);
      field('v_by', 'Verified by', text(vm.by || (me && me.display_name), 120), 'Your name as it appears on the paper.', vg);
      var dt = text(vm.date || new Date().toISOString().slice(0, 10));
      dt.type = 'date';
      field('v_date', 'Date tested', dt, null, vg);
      field('v_generator', 'Generated with', text(vm.generator, 120), 'Model that generated the skill, or "hand-written".', vg);
      field('v_models', 'Models tested', area((vm.models || []).join('\n'), 3), 'One per line.', vg);
      field('v_conditions', 'Conditions tested', area(vm.conditions, 3, 2000), 'Inputs and settings you tested.', verWrap);
      var confirmedPaper = me.maintainer || (me.confirmed_papers || []).indexOf(m.url) >= 0;
      if (!confirmedPaper) field('evidence', 'How can a maintainer confirm you are an author?', area(sub.evidence, 3, 2000),
        'For example your ORCID iD, an institutional email that matches the paper, or a profile page that lists the paper.', verWrap);
      else verWrap.appendChild(el('p', 'note', 'You are already confirmed as an author of this paper.'));
      verWrap.hidden = verOn ? !verOn.checked : false;
      vf.appendChild(verWrap);
      form.appendChild(vf);
    }

    function collect() {
      var meta = {
        name: inputs.name.value.trim(), short: inputs.short.value.trim(), description: inputs.description.value.trim(),
        paper: inputs.paper.value.trim(), authors: lines(inputs.authors.value), venue: inputs.venue.value.trim(),
        url: inputs.url.value.trim(), status: inputs.status.value, keywords: lines(inputs.keywords.value),
        keywords_source: inputs.keywords_source.value,
        domains: domBoxes.filter(function (c) { return c.checked; }).map(function (c) { return c.value; }),
        activation: inputs.activation.value, verified: null,
      };
      if (showVer && (!verOn || verOn.checked)) {
        meta.verified = {
          by: inputs.v_by.value.trim(), date: inputs.v_date.value, generator: inputs.v_generator.value.trim(),
          models: lines(inputs.v_models.value), conditions: inputs.v_conditions.value.trim(),
        };
      }
      var out = { meta: meta, skill_md: inputs.skill_md.value, files: files, evidence: inputs.evidence ? inputs.evidence.value : sub.evidence };
      if (!idIn.disabled) out.skill_id = idIn.value.trim();
      return out;
    }

    var status = el('span', 'who');
    status.setAttribute('aria-live', 'polite');
    var saving = null, timer = null;
    function save() {
      clearTimeout(timer);
      if (locked) return Promise.resolve();
      var data = collect();
      var p = sub.id
        ? api('PATCH', '/submissions/' + sub.id, data)
        : api('POST', '/submissions', Object.assign({ kind: sub.kind, skill_id: sub.skill_id }, data));
      saving = p.then(function (r) {
        var keepErrors = editing && editing.errors;
        sub = editing.sub = r.submission;
        editing.errors = keepErrors || [];
        status.textContent = 'Draft saved ' + new Date().toLocaleTimeString();
      }, function (e) { status.textContent = e.message; throw e; });
      return saving;
    }
    function changed() {
      if (locked) return;
      status.textContent = 'Unsaved changes';
      clearTimeout(timer);
      timer = setTimeout(function () { save().catch(function () {}); }, 3000);
    }
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);

    function showErrors(errs) {
      errBox.textContent = '';
      form.querySelectorAll('.err').forEach(function (s) { s.textContent = ''; });
      if (!errs || !errs.length) return;
      errBox.appendChild(el('p', null, 'Please fix ' + errs.length + (errs.length === 1 ? ' problem' : ' problems') + ' before submitting.'));
      errs.forEach(function (e) {
        var key = String(e.field).replace('verified.', 'v_');
        var slot = form.querySelector('.err[data-for="' + key + '"]');
        if (slot) slot.textContent = e.message;
        else errBox.appendChild(el('p', null, e.field + ': ' + e.message));
      });
    }
    showErrors(editing.errors);

    var bar = el('div', 'actions sticky');
    var subBtn = btn(sub.pr_number ? 'Update pull request' : 'Submit for review', null, function () {
      subBtn.disabled = true;
      save().then(function () { return api('POST', '/submissions/' + sub.id + '/submit', {}); })
        .then(function (r) {
          editing = null;
          toast('Pull request #' + r.submission.pr_number + ' is open. A maintainer will review it.');
          return loadMine().then(renderMine);
        }, function (e) {
          subBtn.disabled = false;
          if (e.data && e.data.errors) { editing.errors = e.data.errors; showErrors(e.data.errors); errBox.scrollIntoView({ block: 'center' }); }
          else toast(e.message);
        });
    });
    var saveBtn = btn('Save draft', 'ghost', function () { save().catch(function (e) { toast(e.message); }); });
    var back = btn('Back to My skills', 'ghost', function () {
      var leave = function () { editing = null; loadMine().then(renderMine, renderMine); };
      if (status.textContent === 'Unsaved changes') save().then(leave, leave); else leave();
    });
    if (!locked) { bar.appendChild(subBtn); bar.appendChild(saveBtn); }
    bar.appendChild(back);
    if (sub.state === 'submitted' || sub.state === 'changes_requested')
      bar.appendChild(btn('Withdraw submission', 'danger', function () { withdraw({ id: sub.id, name: sub.meta && sub.meta.name, skill_id: sub.skill_id }); }));
    bar.appendChild(status);
    form.appendChild(bar);

    if (locked) form.querySelectorAll('input,textarea,select').forEach(function (i) { i.disabled = true; });
    root.appendChild(form);
  }

  // ------------------------------------------------------------------ Review queue

  // Maintainer dashboard. Request changes and reject happen here; approving is merging the pull request
  // on GitHub under the maintainer's own login, so the site never has the power to publish.
  function renderReview() {
    var root = $('#reviewBody');
    root.textContent = '';
    if (!me || !me.maintainer) { root.appendChild(el('p', 'note', 'Maintainers only.')); return; }
    root.appendChild(el('p', 'who', 'Loading…'));
    Promise.all([api('GET', '/review/submissions'), api('GET', '/review/claims')]).then(function (rs) {
      var r = rs[0], claims = rs[1].claims || [];
      root.textContent = '';
      root.appendChild(el('p', 'intro', 'Check each submission, then approve it by merging its pull request on GitHub. Request changes or reject here; the author sees your note in My skills.'));

      var c = r.counts || {};
      var stats = el('div', 'stats');
      [['Waiting', (c.submitted || 0)], ['Changes requested', (c.changes_requested || 0)], ['Published', (c.merged || 0)], ['Rejected or closed', (c.rejected || 0) + (c.closed || 0)], ['Authorship claims', claims.length]]
        .forEach(function (x) {
          var t = el('div', 'stat box');
          t.appendChild(el('div', 'stat-n', String(x[1])));
          t.appendChild(el('div', 'who', x[0]));
          stats.appendChild(t);
        });
      root.appendChild(stats);

      var used = {};
      root.appendChild(el('h2', 'qhead', 'Review queue'));
      if (!r.queue.length) root.appendChild(el('p', 'note', 'Nothing is waiting for review.'));
      r.queue.forEach(function (s) {
        if (s.claim) used[s.claim.id] = true;
        root.appendChild(reviewCard(s));
      });

      var loose = claims.filter(function (cl) { return !used[cl.id]; });
      if (loose.length) {
        root.appendChild(el('h2', 'qhead', 'Other authorship claims'));
        loose.forEach(function (cl) { root.appendChild(claimCard(cl)); });
      }

      if (r.recent.length) {
        var box = el('div', 'box pad');
        box.appendChild(el('h2', null, 'Recently decided'));
        var t = el('table');
        var th = el('thead'); var hr = el('tr');
        ['Skill', 'Submitter', 'Result', 'Date'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
        th.appendChild(hr); t.appendChild(th);
        var tb = el('tbody');
        r.recent.forEach(function (s) {
          var tr = el('tr');
          var td = el('td');
          td.appendChild(s.pr_url ? link(s.name, s.pr_url, true) : el('span', null, s.name));
          tr.appendChild(td);
          tr.appendChild(el('td', null, '@' + s.github_login));
          var st = el('td'); st.appendChild(el('span', 'badge st-' + s.state, STATE_TEXT[s.state] || s.state)); tr.appendChild(st);
          tr.appendChild(el('td', null, day(s.updated_at)));
          tb.appendChild(tr);
        });
        t.appendChild(tb); box.appendChild(t); root.appendChild(box);
      }
    }, function (e) { root.textContent = ''; root.appendChild(el('p', 'note', e.message)); });
  }

  var MERGE_TEXT = { clean: 'Checks passed, ready to merge', unstable: 'Some checks failed', blocked: 'Waiting for checks or approval', dirty: 'Has conflicts', behind: 'Behind main', unknown: 'Status not known yet' };

  function reviewCard(s) {
    var box = el('div', 'box pad');
    var head = el('div', 'rhead');
    head.appendChild(el('h2', null, s.name));
    head.appendChild(el('span', 'badge st-' + s.state, STATE_TEXT[s.state] || s.state));
    head.appendChild(el('span', 'tag type', KIND_TEXT[s.kind] || s.kind));
    box.appendChild(head);

    var dl = el('dl');
    row(dl, 'Skill ID', s.skill_id);
    var sb = el('dd');
    sb.appendChild(link('@' + s.github_login, 'https://github.com/' + encodeURIComponent(s.github_login), true));
    if (s.display_name) sb.appendChild(document.createTextNode(' (' + s.display_name + ')'));
    dl.appendChild(el('dt', null, 'Submitter')); dl.appendChild(sb);
    var pp = el('dd');
    var href = httpsOnly(s.paper_url);
    pp.appendChild(href ? link(s.paper || s.paper_url, href, true) : el('span', null, s.paper));
    dl.appendChild(el('dt', null, 'Paper')); dl.appendChild(pp);
    row(dl, 'Authors', s.authors.join(', '));
    row(dl, 'Venue', s.venue);
    row(dl, 'Submitted', day(s.submitted_at));
    if (s.pr) {
      row(dl, 'Pull request', '#' + s.pr_number + ' · ' + (MERGE_TEXT[s.pr.mergeable_state] || s.pr.mergeable_state) +
        ' · ' + s.pr.changed_files + ' files, +' + s.pr.additions + ' −' + s.pr.deletions);
    }
    if (s.review_note) row(dl, 'Your last note', s.review_note);
    box.appendChild(dl);

    if (s.claim) {
      box.appendChild(el('h3', null, 'Authorship claim'));
      box.appendChild(el('p', 'prewrap', s.claim.evidence));
      box.appendChild(claimButtons(s.claim.id));
    }

    var note = el('textarea');
    note.rows = 2;
    note.maxLength = 2000;
    note.placeholder = 'Note for the author (required to request changes or reject)';
    note.setAttribute('aria-label', 'Note for the author');
    var act = el('div', 'actions');
    if (s.pr_url) {
      var files = link('Review and merge on GitHub', s.pr ? s.pr.files_url : s.pr_url, true);
      files.className = 'btn';
      act.appendChild(files);
    }
    function decide(decision) {
      if (!note.value.trim()) { toast('Write a note for the author first.'); return note.focus(); }
      if (decision === 'reject' && !confirm('Reject "' + s.name + '" and close its pull request?')) return;
      api('POST', '/review/submissions/' + s.id, { decision: decision, note: note.value })
        .then(function () { toast(decision === 'reject' ? 'Rejected.' : 'Changes requested.'); renderReview(); }, function (e) { toast(e.message); });
    }
    act.appendChild(btn('Request changes', 'ghost', function () { decide('request_changes'); }));
    act.appendChild(btn('Reject', 'danger', function () { decide('reject'); }));
    box.appendChild(el('h3', null, 'Decision'));
    box.appendChild(note);
    box.appendChild(act);
    return box;
  }

  function claimButtons(id) {
    var reason = el('input');
    reason.type = 'text';
    reason.maxLength = 1000;
    reason.placeholder = 'Reason (shown to the author)';
    reason.setAttribute('aria-label', 'Reason');
    var wrap = el('div', 'actions');
    function decide(decision) {
      api('POST', '/review/claims/' + id, { decision: decision, reason: reason.value })
        .then(function () { toast('Claim ' + (decision === 'approve' ? 'approved' : 'rejected') + '.'); renderReview(); }, function (e) { toast(e.message); });
    }
    wrap.appendChild(reason);
    wrap.appendChild(btn('Confirm author', null, function () { decide('approve'); }));
    wrap.appendChild(btn('Not an author', 'ghost', function () { decide('reject'); }));
    return wrap;
  }

  function claimCard(c) {
    var box = el('div', 'box pad');
    box.appendChild(el('h2', null, (c.display_name || c.github_login) + ' → ' + c.skill_id));
    var dl = el('dl');
    var gh = el('dd');
    gh.appendChild(link('@' + c.github_login, 'https://github.com/' + encodeURIComponent(c.github_login), true));
    dl.appendChild(el('dt', null, 'GitHub')); dl.appendChild(gh);
    var pp = el('dd');
    var href = httpsOnly(c.paper_url);
    pp.appendChild(href ? link(c.paper || c.paper_url, href, true) : el('span', null, c.paper || ''));
    dl.appendChild(el('dt', null, 'Paper')); dl.appendChild(pp);
    row(dl, 'Paper authors', (c.authors || []).join(', '));
    row(dl, 'Filed', day(c.created_at));
    box.appendChild(dl);
    box.appendChild(el('h3', null, 'Evidence'));
    box.appendChild(el('p', 'prewrap', c.evidence || ''));
    box.appendChild(claimButtons(c.id));
    return box;
  }

  // ------------------------------------------------------------------ Account

  function renderAccount() {
    var root = $('#accountBody');
    root.textContent = '';
    if (!API) return noAccounts(root);
    if (!me) return signInPrompt(root, 'Sign in to see your account.');
    var box = el('div', 'box pad');
    box.appendChild(el('h2', null, 'Account'));
    var dl = el('dl');
    var gh = el('dd');
    gh.appendChild(link('@' + me.github_login, 'https://github.com/' + encodeURIComponent(me.github_login), true));
    dl.appendChild(el('dt', null, 'GitHub'));
    dl.appendChild(gh);
    row(dl, 'Member since', day(me.created_at));
    row(dl, 'Role', me.maintainer ? 'Maintainer' : 'Member');
    row(dl, 'Confirmed author of', (me.confirmed_papers || []).length ? me.confirmed_papers.join(', ') : 'No papers yet');
    box.appendChild(dl);

    var l = el('label', 'field', 'Display name');
    var name = el('input');
    name.type = 'text';
    name.maxLength = 100;
    name.value = me.display_name || '';
    l.appendChild(name);
    box.appendChild(l);
    var act = el('div', 'actions');
    act.appendChild(btn('Save name', null, function () {
      api('PATCH', '/me', { display_name: name.value }).then(function (r) { me = r.user; renderHeader(); toast('Saved.'); }, function (e) { toast(e.message); });
    }));
    act.appendChild(btn('Sign out', 'ghost', signOut));
    box.appendChild(act);
    root.appendChild(box);

    var data = el('div', 'box pad');
    data.appendChild(el('h2', null, 'Your data'));
    data.appendChild(el('p', 'who', 'The site stores your GitHub ID, login, display name, avatar link, library, drafts, and authorship claims. It does not store your GitHub password or GitHub tokens, and it does not use tracking cookies.'));
    var act2 = el('div', 'actions');
    act2.appendChild(btn('Download my data', 'ghost', function () {
      api('GET', '/me/export').then(function (r) { download('my-skill-repository-data.json', JSON.stringify(r, null, 2), 'application/json'); }, function (e) { toast(e.message); });
    }));
    act2.appendChild(btn('Delete my account', 'danger', function () {
      if (!confirm('Delete your account, library, drafts, and claims? Skills already published in the repository stay. This cannot be undone.')) return;
      api('DELETE', '/me').then(function () { clearSession(); location.hash = '#skills'; toast('Your account was deleted.'); }, function (e) { toast(e.message); });
    }));
    data.appendChild(act2);
    root.appendChild(data);
  }

  // ------------------------------------------------------------------ static text and routing

  if (C.PIPELINE_URL && httpsOnly(C.PIPELINE_URL)) {
    var pl = $('#pipelineLink');
    pl.textContent = '';
    pl.appendChild(link('the pipeline', C.PIPELINE_URL, true));
  }
  document.querySelectorAll('[data-signin]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); signIn(); });
  });
  document.querySelectorAll('[data-issues]').forEach(function (a) {
    if (httpsOnly(C.REPO_URL)) { a.href = C.REPO_URL.replace(/\/+$/, '') + '/issues'; a.target = '_blank'; a.rel = 'noopener'; }
  });

  document.querySelectorAll('[data-jump]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var t = document.getElementById(a.getAttribute('data-jump'));
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  var sections = ['skills', 'library', 'mine', 'review', 'account', 'guidelines', 'how'];
  function route() {
    var h = location.hash.replace('#', '');
    var skillMatch = h.match(/^skill\/([a-z0-9-]+)$/);
    var id = skillMatch ? 'skills' : h;
    if (sections.indexOf(id) < 0) id = 'skills';
    sections.forEach(function (s) { document.getElementById(s).classList.toggle('on', s === id); });
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (id === 'mine') renderMine();
    if (id === 'review') renderReview();
    if (id === 'account') renderAccount();
    if (skillMatch) {
      if (!mainBrowser) return;
      var find = function () { return mainBrowser.list.querySelector('details[data-id="' + skillMatch[1] + '"]'); };
      var d = find();
      if (!d) { mainBrowser.reset(); d = find(); }
      if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); d.querySelector('summary').focus(); return; }
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  function renderAll() {
    renderHeader();
    refreshLists();
    route();
  }

  library = store(LOCAL_LIB_KEY) || {};
  renderHeader();
  route();
  loadSkills().then(function () {
    DOMAINS.length && ($('#domainList').textContent = DOMAINS.join(', '));
    makeBrowsers();
    renderAll();
    return finishLogin().then(loadAccount).then(renderAll);
  });
})();
