# CTM vibe demo

A one-page Quarto site using CTM Assessment: a checked mathematics answer
(`math-exercise`, with the AI **Similar problem** button) and a Python function
exercise (`py-exercise`).
It installs only the `ctm-assessment` package, at the commit in
`quarto-extensions.yml`, with the same setup script as `ctm-demo`.

## Similar problems

Enabled for the whole site in `_quarto.yml` (`ai-feedback: similar: true`), with
course guidance in `feedback/similar-problems.yml`. To try it, open the exercise's
**Settings**, choose **Direct API**, enter your provider's API URL and key, pick a
reasoning model under **Model for generating problems**, then use **Similar
problem**. Switch one exercise off with `#| similar: false`.

## Prompt player

The prompt player at the bottom of the page (`assets/prompt-player.js`) lets
you try, in your own browser only:

- the step prompts behind **Feedback** (`feedback/tutor.yml`, selected in
  `_quarto.yml` with `policy:`),
- the **Similar problem** directions (`feedback/similar-problems.yml`, selected
  with `generation-policy:`),
- each math-exercise's own `#| simpler:`, `#| same:` and `#| harder:` text;
  every exercise with the button is listed, including ones added later.

It previews what the AI is told per exercise. Copy the result back into the
files (or the exercise) to make it permanent.

## Run locally

Install Git, Python 3.12 and Quarto 1.8.27.

```bash
python -m venv .venv
# Activate .venv for your shell.
python -m pip install -r requirements.txt
python scripts/setup.py
quarto preview
```

## GitHub Pages

Pushes to `main` render and publish to `gh-pages`; pull requests build without
publishing. After the first successful build, select
**Settings → Pages → Deploy from a branch → gh-pages / (root)**.

Expected URL: <https://aacchhee.github.io/ctm-vibe-demo/>.
