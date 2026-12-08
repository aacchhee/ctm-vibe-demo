// Prompt player: try edited prompts in this browser, without rebuilding the site:
//  - the step prompts behind Feedback (teaching policies),
//  - the Similar problem directions (generation policy, easier/same/harder),
//  - each math-exercise's own #| simpler: / #| same: / #| harder: text.
// Not a CTM feature; adapted from the prompt sandbox of ctm-demo's handwriting
// pages (assets/handskrift/fyll-inn.js).
//
// <script src="assets/js-yaml.min.js"></script>
// <script src="assets/prompt-player.js" data-feedback-dir="feedback/"
//         data-files="similar-problems.yml,tutor.yml"></script>
//
// data-files are the LAST entries of the page's ai-feedback policy-files, in
// the same order; the player replaces those layers. It fills #prompt-player, or
// appends itself to <main>. It reaches into CTM's policy configuration
// (window.__aiFeedbackPolicies, read by CTM at each click), AIFeedback's policy
// resolvers and math-exercise's data-similar-guidance attribute (also read at
// each click); if a CTM update breaks it, this script is what needs fixing.
(function () {
  'use strict';

  const script = document.currentScript;
  const SITE = new URL(script.dataset.site || '../', script.src);
  const FEEDBACK_DIR = new URL(script.dataset.feedbackDir || 'feedback/', SITE);
  const FILES = (script.dataset.files || 'tutor.yml').split(',').map(s => s.trim()).filter(Boolean);
  const KEY = 'ctm-prompt-player-v2|' + location.pathname;
  const TEACHING = ['default', 'math-exercise', 'py-exercise'];
  const GENERATION = ['default', 'math-exercise'];
  const DIRECTIONS = [['easier', 'Easier', 'simpler'], ['same', 'Another one like this', 'same'], ['harder', 'Harder', 'harder']];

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
  function json(text, fallback) { try { return JSON.parse(text || '') ?? fallback; } catch { return fallback; } }
  function asMap(selection) { return selection && typeof selection === 'object' ? {...selection} : selection ? {default: selection} : {}; }

  // Authored exercises (not generated practice problems inside them).
  function exercises() {
    const list = [];
    document.querySelectorAll('.math-exercise-cell[data-label], .py-exercise-cell[data-ctm-id]').forEach(cell => {
      if (cell.closest('.math-generated-problem')) return;
      const integration = cell.dataset.ctmComponent || (cell.classList.contains('py-exercise-cell') ? 'py-exercise' : 'math-exercise');
      list.push({cell, integration, id: cell.dataset.label || cell.dataset.ctmId,
        name: json(cell.dataset.feedbackPolicy, {}).name || '', generationName: json(cell.dataset.generationPolicy, {}).name || '',
        similar: integration === 'math-exercise' && cell.dataset.similar === 'true'});
    });
    return list;
  }
  function select(ex, generation) {
    const name = generation ? ex.generationName : ex.name;
    return {exercise: ex.id, ...(name ? {name} : {})};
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
    const F = window.AIFeedback;
    if (!original || !window.jsyaml || !F?.resolvePolicy || !F?.resolveGenerationPolicy) {
      console.warn('prompt-player: CTM feedback or js-yaml is missing; the player is not shown.');
      return;
    }
    const keep = original.layers.slice(0, Math.max(0, original.layers.length - FILES.length));
    const all = exercises();
    const similar = all.filter(ex => ex.similar);
    const authoredGuidance = Object.fromEntries(similar.map(ex => [ex.id, ex.cell.dataset.similarGuidance || '{}']));
    const repoTexts = await Promise.all(FILES.map(name => fetch(new URL(name, FEEDBACK_DIR), {cache: 'no-store'}).then(r => r.ok ? r.text() : '')));
    const repoState = {
      texts: repoTexts, policy: asMap(original.projectPolicy), generation: asMap(original.generationPolicy),
      guidance: Object.fromEntries(similar.map(ex => [ex.id, {easier: '', same: '', harder: '', ...json(authoredGuidance[ex.id], {})}]))
    };

    function pick(map, scopes) { const out = {}; for (const s of scopes) if (map[s]) out[s] = map[s]; return out; }
    function configuration(state) {
      return {...original, layers: [...keep, ...FILES.map((name, i) => layer(state.texts[i], name))],
        projectPolicy: pick(state.policy, TEACHING), generationPolicy: pick(state.generation, GENERATION)};
    }
    function apply(state) {
      const config = configuration(state);
      // Resolve everything first, so an error changes nothing.
      for (const ex of exercises()) {
        F.resolvePolicy(ex.integration, 'en', {}, config, select(ex, false));
        if (ex.similar) F.resolveGenerationPolicy('math-exercise', 'en', config, select(ex, true));
      }
      window.__aiFeedbackPolicies = config;
      for (const ex of exercises()) if (ex.similar && state.guidance?.[ex.id]) ex.cell.dataset.similarGuidance = JSON.stringify(state.guidance[ex.id]);
      banner.hidden = false;
    }
    function restore() {
      window.__aiFeedbackPolicies = original;
      for (const ex of exercises()) if (ex.id in authoredGuidance) ex.cell.dataset.similarGuidance = authoredGuidance[ex.id];
    }

    // ---------- Controls ----------
    const areas = FILES.map(name => el('textarea', {rows: '16', spellcheck: 'false', 'aria-label': name}));
    const menus = scopes => Object.fromEntries(scopes.map(scope => [scope, el('select', {class: 'form-select form-select-sm', 'aria-label': scope})]));
    const teachingMenus = menus(TEACHING), generationMenus = menus(GENERATION);
    function refreshPolicies(state) {
      const names = policyNames(areas.map(a => a.value));
      for (const [menus, chosen] of [[teachingMenus, state?.policy], [generationMenus, state?.generation]]) {
        for (const [scope, menu] of Object.entries(menus)) {
          const value = chosen ? (chosen[scope] || '') : menu.value;
          menu.replaceChildren(el('option', {value: ''}, '(none)'), ...names.map(n => el('option', {value: n}, n)));
          menu.value = names.includes(value) ? value : '';
        }
      }
    }
    const guidanceInputs = Object.fromEntries(similar.map(ex => [ex.id, Object.fromEntries(DIRECTIONS.map(([key, label]) =>
      [key, el('textarea', {rows: '2', spellcheck: 'false', 'aria-label': label + ' — ' + ex.id})]))]));
    function fill(state) {
      areas.forEach((area, i) => { area.value = state.texts[i] ?? repoTexts[i]; });
      refreshPolicies(state);
      for (const ex of similar) for (const [key] of DIRECTIONS) guidanceInputs[ex.id][key].value = state.guidance?.[ex.id]?.[key] ?? repoState.guidance[ex.id][key];
    }
    function current() {
      const read = menus => Object.fromEntries(Object.entries(menus).map(([s, m]) => [s, m.value]));
      return {texts: areas.map(a => a.value), policy: read(teachingMenus), generation: read(generationMenus),
        guidance: Object.fromEntries(similar.map(ex => [ex.id, Object.fromEntries(DIRECTIONS.map(([key]) => [key, guidanceInputs[ex.id][key].value.trim()]))]))};
    }
    function directives(id) {
      const g = current().guidance[id] || {};
      return DIRECTIONS.filter(([key]) => g[key]).map(([key, , directive]) => '#| ' + directive + ': ' + g[key].replace(/\s+/g, ' ')).join('\n');
    }

    // ---------- Preview ----------
    const preview = el('pre', {class: 'prompt-player-preview'});
    const exerciseMenu = el('select', {class: 'form-select form-select-sm', 'aria-label': 'Exercise'},
      ...all.map(ex => el('option', {value: ex.id}, ex.id + ' (' + ex.integration + ')')));
    const useMenu = el('select', {class: 'form-select form-select-sm', 'aria-label': 'What to show'},
      el('option', {value: 'feedback'}, 'Feedback steps'),
      ...DIRECTIONS.map(([key, label]) => el('option', {value: key}, 'Similar problem: ' + label)));
    function showPreview() {
      const ex = exercises().find(e => e.id === exerciseMenu.value);
      if (!ex) { preview.textContent = 'No exercise on this page.'; return; }
      try {
        const state = current(), config = configuration(state);
        if (useMenu.value === 'feedback') {
          const policy = F.resolvePolicy(ex.integration, 'en', {}, config, select(ex, false));
          const steps = policy.steps.length
            ? policy.steps.map((step, i) => 'Step ' + (i + 1) + ' (max ' + (step['max-words'] || policy['max-words']) + ' words'
                + ((step['allow-full-solution'] ?? policy['allow-full-solution']) ? ', full solution allowed' : '') + '):\n' + step['step-prompt']).join('\n\n')
            : 'No steps: one review per click (max ' + policy['max-words'] + ' words).';
          preview.textContent = 'Max ' + policy['max-words'] + ' words, max ' + policy['max-issues'] + ' points\n\n'
            + '— Base instructions —\n' + policy.basePrompts.join('\n\n') + '\n\n— Steps (one per click on Feedback) —\n' + steps;
        } else if (!ex.similar) {
          preview.textContent = 'This exercise has no Similar problem button.';
        } else {
          // The author instructions as math-exercise assembles them (math-similar.js).
          const direction = useMenu.value;
          const policy = F.resolveGenerationPolicy('math-exercise', 'en', config, select(ex, true));
          const addon = state.guidance[ex.id]?.[direction] || '';
          preview.textContent = '— Base instructions —\n' + policy.basePrompts.join('\n\n')
            + '\n\n— Direction (from the policy) —\n' + (policy[direction] || '(none)')
            + '\n\n— Direction (from this exercise) —\n' + (addon || '(none)');
        }
      } catch (error) { preview.textContent = 'Error: ' + error.message; }
    }

    // ---------- Layout ----------
    const status = el('p', {class: 'prompt-player-status', 'aria-live': 'polite'});
    const banner = el('p', {class: 'prompt-player-banner', hidden: ''},
      'Prompt-player prompts are active in this browser. ', el('a', {href: '#prompt-player'}, 'Go to the player'));
    const button = (text, onclick, kind = 'outline-secondary') => el('button', {type: 'button', class: 'btn btn-sm btn-' + kind, onclick}, text);
    async function copyText(text, done, area) {
      try { await navigator.clipboard.writeText(text); status.textContent = done; }
      catch { if (area) area.select(); status.textContent = 'Copying failed; select the text and press Ctrl+C / Cmd+C.'; }
    }
    const menuRow = (title, menus) => el('div', {class: 'prompt-player-policies'}, el('strong', {}, title),
      ...Object.entries(menus).map(([scope, menu]) => el('label', {}, (scope === 'default' ? 'common' : scope) + ': ', menu)));
    const guidanceBlocks = similar.map(ex => el('div', {class: 'prompt-player-exercise'},
      el('h5', {}, ex.id),
      ...DIRECTIONS.map(([key, label, directive]) => el('label', {}, label + ' (#| ' + directive + ':)', guidanceInputs[ex.id][key])),
      button('Copy #| lines for ' + ex.id, () => copyText(directives(ex.id) || '(no lines)', 'The #| lines are copied. Paste them into the exercise in index.qmd.'))));

    const player = el('div', {class: 'prompt-player'},
      el('p', {}, 'Edit the prompts and choose “Use in this browser”. The next click on Feedback or Similar problem uses them; the change stays in this browser until you reset.'),
      menuRow('Feedback policy', teachingMenus),
      menuRow('Similar-problem policy', generationMenus),
      ...FILES.flatMap((name, i) => [el('h4', {}, 'feedback/' + name), areas[i],
        button('Copy ' + name, () => copyText(areas[i].value, name + ' is copied. Paste it into feedback/' + name + ' in the repository.', areas[i]))]),
      el('h4', {}, 'Similar problem: each exercise’s own directions'),
      el('p', {class: 'prompt-player-note'}, similar.length
        ? 'Added after the policy’s easier/same/harder text. Every math-exercise with a Similar problem button on this page is listed. In a policy file, “exercises: math-exercise: <label>:” can also set easier/same/harder for one exercise.'
        : 'No exercise on this page has a Similar problem button.'),
      ...guidanceBlocks,
      el('div', {class: 'prompt-player-buttons'},
        button('Use in this browser', () => {
          try { const next = current(); apply(next); save(next); status.textContent = 'Active. The next click on Feedback or Similar problem uses these prompts.'; showPreview(); }
          catch (error) { status.textContent = 'Not applied, there is an error: ' + error.message; }
        }, 'primary'),
        button('Reset to the repository version', () => {
          save(null); restore(); fill(repoState); banner.hidden = true;
          status.textContent = 'The prompts from the repository are active again.'; showPreview();
        })),
      status,
      el('h4', {}, 'What the AI is told'),
      el('div', {class: 'prompt-player-policies'}, el('label', {}, 'Exercise: ', exerciseMenu), el('label', {}, 'For: ', useMenu), button('Show', showPreview)),
      preview,
      el('p', {class: 'prompt-player-note'}, 'CTM also adds fixed instructions, the task text, the student’s answer, checker results and (for similar problems) the required answer format; those are not shown here.'));

    const saved = load();
    fill(saved || repoState);
    areas.forEach(area => area.addEventListener('input', () => refreshPolicies()));
    exerciseMenu.onchange = showPreview; useMenu.onchange = showPreview;
    const mount = document.getElementById('prompt-player');
    if (mount) mount.replaceChildren(player); else (document.querySelector('main') || document.body).append(player);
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
      .prompt-player-policies { display:flex; flex-wrap:wrap; gap:.4rem 1.2rem; align-items:center; margin:.4rem 0; }
      .prompt-player-exercise { margin:.6rem 0; padding:.5rem .7rem; background:var(--bs-tertiary-bg, #f6f7f9); border-radius:.3rem; }
      .prompt-player-exercise label { display:block; margin:.3rem 0; font-size:.92em; }
      .prompt-player-buttons { display:flex; flex-wrap:wrap; gap:.4rem; margin:.8rem 0; }
      .prompt-player-status, .prompt-player-note { font-size:.9em; color:var(--bs-secondary-color, #555); }
      .prompt-player-preview { white-space:pre-wrap; max-height:28rem; overflow:auto; font-size:.82rem; margin-top:.5rem; }
      .prompt-player-banner { margin:.5rem 0 1rem; color:#8a5300; font-weight:600; }
    `));
  }

  // CTM builds its exercises on DOMContentLoaded; wait until the policies and cells exist.
  let tries = 0;
  function ready() {
    const cells = document.querySelectorAll('.math-exercise-cell, .py-exercise-cell').length;
    if ((window.__aiFeedbackPolicies && window.AIFeedback?.resolveGenerationPolicy && cells) || ++tries > 100) {
      style(); start().catch(error => console.warn('prompt-player: could not start.', error));
    } else setTimeout(ready, 100);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
