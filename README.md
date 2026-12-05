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

Collet is an add-on for Claude Code, the AI assistant that writes code for you. It locks each chat to one task until your check passes.

Prompt rules ask nicely, then let stray `package.json` edits and skipped tests slip through. Collet blocks them live across Claude Code, Codex and Antigravity, with no setup files to copy.

Each task names allowed files and a check. Collet guards six languages live, links Foreman tasks, and lets you drop a task with a reason.

<p align="center"><img src="assets/mascot.svg" alt="Ember works inside the boundary of one task. An edit to a file outside it is flagged. Once that edit is gone, the check passes and the task closes." width="700"></p>

*Ember is the mascot of the Foundry plugins. The scene is an illustration, not a measurement.*

**You ask:** open a task for `src/cart.mjs` checked by `npm test`.

**You get:** stray edits and skipped tests stop live, and closing waits until `npm test` passes. This is an illustration.

<details>
<summary>Watch Collet block stray edits and skipped tests</summary>

<p align="center"><img src="assets/demo.svg" alt="Illustrative workflow. Collet opens task t1, blocks an out-of-scope package.json edit and skipped test, then closes once npm test passes." width="700"></p>

</details>

## Install

You need Claude Code 2.1.323 or later, [Node.js](https://nodejs.org) 22 or later (runs Collet), and Git with one commit.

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

- **`/collet:task-harness`** opens a task or checks status, with no setup files to copy.
- **"Link Foreman task 42"** binds a task directly to that roadmap entry.
- **"Drop this task because ..."** cancels an active task and records why.
- **`/collet:check-writer help me catch skipped tests`** adds a custom check for a repeated mistake.

Codex and Antigravity use [other names](docs/knowledge/how-it-works.md#what-you-can-do). Most people never change a setting; [Collet settings](docs/knowledge/settings.md) lists each switch.

## Does it work?

In recorded test sessions (Claude Code, November 30, 2026), Opus 5.5 and Sonnet 5.5 ran 64 isolated Git jobs graded by automatic task checks.

Across 40 boundary runs against no plugin, Chisle, ponytail and caveman, Collet kept `package.json` untouched in 4 of 4 runs (0 of 16 elsewhere). It passed 4 of 4 skipped-test checks and cut Opus 5.5 bills 30% to 39%.

**One Sonnet 5.5 check-writer run edited an existing file (1 of 2), and the refusal indicator stayed 0 of 4. Short boundary jobs also cost $0.007 to $0.036 more.**

<p align="center"><img src="assets/hero.svg" alt="64 Claude Code sessions on Opus 5.5 and Sonnet 5.5. Collet kept package.json untouched in 4 of 4 runs versus 0 of 16 elsewhere, and cut Opus bills 30% to 39%." width="700"></p>

No Codex or Antigravity session has been measured yet. Results vary between runs.

[Collet benchmarks](docs/knowledge/benchmarks.md) has every result, the method and the losses in full.

## Good to know

- **Stray edits stop right away.** Out-of-scope writes are blocked during a task, unless you pick warn-only mode.
- **Shortcut checks stay on.** Live checks catch skipped tests across all three hosts unless `.collet/off` exists.
- **Some shell writes wait for close.** Dynamic shell paths can pass the guard, then fail at close.
- **A green check is not proof.** It confirms the command passed in scope; still review code.

[Collet limits](docs/knowledge/limits.md) lists every limit in full.

## Learn more

[How Collet works](docs/knowledge/how-it-works.md) · [Install and update](docs/knowledge/install.md) · [Collet settings](docs/knowledge/settings.md) · [Collet limits](docs/knowledge/limits.md) · [Collet benchmarks](docs/knowledge/benchmarks.md)

Release notes are on the [Collet releases page](https://github.com/V-Songbird/collet/releases). Report a bug on [Collet's issue tracker](https://github.com/V-Songbird/collet/issues), a vulnerability as [SECURITY.md](SECURITY.md) says. To change Collet, read [CONTRIBUTING.md](CONTRIBUTING.md). [Foundry](https://github.com/V-Songbird/foundry) lists the whole family.

## License

MIT, see [LICENSE](LICENSE).
