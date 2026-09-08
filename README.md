# SRPD_du_pauvre (Steam Rich Presence for Discord)

Ptite app pour récupérer le rich presence de Steam pour didi !

A small script that display Steam's rich presence inside Discord's activity module !

Still under works but functions ok :) 

<img width="993" height="1396" alt="image" src="https://github.com/user-attachments/assets/02fa9cef-6abc-4f24-b4cb-443286ada96b" />


## Main features :

A web applet to link anything displayed from your Steam rich presence directly on your Discord activity page, without any Discord app required ! 

<img width="402" height="192" alt="image" src="https://github.com/user-attachments/assets/e44eb501-2792-4a4b-b123-2d91e3c9faf1" />

<br> </br>

Uses steam's Devtool to locally open a 127.0.0.x applet web page with an interactive UI, allowing you to stop/launch the script anytime or toggle on/off display of achievements or hours played.


- Gui applet with an option panel :

<img width="696" height="607" alt="image" src="https://github.com/user-attachments/assets/a7c10b08-8e34-4ff4-8598-1c3468f0ebe4" />

<br> </br>

- A fake retro PC screen to display your currently playing game cover art+link to steam db : 

<img width="2214" height="490" alt="image" src="https://github.com/user-attachments/assets/027a3e72-34ba-4646-9bd3-cd82a174d86a" />

<br> </br>

- A preview for what's gonna be displayed on your discord activity : 

<img width="843" height="174" alt="image" src="https://github.com/user-attachments/assets/2815d1ab-8e1a-4b20-98f5-2fad5dc581e3" />

<br> </br>

- Detects if anything goes wrong, is missing ( like wrong Id, missing dependencies, steam not launched, discord not connected .. ) 

:<img width="901" height="139" alt="image" src="https://github.com/user-attachments/assets/9a215592-9f6c-46c5-9155-86575f3c8516" />

<br> </br>

- A journal log : 

<img width="888" height="336" alt="image" src="https://github.com/user-attachments/assets/8f0ff266-806b-4f0d-9b7d-893f1f8499a1" />

<br> </br>

