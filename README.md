> [!IMPORTANT]
> **Archived — Superseded by [Foundry 2.0](https://github.com/V-Songbird/foundry).** Standalone Foundry 1.x `collet` has been compiled into **[Foundry 2.0](https://github.com/V-Songbird/foundry)** (`foundry@2.0.0`), a single zero-dependency 3-host plugin and unified CLI. The Foundry 1.x marketplace snapshot is preserved at tag [`archive/marketplace-v1`](https://github.com/V-Songbird/foundry/tree/archive/marketplace-v1), and Claude Desktop UI mod tooling now lives in standalone **[Mod Kit](https://github.com/V-Songbird/mod-kit)**.
>
> **Upgrade from Foundry 1.x (Claude Code):**
> ```shell
> claude plugin uninstall collet@foundry
> claude plugin marketplace update foundry
> claude plugin install foundry@foundry
> ```

<div align="center">
  <img src="assets/banner-light.png#gh-light-mode-only" alt="Collet" width="900" />
  <img src="assets/banner-dark.png#gh-dark-mode-only" alt="Collet" width="900" />
  <h1>Collet</h1>
  <p><strong>Lock each coding chat inside one task until your test command passes.</strong></p>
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

Ask an AI assistant to fix one bug and it edits `package.json` or unrelated files. Sometimes it skips a failing test to claim "all green."

Prompt rules ask nicely and let stray edits slip. Collet locks the chat to allowed files, blocks skipped tests live, and waits until your test command exits zero.

It runs across Claude Code, Codex and Antigravity with zero setup files to copy. It guards six languages and links Foreman tasks.

<p align="center"><img src="assets/mascot.svg" alt="An AI bot reaches out to edit package.json and skip a test. Ember holds the Collet line until the task passes with 0 stray edits." width="700"></p>

*Ember and the Foundry workbench. Illustration, not a timing measurement.*

<p align="center"><img src="assets/demo.svg" alt="Static visual preview of Collet. Out-of-scope package.json edits and test.skip bounce off the boundary while src/price.js passes npm test." width="700"></p>

## Install

You need Claude Code 2.1.323 or later, [Node.js](https://nodejs.org) 22 or later (runs Collet locally), and a Git repository with at least one commit.

1. Open Claude Code.
2. Type these two lines, one at a time:

   ```text
   /plugin marketplace add V-Songbird/foundry
   /plugin install collet@foundry
   ```

3. Start a new session.

To check that it worked, run `claude plugin list` in a terminal. The list names `collet`.

Using Codex or Antigravity? Follow the [install guide](docs/knowledge/install.md). To get a new version, follow [Update](docs/knowledge/install.md#update).

## How to use it

- **`/collet:task-harness`** opens a scoped task or checks active status, with no setup files to copy.
- **"Link Foreman task 42"** binds the task directly to that roadmap entry.
- **"Drop this task because ..."** cancels an open task and records why.
- **`/collet:check-writer help me catch skipped tests`** creates a custom guardrail for a recurring mistake.

Codex and Antigravity use [other names](docs/knowledge/how-it-works.md#what-you-can-do). Most people never change a setting; [Collet settings](docs/knowledge/settings.md) lists every switch.

## Does it work?

In recorded test sessions (Claude Code, November 30, 2026), Opus 5.5 and Sonnet 5.5 ran 64 isolated Git jobs graded by automatic checks.

Across 40 boundary runs against bare Claude, Chisle, ponytail and caveman, Collet kept `package.json` safe in 4 of 4 runs (0 of 16 elsewhere). It passed 4 of 4 skipped-test checks and cut Opus 5.5 bills by 30% to 39%.

<p align="center"><img src="assets/hero.svg" alt="64 Claude Code sessions comparing Collet against Chisle, ponytail, caveman and bare Claude. Collet kept unrelated files safe in 4 of 4 runs." width="700"></p>

**One Sonnet 5.5 check-writer run edited an existing file (1 of 2), and the refusal log stayed 0 of 4. Short boundary jobs added $0.007 to $0.036.**

No Codex or Antigravity session has been measured yet. Results vary between runs. [Collet benchmarks](docs/knowledge/benchmarks.md) holds every batch, method and loss.

## Good to know

- **Stray edits stop immediately.** Out-of-scope writes are refused live unless you pick warn-only mode.
- **Anti-shortcut checks stay active.** Live checks catch skipped tests on all three hosts unless `.collet/off` exists.
- **Dynamic shell writes are caught at close.** Computed shell paths can pass pre-checks, then fail the closing gate.
- **A green exit code is not a code review.** Still inspect the diff before merging.

[Collet limits](docs/knowledge/limits.md) lists every limit in full.

**Next on the Foundry workbench:** Pair Collet with [Foreman](https://github.com/V-Songbird/foreman) to pick ranked roadmap tasks automatically, or add [Razor](https://github.com/V-Songbird/razor) to block unapproved packages.

## Learn more

[How Collet works](docs/knowledge/how-it-works.md) · [Install and update](docs/knowledge/install.md) · [Collet settings](docs/knowledge/settings.md) · [Collet limits](docs/knowledge/limits.md) · [Collet benchmarks](docs/knowledge/benchmarks.md)

Release notes are on the [Collet releases page](https://github.com/V-Songbird/collet/releases). Report a bug on [Collet's issue tracker](https://github.com/V-Songbird/collet/issues), a vulnerability as [SECURITY.md](SECURITY.md) says. To change Collet, read [CONTRIBUTING.md](CONTRIBUTING.md). [Foundry](https://github.com/V-Songbird/foundry) lists the whole family.

## License

MIT, see [LICENSE](LICENSE).
