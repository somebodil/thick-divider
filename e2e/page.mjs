// What the tests inside Obsidian share: the page of the app, through its debugging port, and the checks.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Connects to the page of Obsidian behind a port of this computer, once it is there. */
export async function connect(port) {
  for (let i = 0; i < 240; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => []);
    const target = list.find((t) => t.type === "page" && /^app:\/\/obsidian\.md\/index\.html|localhost/.test(t.url));
    if (target?.webSocketDebuggerUrl) return attach(target.webSocketDebuggerUrl);
    await sleep(250);
  }
  throw new Error("Obsidian did not open the vault");
}

async function attach(url) {
  const ws = new WebSocket(url.replace("localhost", "127.0.0.1"));
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  const send = async (method, params) => {
    const n = ++id;
    const answer = new Promise((r) => waiting.set(n, r));
    ws.send(JSON.stringify({ id: n, method, params }));
    const message = await answer;
    if (message.error) throw new Error(JSON.stringify(message.error));
    return message.result;
  };
  return {
    send,
    close: () => ws.close(),
    async eval(expression) {
      const ask = () => send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      // The page may load once more at the start
      const result = await ask().catch((error) => (String(error).includes("context was destroyed") ? sleep(1000).then(ask) : Promise.reject(error)));
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
  };
}

/** Turns the plugin on in the vault that is open. */
export const turnOn = (page) => page.eval(`(async () => {
  window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (typeof app === "undefined" || !app.workspace || !app.vault) await sleep(50);
  await new Promise((r) => app.workspace.onLayoutReady(r));
  for (let i = 0; i < 20; i++) {
    const trust = [...document.querySelectorAll(".modal-container button")].find((b) => b.textContent === "Trust author and enable plugins");
    if (trust) { trust.click(); await sleep(500); break; }
    await sleep(100);
  }
  document.querySelectorAll(".modal-container .modal-close-button, .modal-container .modal-header-button").forEach((b) => b.click());
  await app.plugins.setEnable(true);
  await app.plugins.loadManifests();
  if (!app.plugins.plugins["thick-divider"]) await app.plugins.enablePlugin("thick-divider");
})()`);

// A note, and how many dividers it has in Reading view and in Live Preview
const notes = [
  ["between two paragraphs", "a\n\n===\n\nb", 1, 1],
  ["on the first line", "===\n\nb", 1, 1],
  ["on the last line", "a\n\n===", 1, 1],
  ["one after the other", "a\n\n===\n\n===\n\nb", 2, 2],
  ["longer, with spaces around it", "a\n\n   ======  \t \n\nb", 1, 1],
  ["with a line of text under it", "a\n\n===\nb", 1, 1],
  ["with two spaces at its end, and text under it", "a\n\n===  \n**b** c", 1, 1],
  ["with line breaks of Windows", "a\r\n\r\n===\r\nb", 1, 1],
  ["under a heading, and above one", "# a\n===\n\n===\n# b", 2, 2],
  ["after a list", "- a\n\n===\n\nb", 1, 1],
  ["right after a table, and after code", "| a |\n|---|\n| b |\n\n===\n\n```\nx\n```\n===", 2, 2],
  ["right after the properties", "---\nk: v\n---\n===\nb", 1, 1],
  ["next to dividers of ---", "a\n\n---\n===\n***\nb", 1, 1],
  ["two signs, or more on the line", "a\n\n==\n\n=== b\n\nb ===", 0, 0],
  ["under text, which makes it a heading", "a\n===\n\nb", 0, 0],
  ["under a list item, which makes it a heading", "- a\n===\nb\n\n1. a\n   ===", 0, 0],
  ["in a list item", "- a\n\n  ===\n\n  b\n\n- ===", 0, 0],
  ["in a quote and in a callout", "> a\n>\n> ===\n>\n> b\n\nc\n\n> [!note] a\n> b\n>\n> ===", 0, 0],
  ["in code", "```\n\n===\n\n```\n\n    ===\n\nb", 0, 0],
  ["in math, in a comment and in a table", "$$\n===\n$$\n\n%%\n\n===\n\n%%\n\n| a |\n|---|\n| === |", 0, 0],
];

/** Runs the checks in the page, with the plugin on. Gives the names of those that failed. */
export async function runChecks(page) {
  const failures = [];
  const check = (name, ok, seen) => {
    console.log(ok ? "ok  " : "FAIL", name, ok ? "" : JSON.stringify(seen));
    if (!ok) failures.push(name);
  };
  const run = (body) => page.eval(`(async () => { ${body} })()`);
  const show = (text, mode) => `await t.show(${JSON.stringify(text)}, "${mode}");`;

  await run(`
    const leaf = app.workspace.getLeaf(false);
    window.t = {
      until: async (is) => { for (let i = 0; i < 250; i++) { const got = is(); if (got) return got; await sleep(20); } return is(); },
      /** Shows a note; in the editor, the cursor is on the line after it. */
      async show(text, mode) {
        const file = app.vault.getAbstractFileByPath("Test.md") ?? await app.vault.create("Test.md", "");
        const whole = mode === "preview" ? text : text + "\\n\\nend";
        await app.vault.modify(file, whole);
        await leaf.openFile(file, { state: { mode: mode === "preview" ? "preview" : "source", source: mode === "source" } });
        t.view = leaf.view;
        await t.until(() => leaf.view.data === whole);
        if (mode === "preview") {
          leaf.view.previewMode.rerender(true);
          const last = text.match(/[a-z]+/g)?.pop() ?? "";
          await t.until(() => [...t.in("preview").querySelectorAll(".markdown-preview-sizer > div:not(.mod-header)")].some((el) => el.textContent.includes(last)));
          await sleep(100);
        }
        else { t.editor = leaf.view.editor; t.cm = t.editor.cm; t.away(); await sleep(60); }
      },
      away: () => t.editor.setCursor(t.editor.lastLine(), 3),
      in: (mode) => t.view.containerEl.querySelector(mode === "preview" ? ".markdown-reading-view" : ".markdown-source-view"),
      dividers: (mode) => t.in(mode).querySelectorAll("hr.thick-divider").length,
      /** How many there are, after a wait for as many as there should be */
      count: async (mode, expected) => { await t.until(() => t.dividers(mode) === expected); return t.dividers(mode); },
      /** The divider in the window, the text under it, and the line that is drawn */
      place(mode) {
        const hr = t.in(mode).querySelector("hr:not(.footnotes-sep)"), at = hr.getBoundingClientRect(), look = getComputedStyle(hr);
        const under = document.createTreeWalker(t.in(mode).querySelector(mode === "preview" ? ".markdown-preview-sizer" : ".cm-content"), NodeFilter.SHOW_TEXT, (n) => n.data === "under" ? 1 : 3).nextNode();
        return { left: at.left, top: at.top, width: at.width, thick: parseFloat(look.borderTopWidth), color: look.borderTopColor, style: look.borderTopStyle, under: under.parentElement.getBoundingClientRect().top };
      },
    };`);

  for (const [name, text, reading, live] of notes) {
    const seen = await run(`${show(text, "preview")} const reading = await t.count("preview", ${reading}); ${show(text, "live")} return [reading, await t.count("live", ${live})];`);
    check(`${name}: ${reading} in Reading view, ${live} in Live Preview`, seen[0] === reading && seen[1] === live, seen);
  }

  let seen = await run(`${show("a\n\n===\n**b** c\nd", "preview")} return [...t.in("preview").querySelectorAll("p")].map((p) => p.innerHTML);`);
  check("the text under a === stays, without a line break before it", seen.length === 2 && seen[1].trim().startsWith("<strong>b</strong> c<br>"), seen);
  seen = await run(`app.vault.setConfig("strictLineBreaks", true); ${show("a\n\n===\n**b** c\n\n===\nd", "preview")} const got = [t.dividers("preview"), [...t.in("preview").querySelectorAll("p")].map((p) => p.innerText.trim()).join("|")]; app.vault.setConfig("strictLineBreaks", false); return got;`);
  check("the same with strict line breaks", seen[0] === 2 && seen[1] === "a|b c|d", seen);

  // Next to the divider of Obsidian. The thicker line moves what is under it by what it is thicker.
  for (const mode of ["preview", "live"]) {
    const [thick, thin] = await run(`const places = []; for (const mark of ["===", "---"]) { await t.show("over\\n\\n" + mark + "\\n\\nunder", ${JSON.stringify(mode)}); places.push(t.place(${JSON.stringify(mode)})); } return places;`);
    const more = thick.thick - thin.thick;
    const near = (a, b) => Math.abs(a - b) <= more + 0.5;
    check(`three times as thick, with the color and the place of --- (${mode})`, thin.thick > 0 && Math.abs(thick.thick - 3 * thin.thick) < 0.1 && thick.color === thin.color && thick.style === thin.style && thick.left === thin.left && thick.width === thin.width && near(thick.top, thin.top) && near(thick.under, thin.under), { thick, thin });
  }

  seen = await run(`${show("a\n\n===\n\nb", "source")} return [t.dividers("source"), t.cm.contentDOM.innerText.includes("===")];`);
  check("Source mode shows the ===", seen[0] === 0 && seen[1], seen);
  seen = await run(`const state = t.view.leaf.getViewState(); state.state.source = false; await t.view.leaf.setViewState(state); await sleep(100); const live = t.dividers("live"); state.state.source = true; await t.view.leaf.setViewState(state); await sleep(100); return [live, t.dividers("source")];`);
  check("switching between Source mode and Live Preview draws it and takes it away", seen[0] === 1 && seen[1] === 0, seen);

  seen = await run(`${show("a\n\n===\n\nb", "live")}
    const got = [];
    for (const [from, to] of [[2, 2], [2, 0], [1, 0], [3, 0]]) { t.editor.setSelection({ line: from, ch: 0 }, { line: from, ch: to }); await sleep(30); got.push(t.dividers("live")); }
    t.editor.setSelection({ line: 0, ch: 0 }, { line: 4, ch: 0 }); await sleep(30); got.push(t.dividers("live"));
    return got;`);
  check("where the cursor or a selection is, the === shows", seen.join() === "0,0,1,1,0", seen);
  seen = await run(`${show("a\n\n===\n\nb", "live")} const ways = []; for (const [from, go] of [[0, "goDown"], [6, "goUp"], [0, "goRight"], [6, "goLeft"]]) { t.editor.setCursor(from, 0); for (let i = 0; i < 4; i++) { t.editor.exec(go); await sleep(20); ways.push(t.editor.getCursor().line); } } return ways;`);
  check("the arrow keys go to its line and on", seen.join() === "1,2,3,4,5,4,3,2,0,1,2,2,5,4,4,3", seen);
  // The <hr> itself, and the room above it in its line
  for (const above of [0, 8]) {
    const at = await run(`${show("a\n\n===\n\nb", "live")} const at = t.in("live").querySelector("hr.thick-divider").getBoundingClientRect(); return { x: at.left + at.width / 2, y: at.top + at.height / 2 - ${above} };`);
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    seen = await run(`await sleep(100); return [t.editor.getSelection(), t.editor.getCursor("from").line, t.dividers("live")];`);
    check(`a click ${above ? "just above" : "on"} it selects the === and shows it`, seen[0] === "===" && seen[1] === 2 && seen[2] === 0, seen);
  }
  seen = await run(`${show("a\n\n\n\nb", "live")} const got = []; for (const ch of ["=", "=", "=", " b"]) { t.editor.replaceRange(ch, { line: 2, ch: t.editor.getLine(2).length }); t.away(); await sleep(60); got.push(t.dividers("live")); } t.editor.replaceRange("", { line: 2, ch: 3 }, { line: 2, ch: 5 }); t.editor.replaceRange("b", { line: 1, ch: 0 }); await sleep(100); got.push(t.dividers("live")); return got;`);
  check("it follows what is typed", seen.join() === "0,0,1,0,0", seen);

  seen = await run(`${show("# a\n\nb\n\n===\n# c\n\nd", "live")} const before = t.dividers("live"); t.editor.setCursor(0, 0); t.editor.exec("toggleFold"); t.away(); await sleep(100); const folded = t.dividers("live"); t.editor.exec("unfoldAll"); await sleep(100); return [before, folded, t.dividers("live")];`);
  check("a divider at the end of a folded section is not shown", seen.join() === "1,0,1", seen);
  seen = await run(`const errors = []; const old = window.onerror; window.onerror = (message) => { errors.push(message); };
    ${show(`a\n\n${"=".repeat(30000)}\n\nb`, "live")} t.editor.setCursor(2, 9); await sleep(100); t.away(); await sleep(200); window.onerror = old; return [errors, t.dividers("live")];`);
  check("a very long === is drawn too", seen[0].length === 0 && seen[1] === 1, seen);

  seen = await run(`
    ${show("===\n\nb\n\n".repeat(3000), "live")}
    const deep = t.dividers("live");
    let longest = 0;
    for (let i = 0; i < 40; i++) { const start = performance.now(); t.editor.replaceRange("x", { line: t.editor.lastLine(), ch: 0 }); t.cm.requestMeasure(); longest = Math.max(longest, performance.now() - start); await sleep(5); }
    t.editor.scrollTo(0, 0); await sleep(300);
    return { deep, top: t.dividers("live"), longest };`);
  check("in a long note, only the lines on the screen are drawn", seen.deep < 500 && seen.top > 0 && seen.top < 500, seen);
  console.log("     the longest change of that note took", Math.round(seen.longest), "ms");

  seen = await run(`
    ${show("a\n\n===\n\nb", "live")}
    await app.vault.adapter.write("Embed.md", "x\\n\\n===\\n\\ny\\n");
    await t.until(() => app.vault.getAbstractFileByPath("Embed.md"));
    ${show("![[Embed]]", "preview")}
    return t.until(() => t.dividers("preview"));`);
  check("in a note that is embedded in another", seen === 1, seen);

  seen = await run(`${show("a\n\n===\n\nb", "live")} await app.plugins.disablePlugin("thick-divider"); await sleep(200); const off = [t.dividers("live"), await app.vault.adapter.read("Test.md")]; await app.plugins.enablePlugin("thick-divider"); await sleep(200); return [...off, t.dividers("live")];`);
  check("turned off, the === shows again, and the note was never changed", seen[0] === 0 && seen[1] === "a\n\n===\n\nb\n\nend" && seen[2] === 1, seen);
  return failures;
}