- A cosmetic save detection module with flag reconstruction and species detection ONLY FOR STELLARIS FOR NOW ( maybe it works with other paradox games but I haven't tested it ) :

<img width="910" height="249" alt="image" src="https://github.com/user-attachments/assets/ce36e09e-b51e-49ad-bc5c-ac6fdc40c826" />

<br> </br>

Can display : Game name, game's cover art, Steam rich presence, total game time played and number of achievements. ( you can also write any text inside of the game's name using the " changer " button : 

<img width="99" height="39" alt="image" src="https://github.com/user-attachments/assets/bcf762a1-1679-477b-9486-0c13a6c41222" />

No need to manually write anything : your Discord ID, Steam ID, game ID, Game cover art and SteamDb links are automatically fetched and displayed inside the GUI then in your Discord activity tab.

| source | What discord normally shows |
|---|---|
| API web Steam (`GetPlayerSummaries`) | `gameextrainfo` et `gameid`. **that's it* |
| public profile page | « Currently In-Game: Stellaris ». Nothing more |
| SDK Steamworks (`GetFriendRichPresence`) | Reserved to friends in same game = a third app can't be recognized as game |
| **client Steam** | ✅ Complete translated line |

Steam's client is a web app. By using DevTool's protocol we can read its data inside : `friendStore.m_FriendsUIFriendStore.m_self`;
meaning we can easily read what's displayed there without even having to keep steam's friends tab open.

----------------

## Requirements : 

- Latest Node.js version 18 or later. ([nodejs.org](https://nodejs.org), version LTS).

## Installation

- Double-clic on **`Lancer SRPD_du_pauvre.bat`** : It will detect if your node.js is up to date, install dependencies and open its own GUI window.

## Utilisation

1. Open Steam.

2. Inside the GUI, clic on **⟳ relancer Steam** : 

<img width="205" height="55" alt="image" src="https://github.com/user-attachments/assets/8b17c9ec-4ecd-45e2-9170-972c8bbca43f" />

It will close/reopen with the option `-cef-enable-debugging` which opens a Steam Devtool port. (Nothing is modified inside your steam settings.)
⚠️ The button won't work if you have a Steam game already running ! Close/save it before launching the script.
   
3. Clic on **Démarrer** : 

<img width="213" height="58" alt="image" src="https://github.com/user-attachments/assets/f91d255e-f63e-4ab2-b8f5-56abae76b86c" />

That's it ! No account, no keys, no discord app to be created. 

If you want to never use **relancer Steam** again so the 'detection mode' will always stay ON when launching Steam, you can add `-cef-enable-debugging` as an argument inside your steam shortcut. Not necessary at all !

### Optional settings

Steam's key API (`steamcommunity.com/dev/apikey`) and SteamID64 only serve for **hours played and achievemements**.
Without them everything still works without issue, but those two options need them.

## Displayed name : « Playing … »

Discord always shows a **Discord application name**, never the text corresponding to the game's name itself : That's what prevent it to pretend being a legit game but SRPD searches for the displayed name and borrows it : for e.g « Playing at Stellaris » will write itself alone and automatically.

Discord also publishes the list of name it can recognize : **19 192 Steam games**, each one with its official name. 

The button **changer** exists to correct the displayed name on your discord activity tab, allowing you to display very niche game or write any text possible.

## App console 

| action | effect |
|---|---|
| Close the window | **nothing** = bridges continue to turn in background|
| Relaunch shortcut | Reopens the GUI applet without killing bridge |
| **🗕 réduire** | Puts console + GUI in taskbar without killing bridge |
| **⏻ quitter**, ou fermer la console | Kills all |

### The dragon

The little dragon on the retro screen is your guide : he **says** the line written above him, opening and closing his mouth while it's displayed !

Two buttons on the screen turn things off if you'd rather have it quiet : **DRAGON ON/OFF** and **PLUIE ON/OFF** for the matrix rain. Both remember your choice.

## Current save game (only for Stellaris for now !)

When a game savefile can be read, a card will appear under 'Etat' inside the applet's GUI, showing you what Steam's rich presence doesn't. 
e.g for Stellaris: empire name, in-game date, fleet, planets, DLCs, and the **flag rebuilt** from the game's own masks (it exists nowhere as an image).

This part doesn't generalise: every publisher invents its own save format. Adding a game means writing one function in `stellaris.js` and listing it in the `LECTEURS` registry — without touching the bridge. Everything else (the line, cover art, playtime, achievements, Discord application, install folder) works with **any** Steam game.

⚠️ Since Stellaris 4.4, an **autosave** doesn't carry the flag, the portrait or the counters anymore, only the date. SRPD keeps the date from the newest save and takes everything else from your last complete one, so you don't lose your flag while playing !

### Species portraits (optional)

Stellaris portraits are **3D models** : unlike the flag, there is no flat image of them anywhere inside the game, so SRPD can't rebuild one.

If you want your species' face inside the save card, grab **`portraits-stellaris.zip`** from the [Releases](../../releases) and unzip it into a `portraits/` folder, right next to `pont.js`. That's all ! Without it everything still works, the card simply won't show a portrait.

The key written inside your savefile (`aqu1`, `pla11`, `mam6` …) doesn't match the image names at all, so SRPD reads the game's own portrait definitions to figure out which one you're playing.

### Species badge on Discord (optional)

Discord only displays images it can fetch from a **public address** : a portrait served from your own machine can never show up on your activity card, no matter what.

If you want the little round species badge in the corner of the cover art, set `portraitsUrl` inside `config.json` :

```json
"portraitsUrl": "https://raw.githubusercontent.com/ElliothDracke/SRPD_du_pauvre/main/pastilles/"
```

Leave it empty and there's just no badge, nothing breaks.

## What it costs

- one read every 10 s, against a **single** target once it's found;
- a write to Discord **only when what goes out has changed**;
- Discord caps `setActivity` at one update every 15 s anyway.

Measured: **74 MB** of memory and **0.6 s of CPU for 800 requests**. 
Across those 800 requests, handle count goes from 304 to 306 and thread count doesn't move — nothing accumulates.

## Security

The interface listens on `127.0.0.1` only, on an unlikely port, and requires a **random token regenerated at every launch**. 

Without it, every call is refused (403). A web page open elsewhere in your browser cannot drive the bridge.

`config.json` holds your Steam API key, if you set one. 
It's in `.gitignore`, is never sent back to the interface (which only ever displays `(enregistrée)`), and **must not be copied** if you hand the folder to someone else, it's yours !!

## License

Do whatever you want with it :)
