# Glitchsmith: automatic bug finder for web games

You changed one thing in your web game. Does everything else still work?

Glitchsmith lets robots play it: several at once, many times faster than real time. They press every button, hold wrong keys, reload in the middle, resize the window and spoil the saved game. Every bug comes with a few steps that bring it back. For HTML5 games with canvas, WebGL or plain HTML. Free, for Mac, Windows and Linux.

[**Download**](https://github.com/will21133/glitchsmith/releases) · [中文](docs/README.zh-CN.md)

![Robots play an example game, and a hang comes back in a few steps with the line of code](docs/images/demo.gif)

## Why the steps matter

"It crashed once, I don't know why" helps nobody. Glitchsmith holds the game's clock and dice: timers, dates, animation frames and `Math.random()` all follow it. The same steps lead to the same game. So a crash after four minutes of wild clicking can be repeated and cut down. In the best case, only this is left:

1. Click "Card table"
2. Click "Throw away" 4 times
3. Click "Shuffle" → the game hangs, `game.js:46`

After a repair, it plays those steps again and says whether the bug is gone. It says so only if the game went the same way as before: if a button has moved, the dice fall otherwise or the game no longer starts, the answer is "nothing can be said", with the reason.

## What it reports

**Certain:** errors nobody catches, hangs, a picture that stands still, missing files, "undefined" or "NaN" drawn as text, shaders the graphics card refuses, rules of your own that are broken (`game.hp <= game.maxHp`).

**To be judged by you:** screens where nothing reacts any more, drawings at a position that is not a number, growing memory, errors the game writes to the console itself.

It reads the words in canvas and WebGL games too, so it finds buttons that are only painted.

## What it cannot do

- **It does not know what you meant.** Wrong damage numbers, unfair levels and ugly pictures are invisible to it.
- **It is bad at winning.** Robots get through menus and early levels; a boss at the end they will not see. The report shows which screens were reached. An AI assistant or your own rules can take it further.
- Finding nothing does not prove that nothing is there.
- Games for browsers only: a folder with an `index.html`, or an address on your own computer. For Godot, Unity or Unreal use other tools. Sound, gamepads and several players at once are not tested. Web workers and videos keep their own time, so steps through them may not repeat exactly.

## Tried on

A handful of well-known open-source games, about a minute each. Two examples: 2048 no longer opens when its saved game is cut off, and in A Dark Room a button from the previous page of an event can still be pressed, and fails. An example game with seven hidden bugs comes along. A hunt of one minute usually finds six of them; the hang turned up in about half of eight tries. Give your own game more than a minute. A twin of that game without bugs is part of the tests, and nothing is reported there.

## With an AI assistant

An assistant that supports MCP, such as Claude, can see the game, play to later levels, let the robots hunt from there, read each bug with its steps and source, repair the code and check that the bug is gone. [How to connect it](docs/ai-assistants.md)

Without MCP: **Copy for an AI to repair** puts everything about the open bugs on the clipboard.

## Command line

```bash
glitchsmith hunt path/to/game --seconds 120    # exit code 1 if a certain bug is open
glitchsmith retest path/to/game                # do the known bugs still happen?
glitchsmith report path/to/game --out report.html
```

## Compared with gremlins.js

[gremlins.js](https://github.com/marmelab/gremlins.js) is the best-known tool of this kind, and a good one: a small library that you load into your page, for any web application. It clicks and types at random and can be seeded. Its last change is from 2023.

Glitchsmith is made for games. Nothing is added to your code, it reads words painted on a canvas, it holds the game's clock as well as its dice, and it shortens what it finds to a few steps. In return it is a larger program and needs Chrome or a relative of it.

## Install

From the [download page](https://github.com/will21133/glitchsmith/releases), take `arm64.dmg` for a Mac with an M-series chip, `x86_64.dmg` for a Mac with Intel, or `x64-setup.exe` for Windows 10 or 11. For Linux there is a `.deb` (Ubuntu 22.04 or newer) and an `.AppImage`. You also need Chrome, Edge or another browser of that family; if there is none, the app offers to load Google's small test browser. The first start brings a warning, because I have not bought a developer certificate. Mac: **System Settings → Privacy & Security → Open Anyway**. Windows: **More info → Run anyway**.

For the command line, use the source with Node.js 22.18 or newer:

```bash
git clone https://github.com/will21133/glitchsmith.git
cd glitchsmith && npm install
npm run app        # opens http://127.0.0.1:6188
npm link           # makes the command "glitchsmith" available
```

The game's files are only read. Glitchsmith itself goes online only when you ask it to check for a new version. It runs in a hidden browser with an empty profile and without internet, unless you allow it: a robot that presses every button would otherwise fill somebody's leaderboard.

## How it was made

I am a student and wrote this with a lot of help from AI coding tools. It is new, so reports of bugs it missed or invented are very welcome.

GPL-3.0-or-later. Your game does not become GPL by being tested with it.
