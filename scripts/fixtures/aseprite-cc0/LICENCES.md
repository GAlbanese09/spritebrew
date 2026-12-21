# CC0 test fixtures: files saved in Aseprite by other people

Test data for `scripts/aseprite-reader-test.mjs` (editor parity part 2, the Aseprite import; HQ `2026-12-20-103`, `-125`, `-126`). They are read by the tests only and never shipped to the site.

Both packs are released under **Creative Commons Zero v1.0 Universal (CC0 1.0)**, as each page's own licence field said when read on Dec 20, 2026. CC0 needs no attribution; the source is recorded here so anyone can check it. George downloaded both packs from these pages on Dec 20, 2026 (name your own price, at $0); only the `.aseprite` files are kept here, renamed to lower case without spaces.

| Pack | Page | Download | Bytes | sha256 |
|---|---|---|---|---|
| Pirate Bomb, by Pixel Frog | https://pixelfrog-assets.itch.io/pirate-bomb | `Pirate Bomb.zip` | 1,252,562 | `b97f80ab03ff2b44a2d9eecde4b8d133317769b231db90e0d1cdad63b7663725` |
| Pixel Art Key, by drxwat | https://drxwat.itch.io/pixel-art-key | `pixel-art-key.zip` | 33,704 | `fd76f92635d848d431c878f4dbb4da96a885792aeb408bcceee4051072ea538e` |

| File here | Original name in the pack | Bytes | sha256 |
|---|---|---|---|
| `pirate-bomb-1-player-bomb-guy.aseprite` | `Aseprite Files/1-Player-Bomb Guy.aseprite` | 40,346 | `10ae70e14c5945da5693f57c5614b3db9b969936752a98ccfdb712874e483b66` |
| `pirate-bomb-2-enemy-bold-pirate.aseprite` | `Aseprite Files/2-Enemy-Bold Pirate.aseprite` | 31,652 | `abcf53964247a05fce8e74871359cfcc5a2af3e725b43b6d8b7914c275e5b068` |
| `pirate-bomb-3-enemy-cucumber.aseprite` | `Aseprite Files/3-Enemy-Cucumber.aseprite` | 29,975 | `f5cf22c80ab2f1c6716e75d6ba7ef068e76d6f256b58f50fc00498e669c2e501` |
| `pirate-bomb-4-enemy-big-guy.aseprite` | `Aseprite Files/4-Enemy-Big Guy.aseprite` | 62,810 | `7a8acf708ec70ea8b090ab9c42b016c730d7c682e8f8075cb27a1aa5544c7b7d` |
| `pirate-bomb-5-enemy-captain.aseprite` | `Aseprite Files/5-Enemy-Captain.aseprite` | 43,331 | `03b2d1d989d8f847f56168eec14454c0a87b9ca285d358a310180a670768d0ad` |
| `pirate-bomb-6-enemy-whale.aseprite` | `Aseprite Files/6-Enemy-Whale.aseprite` | 42,927 | `9604c863044d6a2cfd2e2e1947b7b239a6744724a85f54860640b19e028685f1` |
| `pirate-bomb-7-objects.aseprite` | `Aseprite Files/7-Objects.aseprite` | 51,888 | `d6ca6780abfd33e250a4b160aa16ea251ee1fd171f6c0a975d466d029be1843f` |
| `pirate-bomb-8-tile-sets.aseprite` | `Aseprite Files/8-Tile-Sets.aseprite` | 15,041 | `8c3fffb9d08ed1ee48c4dce825bd3226a5858e9e9c9b734700aba93069a4a94c` |
| `pixel-art-key-blue.aseprite` | `key-blue.aseprite` | 1,647 | `a6553b002846340f795c6c46ee20b9c2886fc2072538bde263acda2082a0b1c3` |
| `pixel-art-key-white.aseprite` | `key-white.aseprite` | 1,647 | `ddb9e0ca5b8344eba2b0bad7acb8f1a9cc3fe8f0c742efc0c14667f96468f72f` |

The reader's frames for all ten files were compared with the PNG frames Aseprite exported in the same packs (BUILD-2, Dec 20, 2026): 796 of 796 equal, pixel for pixel (`build/harness/aseprite-import/cc0-crosscheck.txt` in the project folder). The PNGs are not kept here.
