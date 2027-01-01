# NFT Launcher for Logos

Turn your art into an NFT collection with its own app in Logos Basecamp. Add pictures, set traits, press the buttons. The app is already written: the build step packs your art and traits into it, so there is nothing to compile.

![A collection made with the launcher](docs/app.png)

It runs on the **LEZ testnet**: test LEZ has no value, and we pay for the gas.

Every step in pictures, and a 50-second film: [nameswallet.app/nftsdk](https://nameswallet.app/nftsdk/).

## Start

You need [Node 20](https://nodejs.org) or newer, [git](https://git-scm.com), and a Mac with Apple silicon or Linux x86_64 (Ubuntu 24.04 or newer, with `unzip`). To publish you also need a GitHub account and [GitHub's tool](https://cli.github.com), signed in with `gh auth login`.

```sh
git clone https://github.com/jefdiesel/nft-launcher my-collection
cd my-collection
node launch.mjs setup
```

A page opens on your own computer. Go down it:

1. **Series, generative or editions.** In a series each copy has its own picture and traits. Generative copies are put together from parts you drew. Editions are many copies of one picture.
2. **Public or private.** Public works now. Private comes in a later version.
3. **Art and traits.** Drop in your pictures and fill in the table.
4. **Launch.** Four buttons: make the collection, build the app, publish it on your GitHub, list it on the [LEZ Program Registry](https://registry.nameswallet.app/).

You can do the same without the page, by editing `collection.json`, `traits.csv` and `art/`:

```sh
node launch.mjs check      # what will be made and what it costs; sends nothing
node launch.mjs create     # stores the art, makes the collection
node launch.mjs build      # dist/<app>-<version>.lgx, for Mac and Linux
node launch.mjs publish    # your GitHub: the code, the app, and the list Basecamp installs from
node launch.mjs list       # the LEZ Program Registry
```

Each step can be run again if it stops. An AI agent can do it for you: point it at [AGENTS.md](AGENTS.md).

## Generative

Draw the parts once, and the launcher puts the copies together: up to 11,111, no two alike. Set `"type": "generative"` in `collection.json`, or choose it on the page.

```
parts/
  1 Background/  Dusk.png      Ink#12.png
  2 Bone/        Ivory.png     Ivory (No jaw).png
  3 Jaw/         Square.png    No jaw.png
  4 Head/        Crown#2.png   None#40.png
```

- **A folder for each trait, a PNG for each value.** The lowest number is at the bottom; the number isn't part of the name. Every part is a whole picture of the same size, clear where nothing is drawn.
- **`#12` is a weight:** `Ink#12.png` comes up twelve times as often as a part without a number.
- **`None`** stands for nothing there. `None#40.png` sets how often; the picture in it isn't used.
- **A part that looks different beside another:** `Ivory (No jaw).png` is drawn instead of `Ivory.png` on a copy that also has No jaw. It is still the trait Ivory.
- **Parts that don't go together:** `"never": [["Head: Crown", "Bone: Gold"]]` in `collection.json`. `"Head:"` with nothing after it means a copy without one.

```sh
node launch.mjs mix                  # deals out the traits for "copies" copies, into traits.csv
node launch.mjs mix --seed moon      # the same seed and parts give the same copies
node launch.mjs check
```

`mix` asks for `--yes` when traits.csv has copies already. You can change lines by hand, and give a copy a name of its own.

**Who gets which is random.** A copy is drawn after it is minted, from the block it landed in and a public random number that comes out about half a minute later, so nobody can know it beforehand. The app shows it once 3 more blocks are on top, usually after about 3 minutes, because the testnet sometimes replaces a block it just made. No piece comes up twice. Everyone can see the table, so near the end people can work out which pieces are left.

All of it goes on chain as one PNG, 1 MB at most: a cover, with the parts and the table inside. Wallets show only the cover unless they can draw parts. [docs/PARTS.md](docs/PARTS.md) says how, and how each draw can be checked.

## What people get

Your app shows the claimed ones as small pictures, newest first, each with its number. A press opens one large, with its traits and how many share them. The ones claimed from that app are marked as yours, for as long as the person holds them. **Mint** opens the [Logos Pioneers](https://github.com/jefdiesel/lp0001-nft-gate) app, where the person approves and pays the network fee. Your app never holds keys. People need Logos Pioneers 0.10.4 or newer, and 0.12.0 or newer for a generative collection; the app tells them how to get it.

## Good to know

- **The app's icon** is the first picture. For another one of yours, press **Use as app icon** beside it on the setup page, or add `"icon": 254` (the copy's number) to `collection.json`. For a picture that isn't in the collection, put it at `art/icon.png`. It can change later, with a new `version`.
- **Download and share.** On a claimed picture the app has Download, Share on X and Share on Somewhere. They need Logos Pioneers 0.12.1 or newer. Posts link to your GitHub page, or to the address in `"page"` in `collection.json`.
- **Only a sample?** Add `"sample": true` to `collection.json` before `publish`: the app, its page and its listing then say so.
- **Fixed for good:** the name, description, type, number of copies, pictures and traits can't change after `create`. To change the app itself, raise `version` in `collection.json`, then build, publish and list again.
- **Free and open to anyone.** Prices, allowlists and a limit for each wallet aren't possible yet. One person, or a bot, can claim many copies.
- **A series goes out in order.** The first claim gets the first line of `traits.csv`, and everyone can see which picture is next. Generative copies are drawn at random.
- **Where things are kept:** pictures are on chain. Traits are in the app and, for PNG pictures, also inside the picture on chain. The mint program itself has no field for traits.
- **After a copy changes hands,** Logos Pioneers can't tell its number any more, so it can't show which picture it is.
- **Limits:** 2,000 pictures in a series (over 1,000, Logos Pioneers 0.11.0 shows no picture beside a claimed copy; your own app shows them all) and 11,111 copies of an edition. Pictures up to 2048 pixels a side; 256 KB each in a series, 1 MB for an edition.
- **Cost and time:** a 1 KB picture costs about 0.14 million test LEZ to store, a 50 KB one about 1.2 million. The testnet makes about one block a minute, so a dozen small pictures take about 15 minutes, a hundred about 40, and a thousand 4 to 5 hours. `check` shows both. The launch faucet pays for all of it, up to 100 pictures and 5 MB of art, once for each collection and once a day for each internet connection. If it was used today, a second faucet, run by the LEZ testnet itself, is asked. For more, the launcher stops and shows where to send the rest, and how much.
- **Your app isn't signed.** Basecamp tells people that nobody vouches for it when they first mint. Signing isn't part of the launcher yet.
- **Your launch wallet** is in `~/.nft-launcher/wallets/`, never in this folder. If you list the app from your own computer, it signs that listing, so keep a copy of that folder somewhere safe.
- **Only the collection goes on GitHub:** its settings, traits, pictures and the launcher. `publish` names any other file it finds and leaves it out.
- **Listing** starts a Logos Storage node on your computer, which holds the listing's file. `list` then waits, usually 15 to 45 minutes, until the Registry has copied it: only then does the Registry app show an Install button. Keep the computer on until it says so. If the node can't start or join its network, `list` gives you a link to the Registry's form and what to fill in. A person approves each request.
- **What it downloads:** the wallet helper from Logos Pioneers, RISC Zero's prover, the Registry's `lezreg` and a Logos Storage node, each checked against a fixed SHA-256. The storage node starts when you list and keeps running, so others can read your listing.

## Working on the launcher

`node tests/run.mjs` runs the tests: no packages, no network. `node tests/example.mjs <folder>` makes a small sample collection.

MIT or Apache-2.0, as you like.
