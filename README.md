# thick-divider

A plugin for [Obsidian](https://obsidian.md) that draws a line of `===` as a divider three times as thick as the one of `---`.

```markdown
Under a thin divider.

===

Under a thick divider.
```

`===` is a thick `---`, and nothing more:

- Under a line of text, it makes that text a heading, as `---` does. A divider needs a blank line above it.
- Where the cursor is, the `===` shows, so that you can change it. A click on the divider selects its `===`.
- In code and in math, it stays as it is. Unlike a `---`, it also does in a list item, in a quote and in a callout.
- In Source mode, and in other apps, it stays `===`. The plugin changes how the note is drawn, never the note.

Leave a blank line under it, too, when the text there has a `==highlight==` or ends with another `===`: Reading view then takes part of the `===` for the start of a highlight, and draws no divider.

The divider has the color and the place of the one of `---` in your theme. There are no settings.

## Requirements

- Obsidian 1.6.7 or later

## Installation

thick-divider is in the community plugin directory of Obsidian.

1. In Obsidian, go to **Settings → Community plugins**. If community plugins are still turned off, turn them on.
2. Select **Browse** and search for **thick-divider**.
3. Select **Install**, and then **Enable**.

Obsidian tells you when there is a newer version, and installs it for you.

### By hand

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/somebodil/thick-divider/releases/latest).
2. In your vault, create the folder `.obsidian/plugins/thick-divider/` and put the three files in it. `.obsidian` is a hidden folder.
3. Restart Obsidian.
4. Go to **Settings → Community plugins** and switch on **thick-divider** in the list of installed plugins.

To update, replace the three files with the ones from a newer release and restart Obsidian.

## Development

There is nothing to build: `main.js` is the code. To try a change, copy `main.js`, `manifest.json`, and `styles.css` to `.obsidian/plugins/thick-divider/` in a vault.

`e2e/` runs the plugin inside Obsidian, on a vault that it makes, and checks what is drawn through the debugging port of the app. It needs [Node.js](https://nodejs.org) 24 or later. `e2e/page.mjs` has the checks.

- The desktop app: `node e2e/desktop.mjs <work folder> <folder with the three files> <Obsidian program>`.
- The Android app, on an emulator or a device that `adb` works with: `node e2e/mobile.mjs <folder with the three files>`.

GitHub Actions makes a release when a tag with the version of `manifest.json` is pushed. The message of the tag becomes the notes of the release. The files come with an [artifact attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds), a signed statement of the commit they come from:

```bash
gh attestation verify main.js --repo somebodil/thick-divider
```

## License

[MIT](LICENSE)
