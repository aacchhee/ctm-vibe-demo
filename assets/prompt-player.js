// Prompt player: try edited feedback prompts (step prompts) in this browser,
// without rebuilding the site. Not a CTM feature; adapted from the prompt
// sandbox of ctm-demo's handwriting pages (assets/handskrift/fyll-inn.js).
//
// <script src="assets/js-yaml.min.js"></script>
// <script src="assets/prompt-player.js" data-feedback-dir="feedback/" data-files="tutor.yml"></script>
//
// data-files are the LAST entries of the page's ai-feedback policy-files, in
// the same order; the player replaces those layers and keeps the others (such
// as the similar-problems policy). It fills the element #prompt-player, or
// appends itself to <main>. The script reaches into CTM's policy configuration
// (window.__aiFeedbackPolicies) and AIFeedback.resolvePolicy; if a CTM update
// breaks it, this script is what needs fixing.
(function () {
  'use strict';

  const script = document.currentScript;
  const SITE = new URL(script.dataset.site || '../', script.src);
  const FEEDBACK_DIR = new URL(script.dataset.feedbackDir || 'feedback/', SITE);
  const FILES = (script.dataset.files || 'tutor.yml').split(',').map(s => s.trim()).filter(Boolean);
  const KEY = 'ctm-prompt-player-v1|' + location.pathname;
  const SCOPES = ['default', 'math-exercise', 'py-exercise'];

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (key === 'class') node.className = value; else if (key.startsWith('on')) node[key] = value; else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
  function save(value) { try { value ? localStorage.setItem(KEY, JSON.stringify(value)) : localStorage.removeItem(KEY); } catch {} }

  // The page's exercises: authored math-exercise and py-exercise cells (not generated practice).
  function exercises() {
    const list = [];
    document.querySelectorAll('.math-exercise-cell[data-label], .py-exercise-cell[data-ctm-id]').forEach(cell => {
      if (cell.closest('.math-generated-problem')) return;
      const integration = cell.dataset.ctmComponent || (cell.classList.contains('py-exercise-cell') ? 'py-exercise' : 'math-exercise');
      const id = cell.dataset.label || cell.dataset.ctmId;
      let name = '';
      try { name = JSON.parse(cell.dataset.feedbackPolicy || '{}').name || ''; } catch {}
      list.push({integration, id, name});
    });
    return list;
  }

  function layer(text, name) {
    const doc = window.jsyaml.load(text) || {};
    const section = doc['ai-feedback'];
    if (!section || typeof section !== 'object') throw new Error(name + ': the file must start with “ai-feedback:”.');
    return section;
  }
  function policyNames(texts) {
    const names = new Set();
    texts.forEach((text, i) => { try { Object.keys(layer(text, FILES[i]).policies || {}).forEach(n => names.add(n)); } catch {} });
    return [...names];
  }

  async function start() {
    const original = window.__aiFeedbackPolicies;
    if (!original || !window.jsyaml || !window.AIFeedback?.resolvePolicy) {
      console.warn('prompt-player: CTM feedback or js-yaml is missing; the player is not shown.');
      return;
    }
    const keep = original.layers.slice(0, Math.max(0, original.layers.length - FILES.length));
    function selection(state) {
      const map = {};
      for (const scope of SCOPES) if (state.policy[scope]) map[scope] = state.policy[scope];
      return map;
    }
    function configuration(state) {
      return {...original, layers: [...keep, ...FILES.map((name, i) => layer(state.texts[i], name))], projectPolicy: selection(state)};
    }
    function apply(state) {
      const config = configuration(state);
      // Resolve every exercise first, so a broken YAML changes nothing.
      for (const ex of exercises()) window.AIFeedback.resolvePolicy(ex.integration, 'en', {}, config, {exercise: ex.id, ...(ex.name ? {name: ex.name} : {})});
      window.__aiFeedbackPolicies = config;
      banner.hidden = false;
    }

    const repoTexts = await Promise.all(FILES.map(name => fetch(new URL(name, FEEDBACK_DIR), {cache: 'no-store'}).then(r => r.ok ? r.text() : '')));
    const startPolicy = original.projectPolicy && typeof original.projectPolicy === 'object' ? original.projectPolicy
      : original.projectPolicy ? {default: original.projectPolicy} : {};
    const saved = load();
    const state = saved || {texts: repoTexts, policy: {...startPolicy}};

    const areas = FILES.map((name, i) => {
      const area = el('textarea', {rows: '22', spellcheck: 'false', 'aria-label': name});
      area.value = state.texts[i] ?? repoTexts[i];
      return area;
    });
    const selects = Object.fromEntries(SCOPES.map(scope => [scope, el('select', {class: 'form-select form-select-sm', 'aria-label': 'Policy for ' + scope})]));
    function refreshPolicies(chosen) {
      const names = policyNames(areas.map(a => a.value));
      for (const scope of SCOPES) {
        const select = selects[scope];
        const current = chosen ? (chosen[scope] || '') : select.value;
        select.replaceChildren(el('option', {value: ''}, '(none)'), ...names.map(n => el('option', {value: n}, n)));
        select.value = names.includes(current) ? current : '';
      }
    }
    function current() { return {texts: areas.map(a => a.value), policy: Object.fromEntries(SCOPES.map(s => [s, selects[s].value]))}; }

    const status = el('p', {class: 'prompt-player-status', 'aria-live': 'polite'});
    const preview = el('pre', {class: 'prompt-player-preview'});
    const exerciseSelect = el('select', {class: 'form-select form-select-sm', 'aria-label': 'Exercise'},
      ...exercises().map(ex => el('option', {value: ex.integration + '|' + ex.id}, ex.id + ' (' + ex.integration + ')')));
    function showPreview() {
      const ex = exercises().find(e => e.integration + '|' + e.id === exerciseSelect.value);
      if (!ex) { preview.textContent = 'No exercise on this page.'; return; }
      try {
        const policy = window.AIFeedback.resolvePolicy(ex.integration, 'en', {}, configuration(current()), {exercise: ex.id, ...(ex.name ? {name: ex.name} : {})});
        const steps = policy.steps.length
          ? policy.steps.map((step, i) => 'Step ' + (i + 1) + ' (max ' + (step['max-words'] || policy['max-words']) + ' words'
              + ((step['allow-full-solution'] ?? policy['allow-full-solution']) ? ', full solution allowed' : '') + '):\n' + step['step-prompt']).join('\n\n')
          : 'No steps: one review per click (max ' + policy['max-words'] + ' words).';
        preview.textContent = 'Max ' + policy['max-words'] + ' words, max ' + policy['max-issues'] + ' points\n\n'
          + '— Base instructions —\n' + policy.basePrompts.join('\n\n') + '\n\n— Steps (one per click on Feedback) —\n' + steps;
      } catch (error) { preview.textContent = 'Error: ' + error.message; }
    }

    const banner = el('p', {class: 'prompt-player-banner', hidden: ''},
      'Prompt-player prompts are active in this browser. ', el('a', {href: '#prompt-player'}, 'Go to the player'));
    const button = (text, onclick, kind = 'outline-secondary') => el('button', {type: 'button', class: 'btn btn-sm btn-' + kind, onclick}, text);
    const copy = i => button('Copy ' + FILES[i], async () => {
      try { await navigator.clipboard.writeText(areas[i].value); status.textContent = FILES[i] + ' is copied. Paste it into feedback/' + FILES[i] + ' in the repository.'; }
      catch { areas[i].select(); status.textContent = 'Copy the selected text with Ctrl+C / Cmd+C.'; }
    });

    const player = el('div', {class: 'prompt-player'},
      el('p', {}, 'Edit the prompts and choose “Use in this browser”. The next click on Feedback uses them; the change stays in this browser until you reset. Nothing is sent anywhere until you ask for feedback.'),
      el('div', {class: 'prompt-player-policies'}, ...SCOPES.map(scope => el('label', {}, (scope === 'default' ? 'Common (default)' : scope) + ': ', selects[scope]))),
      ...FILES.flatMap((name, i) => [el('h4', {}, 'feedback/' + name), areas[i]]),
      el('div', {class: 'prompt-player-buttons'},
        button('Use in this browser', () => {
          try { const next = current(); apply(next); save(next); status.textContent = 'Active. The next click on Feedback uses these prompts (the steps start again).'; showPreview(); }
          catch (error) { status.textContent = 'Not applied, the YAML has an error: ' + error.message; }
        }, 'primary'),
        button('Reset to the repository version', () => {
          save(null); window.__aiFeedbackPolicies = original;
          areas.forEach((area, i) => { area.value = repoTexts[i]; });
          refreshPolicies(startPolicy); banner.hidden = true;
          status.textContent = 'The prompts from the repository are active again.'; showPreview();
        }),
        ...FILES.map((_, i) => copy(i))),
      status,
      el('h4', {}, 'What the AI is told for an exercise'),
      el('label', {}, 'Exercise: ', exerciseSelect), ' ', button('Show', showPreview),
      preview,
      el('p', {class: 'prompt-player-note'}, 'CTM also adds fixed instructions, the task text, the student’s answer and the checker results; those are not shown here.'));

    refreshPolicies(state.policy);
    areas.forEach(area => area.addEventListener('input', () => refreshPolicies()));
    exerciseSelect.onchange = showPreview;
    const mount = document.getElementById('prompt-player');
    if (mount) { mount.replaceChildren(player); } else { (document.querySelector('main') || document.body).append(player); }
    (document.querySelector('main') || document.body).prepend(banner);
    if (saved) {
      try { apply(saved); status.textContent = 'Saved prompt-player prompts are active.'; }
      catch (error) { status.textContent = 'The saved prompts have an error: ' + error.message; }
    }
    showPreview();
  }

  function style() {
    document.head.append(el('style', {}, `
      .prompt-player { padding:.8rem 1rem; border:1px dashed var(--bs-border-color, #bbb); border-radius:.4rem; }
      .prompt-player textarea { width:100%; font-family:var(--bs-font-monospace, monospace); font-size:.82rem; }
      .prompt-player select { display:inline-block; width:auto; }
      .prompt-player-policies { display:flex; flex-wrap:wrap; gap:.4rem 1.2rem; margin:.4rem 0; }
      .prompt-player-buttons { display:flex; flex-wrap:wrap; gap:.4rem; margin:.6rem 0; }
      .prompt-player-status, .prompt-player-note { font-size:.9em; color:var(--bs-secondary-color, #555); }
      .prompt-player-preview { white-space:pre-wrap; max-height:28rem; overflow:auto; font-size:.82rem; margin-top:.5rem; }
      .prompt-player-banner { margin:.5rem 0 1rem; color:#8a5300; font-weight:600; }
    `));
  }

  // CTM builds its exercises on DOMContentLoaded; wait until the policies and cells exist.
  let tries = 0;
  function ready() {
    const cells = document.querySelectorAll('.math-exercise-cell, .py-exercise-cell').length;
    if ((window.__aiFeedbackPolicies && window.AIFeedback?.resolvePolicy && cells) || ++tries > 100) {
      style(); start().catch(error => console.warn('prompt-player: could not start.', error));
    } else setTimeout(ready, 100);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
