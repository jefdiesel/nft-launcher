# For AI agents

Everything is built. Your job is to fill in three things, then run five commands in order.

1. **Fill in** what the person wants. Ask only for what is missing.
   - `collection.json`: `name`, `description` (280 bytes at most), `by`, `app` (small letters, digits, `_`), `type` (`series`: each copy its own picture, `copies` = how many pictures; `editions`: `copies` of one picture; `generative`: `copies` put together from parts). Leave `version` and the rest.
   - `art/`: their pictures. Never make up or fetch art they didn't give you.
   - `traits.csv`: `file,name,<Trait>,<Trait>…`, one line for each picture, in the order copies are given out.
   - App icon: the first picture, unless `collection.json` has `"icon": <copy number>`. Ask which one they want.
   - Generative: no `art/`, but `parts/<1 Trait>/<Value>.png`, then `node launch.mjs mix` writes `traits.csv`. README, "Generative", has the rules; `docs/PARTS.md` the format.
   - Copies of a generative collection are drawn at random after each mint. Nobody can know theirs beforehand, not even the person who made the collection.
2. **Run**, in this folder. Needs Node 20 or newer, on a Mac with Apple silicon or Linux x86_64 (Ubuntu 24.04 or newer).

   ```sh
   node launch.mjs check
   node launch.mjs create --yes
   node launch.mjs build
   node launch.mjs publish --yes
   node launch.mjs list --yes
   ```

Rules:

- Show the person what `check` printed and get their yes before `create`: the collection can't be changed after. Get a yes before `publish` (their GitHub, public) and before `list` too.
- If `list` prints a form link, give the link to the person: they send it, not you.
- `create` can take from 10 minutes to hours; `check` says how long. Let it run. If a command stops, do what it says and run the same command again: it goes on where it stopped and pays for nothing twice.
- Leave `~/.nft-launcher` alone. It holds the launch wallet and its password: never open, print, copy or delete it.
- A faucet pays for `create`, up to 100 pictures and 5 MB, once a day for each internet connection. For more, `create` stops and prints an amount and where to send it: tell the person, and run it again once it has arrived. `publish` needs `gh`, signed in by the person (`gh auth login`); it commits everything itself.
- Never edit `launched.json`.
- `private`, prices, allowlists and limits aren't possible yet. Say so; don't build them.
- Don't change `lib/`, `launch.mjs` or `template/` unless the person asks for it. If you do, run `node tests/run.mjs`.
- `node launch.mjs status` shows what is done.
