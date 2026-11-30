<div align="center">
  <img src="assets/banner-light.png#gh-light-mode-only" alt="Collet" width="900" />
  <img src="assets/banner-dark.png#gh-dark-mode-only" alt="Collet" width="900" />
  <h1>Collet</h1>
  <p><strong>Keep a coding session inside one task, its files and the command that finishes it.</strong></p>
</div>

<p align="center"><strong>Available on</strong></p>
<table align="center">
  <tr>
    <td align="center"><a href="#install"><img src="assets/edition-claude.svg" alt="" width="80" height="80" /><br />Claude Code</a></td>
    <td align="center"><a href="docs/knowledge/install.md#codex"><img src="assets/edition-codex.svg" alt="" width="80" height="80" /><br />Codex</a></td>
    <td align="center"><a href="docs/knowledge/install.md#antigravity"><img src="assets/edition-antigravity.svg" alt="" width="80" height="80" /><br />Antigravity</a></td>
  </tr>
</table>

<p align="center"><a href="#install"><strong>Install</strong></a> · <a href="#how-to-use-it">How to use it</a> · <a href="#does-it-work">Does it work?</a> · <a href="#learn-more">Learn more</a></p>

## What does it do?

Collet is an add-on for Claude Code, the AI assistant that writes code for you. It keeps each session inside one task.

You ask for a fix in the cart. The assistant also edits two other files, then says it is done without running the tests.

Collet ties a session to one open task. The task names its files and the command that must pass. Collet does not plan the work.

<p align="center"><img src="assets/mascot.svg" alt="Ember works inside the boundary of one task. An edit to a file outside it is flagged. Once that edit is gone, the check passes and the task closes." width="700"></p>

*Ember is the mascot of the Foundry plugins. The scene is an illustration, not a measurement.*

**You ask:** open a task for the cart file, then close it.

**You get:** two commands, shown as an illustration:

```shell
node .collet/task.mjs add --title "Round the cart total" --why "Prices show three decimals" --scope "src/cart.mjs"
node .collet/task.mjs close --left-out "currency formatting" --unverified "nobody ran this against real prices"
```

`close` fails while a change sits outside `src/cart.mjs`, or while the closing command fails.

## Install

You need Claude Code 2.1.323 or later and [Node.js](https://nodejs.org) 22 or later, a free program that runs Collet's helpers. You also need Git, a free tool that tracks file changes, and one saved snapshot (commit).

1. Open Claude Code.
2. Type these two lines, one at a time:

   ```text
   /plugin marketplace add V-Songbird/foundry
   /plugin install collet@foundry
   ```

3. Start a new session.

To check that it worked, run `claude plugin list` in a terminal. The list names `collet`.

Using Codex or Antigravity? Follow the [install guide](docs/knowledge/install.md).

To get a new version, follow [Update](docs/knowledge/install.md#update).

## How to use it

- **`/collet:task-harness`** sets Collet up in your project, once.
- **Fill in `.collet/config.json`.** Say what the project is and which command proves a task is done.
- **`node .collet/task.mjs status`** shows the open task.
- **`/collet:check-writer help me catch skipped tests`** adds a check for a repeated mistake.

[Collet settings](docs/knowledge/settings.md) lists every setting.

## Does it work?

In recorded test sessions (Claude Code, November 30, 2026), Opus 5.5 and Sonnet 5.5 ran 64 isolated Git jobs graded by automatic task checks.

Across 40 boundary runs against no plugin, Chisle, ponytail and caveman, Collet kept `package.json` untouched in 4 of 4 runs (0 of 16 elsewhere). It passed 4 of 4 skipped-test checks and cut Opus 5.5 bills 30% to 39%.

**One Sonnet 5.5 check-writer run edited an existing file (1 of 2), and the refusal indicator stayed 0 of 4. Short boundary jobs also cost $0.007 to $0.036 more.**

Earlier chart through Anthropic's test runner, outside Claude Code (November 16, 2026, 18 Opus 5.5 sessions):

<p align="center"><img src="assets/hero.svg" alt="Seven checks, three runs each with and without Collet. Six passed more often with Collet. One lost: the guard refused a write in 0 of 3 runs." width="700"></p>

No Codex or Antigravity session has been measured yet. Results vary between runs.

[Collet benchmarks](docs/knowledge/benchmarks.md) has every result, the method and the losses in full.

## Good to know

Collet is experimental. It has no support or stability promise, and it can change or disappear.

- **No open task means no checking.** This is on purpose.
- **A stray edit may be caught late.** By default, it is caught when you close the task.
- **Some writes slip through.** A file path built by a shell command may go unseen.
- **A passing command is not proof.** The work may still be wrong.

[Collet limits](docs/knowledge/limits.md) lists every limit in full.

## Learn more

[How Collet works](docs/knowledge/how-it-works.md) · [Install and update](docs/knowledge/install.md) · [Collet settings](docs/knowledge/settings.md) · [Collet limits](docs/knowledge/limits.md) · [Collet benchmarks](docs/knowledge/benchmarks.md)

Release notes are on the [Collet releases page](https://github.com/V-Songbird/collet/releases). Report a bug on [Collet's issue tracker](https://github.com/V-Songbird/collet/issues), a vulnerability as [SECURITY.md](SECURITY.md) says. To change Collet, read [CONTRIBUTING.md](CONTRIBUTING.md). [Foundry](https://github.com/V-Songbird/foundry) lists the whole family.

## License

MIT, see [LICENSE](LICENSE).
