# Changelog (English)

English translation of `CHANGELOG.md`, which remains the source. This file feeds the
English release notes page (`npm run build:notes` → `site/en/release-notes/`).
Add each new version here at the same time as in `CHANGELOG.md`, with the same
`## X.Y.Z` heading. UI labels quoted in a note must match the English app.

## 0.35.2
- **The Instant Gaming button leads to the game's page.** On a Store page, “View on Instant Gaming” opens the game's own page, in its PC version, instead of the search. If the game isn't found there, the button opens the search, as before.
- **A button you can see.** It was at the very bottom of the price column; it's now right below the comparison, in its own box, still with no price.
- **Where the prices come from, right in the title.** The comparison on a Store page is now titled “Prices compared with IsThereAnyDeal”.

## 0.35.1
- **All prices come from IsThereAnyDeal.** The Store and the wishlist now only compare the prices provided by IsThereAnyDeal (Steam, GOG, Epic, Humble, Fanatical and many more). Instant Gaming prices are no longer shown; a separate “Search on Instant Gaming” button opens their site on the game, with no price.
- **A shared link opens without an account.** A game link copied with “Share” now opens its page on the web version right away, without signing in. You still need an account for the wishlist.
- **The web version keeps bots out.** Before you come in without an account, a Cloudflare check makes sure you're not a robot. Most of the time, there's nothing to do.
- **Add-ons no longer load in a loop.** When a game's DLCs failed to load, Torii kept asking for them again. It now stops, and a “Retry” button asks again.

## 0.35.0
- **Prices hardly ever go missing.** Torii now asks for the prices of your whole wishlist in two requests instead of one per game, and what one player has just looked up also serves the others. The “The price comparator isn't responding right now” message should become rare.
- **The last known prices instead of an empty page.** If the price comparator still doesn't respond, the Store and the wishlist show the last prices recorded, with their time, and update on their own as soon as it's back. No deal alert is ever sent for one of these prices.
- **Store pages open faster**: two to four times faster for a game you had never opened.
- **Share a game from the Store.** The “Share” button on a Store page now copies a link to that game on the web version of Torii, with its compared prices. Your friend signs in or creates a free account, and the page opens.
- **Where the prices come from.** The Store and the wishlist credit IsThereAnyDeal, the service that compares them.

## 0.34.0
- **The Store's “Game Pass” page.** A “Game Pass” button, next to the wishlist, opens the whole PC Game Pass catalog: recent additions, games leaving soon, the most popular ones, then the full list. You can search for a game or a studio, sort it from A to Z or by recent additions, and hide the games you already have. Clicking a cover opens the game's page and its prices.
- **Install with Game Pass.** On this page and on a game's Store page, a button opens the game in the Xbox app, where you can install it. If the Xbox app has already installed it, the button becomes “Play”. Torii doesn't know whether you're subscribed: without a subscription, you'll have to pay for the game.
- **Game Pass plans found more often.** Special editions (“Skyrim Special Edition”, “New Vegas Ultimate Edition”…) are now recognized as the same game.

## 0.33.1
- **Some Game Pass games went unnoticed.** Avowed, Resident Evil Village, Minecraft and a few others didn't get their “Game Pass” band, because Microsoft's catalog lists them under another edition. Torii now also checks their Microsoft Store page, and recognizes them.

## 0.33.0
- **Your installed Xbox and Game Pass games.** A game installed from the Xbox app or the Microsoft Store shows up in your library as soon as it's installed, whatever the drive or folder, with no account to connect. Torii launches it, remembers your last session, and opens its page in the Xbox app to uninstall it.
- **Your Xbox account.** Connect your Microsoft account in Settings › Accounts & launchers: the Xbox and Game Pass PC games you've already launched come in with their playtime and last session, installed or not. You sign in on Microsoft's official page, and Torii never sees your password.
- **Bought or Game Pass?** Microsoft doesn't say. So Xbox games get their own view, next to “Family”, and don't count in “My games”. If you bought one, turn on “Bought on Xbox” on its page: it joins your games, and your friends can see it if you share your library. A “Game Pass” band marks the ones in today's PC catalog.
- **You can create your Torii account on the web version too.** On app.torii-app.fr, an email address is all it takes to open the Store and your wishlist, even without a PC. You can also delete your account there.
- **The sign-in email speaks your language.** The code arrives in English when Torii is in English.
- **Your Torii account is better protected.** The number of codes requested and accounts created from the same internet connection is limited each day, and the most common disposable email addresses can no longer be used to create one.

## 0.32.0
- **The release calendar.** A “Release calendar” button on the Wishlist page lays out your wishlist on a timeline by release date: released games on the left, “Today” in the middle, and upcoming games on the right, month by month. A game announced for a quarter or a year gets its own column, and a game without an announced date goes into “Unknown date”.
- **Game Pass in the Store.** A green “Game Pass” band at the top of the covers marks the games included with Game Pass, in the Store and in your wishlist. Their product page lists the plans that include them (Essential, Premium, Ultimate, PC Game Pass), and the date they leave Game Pass when it's announced.
- **The wishlist on your phone**, on the web version: the header fits on two lines instead of overflowing, and games are shown in two columns.
- **An empty Store leaves a trace.** When the price comparison service doesn't answer, the diagnostic log now says why.

## 0.31.1
- **Upcoming games in the Store.** Search left them out because they had no price, and their product page had no wishlist button, so there was no way to add them. They now show up with their announced release date (“Expected: 2027”, “Coming soon”…) instead of a price, and the product page keeps “Add to wishlist”.

## 0.31.0
- **Your Steam games are back for good.** Steam changed another of its pages in early December: your library went back to “App 2567870”, without your family's games or your playtime, and your friends' games stopped updating. Torii no longer depends on that page. Nothing to do on your side: no need to reconnect Steam.
- **A clean uninstall.** When you uninstall Torii, a question offers to also erase your data from this PC (connected launcher accounts, settings, favorites, caches). The uninstaller now speaks French too, and nothing is erased during an update.
- **A single installer.** Torii is no longer published as an .msi, whose uninstaller left everything behind. If you installed it with the .msi, the update switches to the regular installer and removes the old version (Windows may ask for your permission).
- **Your wishlist on the web version.** It follows your Torii account: a heart added on your phone shows up on your PC, and Torii adds it to your Steam wishlist too the next time you open it. The web version also shows your Steam wishlist, as Torii last read it on your PC.
- **Your games outside launchers no longer disappear.** A game you added yourself or that Torii found stays in your library when you uninstall it, as “Not installed”, like a Steam game. “Locate game…” gives it its executable back, and it becomes installed again on its own when you reinstall it in the same place. The menu offers “Mark as uninstalled”, and “Not a game, forget it” for what isn't one.
- **Add a game you haven't installed.** In “Add a game”, the executable is now optional: a game you own without having it on this PC is added as “Not installed”.
- **Bring back a game forgotten by mistake.** Settings (Hidden games) lists the games you told Torii to forget, with a button to bring them back to your library, even uninstalled.
- **Your games outside launchers follow your Torii account.** After reinstalling Windows or on another PC, sign in: they come back with their details, as “Not installed”. “Locate game…” gives them back their executable. For safety, what launches a game (its path, its arguments) never leaves your PC.
- **One display name a month.** Your display name can be changed once every 30 days (the first change is free), and it's unique: two players can no longer share one. It uses letters, digits, spaces and - _ . ': no more emoji, invisible characters or reversed text, and names posing as the Torii team are refused, as are insults. Display names already chosen stay as they are.
- **Your Torii account, better protected.** After 10 wrong sign-in codes in a day, your address gets no more codes until the next day. An account can't send more than 20 friend requests a day, and the service protects itself from accounts flooding it with requests.
- **Know when someone wants to be your friend.** A “Name wants to be your friend” banner shows at the top right of the screen, and clicking it opens the Friends page; a request that arrived while Torii was closed is announced the next time it starts. The Contacts tab shows how many requests are waiting. The banner can be turned off in Settings › Torii network.
- **Accept, decline or block.** Declining the same person three times stops them from asking again for 10 days. Blocking (from a request, or from a friend's profile) ends the friendship: they can no longer invite you or see your profile, and they aren't told. Your blocked accounts are listed in Settings › Torii network, where you can unblock them.
- **An installer in Torii's colors**, with its logo instead of the default one. Torii now keeps its data under its own name: it moves over by itself the first time Torii starts, without signing you out.
- **The Store's featured banner no longer jumps.** Its height stays the same from one game to the next: a long title fits on two lines, tags and price on one.

## 0.30.1
- **Your Steam games are back, with their names.** Steam changed one of its pages in late November: your Steam library could vanish, then come back as “App 2567870” instead of the real titles. Torii now reads your library another way, and gets it back on its own in most cases.
- **If Steam games are still missing**, disconnect and reconnect your Steam account in Settings › Accounts & launchers: sign-in has been fixed too, and keeps your session for months.
- **No more green dot next to “Playing”.** While you play, the “Playing” pill opens the status menu: one click to go invisible, or to open the game's page. When you're invisible, it turns grey.

## 0.30.0
- **The Wishlist moves into the Store.** It no longer has its own tab: a “Wishlist” button opens it from the Store header, and its page has a back button. Ctrl+3 now opens Contacts.
- **A game's categories on its page.** Below the title, its categories (Co-op, Survival, Open World…); click one to see your games in the same category.
- **Contacts**: when a friend is playing a game you don't own, their card offers “View in store” to compare prices.
- **Sort your library on the web**: Recently played, A → Z or Playtime, just like in the app. Games that tie are sorted alphabetically, on the web and on your PC.
- **The same search box everywhere**: the Wishlist, games in common and a friend's library get the top bar's design, with its magnifying glass and its clear button.
- **A single green dot at the top left while you play**, instead of two side by side.
- **“View in store” lands right**, even when the Store hasn't been opened yet: the game search is no longer replaced by the home page.

## 0.29.0
- **A new way to get around.** The left menu makes way for tabs at the top of the window: Library, Store, Wishlist and Contacts. Your games get the full width, and the top bar turns to frosted glass when the page scrolls under it.
- **Torii has its own title bar.** Minimize, maximize and close stay where you expect them, but blend into the app. Drag the top bar to move the window, and double-click it to maximize.
- **Your status at a glance.** At the top left, Torii shows the game you're playing and for how long (click to open its page), otherwise what your friends see of you: one click to go online, show your game or turn invisible.
- **Simpler filters.** Views fit on one line, platform and sorting move into menus, and “Installed only” works with every view, Favorites included.
- **Contacts brings your friends and your games in common together** on a single page: who's playing right now, the games you share, your friends list and your friend code. Adding a friend happens in its own window.
- **Switching tabs is instant.** A screen you already visited comes back just as you left it, without reloading, even with a large library.
- **Store**: “Your wishlist on sale” becomes a shelf like the others, below “Deals right now”, and the games you follow keep their cover everywhere. The home page is cleaner, and sorting moves into menus.
- **Wallpaper Engine no longer shows up as a game in progress**, for you or your friends. Software listed among Steam games is recognized and left out.
- **Covers are the same size in every view**: a view with few games no longer shrinks them.
- **Game pages**: “About” comes before the news, and the right column no longer slides under the top bar.
- **Clearer Settings**, with short explanations of what each setting changes for you.

## 0.28.0
- **Add a game starting from its file.** Drop the game's executable or shortcut into “Add a game”, or choose it: Torii reads the title, the folder and the launch options from it, then offers its sheet (cover, description, screenshots) to pick from the games with that name.
- **Games already on your PC, ready to check.** Tell Torii where you keep your games: it finds the ones no launcher knows about, along with those Windows has already seen running, and you add the ones you want in one go. “Ignore” stops suggesting them.
- **Launch options** for a game added by hand (`-windowed`, an emulator's ROM…), in the advanced options.
- **A desktop shortcut becomes the real game.** Torii reads its target and tracks your sessions in the game's folder, no longer on the desktop. Games already added through a shortcut are fixed on first launch.
- **No more silent failed additions.** A missing file or a game already in your library is reported, two games with the same title no longer overwrite each other, and editing a game keeps its cover.
- **A newly added game is tracked right away**: its first session counts in “Recently played” and for your friends, without waiting for the next refresh.
- **Games detected outside launchers keep their real name.** Torii no longer names them after a DLC or a similar game, and fixes the ones it had.

## 0.27.0
- **A welcome on first launch.** A short setup helps you pick your language and region, connect your launchers and create your Torii account if you want one, then a quick tour shows you where everything is. You can skip it all in one click, and see it again in Settings → General.
- **Torii on your phone.** With a Torii account, find the Store and your library from any browser, at app.torii-app.fr. The site installs on your home screen, and every game has its page. To see your games there, turn on sync in Settings → Torii network.
- **Your playtime on your other devices, if you want.** A new option in Settings → Torii network, off by default, shows it on the web along with your last session. Your friends never see them, and turning it off deletes them from the server.
- **Your hidden resellers follow you.** With a Torii account, the list is the same on your PC, on the web and on your phone.
- **A loading indicator on a game's page**, while its information arrives.
- **Store**: in a narrow window, the search moves below the title instead of shrinking to a few letters.

## 0.26.0
- **Your library updates itself.** A game you install, uninstall or finish downloading shows up or changes state within seconds, without pressing F5. A game you buy arrives when you come back to Torii, when you close a web page opened in Torii, or at the latest half an hour later.
- **A Steam game that is still downloading is no longer marked as installed**: its button stays on “Install” until the download finishes, instead of offering to play from the first byte.
- **Demos in the Store.** The page of a game with a free demo on Steam shows it at the top of the purchase column, even before the game is on sale: “Download the demo” opens Steam to install it, then the button becomes “Play the demo”. Covers, rankings and the featured banner show “Free demo”.
- **A demo's page leads to the full game**: in your library, “Demo of … · View the full game” opens its Store page, or its card if you already own it.
- **The Steam rating on Store covers**, at the top left: the share of positive reviews, with the overall verdict on hover. It makes way for “In your library” on games you already own.
- **Your library is no longer sent again to your Torii friends when nothing changed.** With the same game on several launchers, Torii often thought it had changed and sent it again at every launch.

## 0.25.0
- **Categories that really say what you play.** The library filter now uses the tags players put on Steam: Roguelike, Survival, Co-op, Open World, Metroidvania… Hundreds of categories instead of about fifteen, including for your Epic, GOG, Ubisoft or EA games, and even for games that aren't on Steam.
- **Several categories at once.** Check “Co-op” and “Survival” to keep only the games that have both. The menu can be searched from the keyboard, and each category shows how many games would remain: no more landing on an empty grid by chance.
- **Browse the Store by category.** A “Categories” button next to the search opens the whole catalogue: games that have every checked category, sorted by top sellers, top rated or popular new releases, each with its best offer across stores.
- **Tags on game pages are clickable**: on a Store game page, “Survival” shows every survival game. The “Browse by genre” row gets a “See all” link. Going back returns to the game page, then to the categories you had before.
- **Share a game.** A button on a game's page copies a link to send to a friend: its Steam page, otherwise Epic, GOG or its official website.
- **Share a page.** The bar of web pages opened in Torii gets “Copy page link”, which never copies a sign-in code to your accounts.
- **On first launch**, Torii fills in what it knows about your games in the background to sort them into categories. Nothing disappears meanwhile, and this lookup is much faster than before: a few minutes for a thousand games, instead of a quarter of an hour.
- **Store**: the discount on a game you already own is no longer hidden by the “In your library” badge.

## 0.24.0
- **Back and forward, everywhere.** The mouse back and forward buttons, Alt+← and Alt+→, or the new arrows at the top left: you move around Torii like in a browser. From a similar game, going back now returns to the first game you opened, right where you were, instead of the Store front page. The back button on a game page says where it leads.
- **Keyboard shortcuts**: Ctrl+F to jump to search, Ctrl+1 to 4 for the Library, Store, Wishlist and Friends, Ctrl+N to add a game, F5 to sync again (it no longer reloads the whole app), Ctrl+, for settings. F1 or ? lists them all in Settings > Keyboard shortcuts.
- **Web pages open inside Torii**: a game's Steam page, news, your friends' Steam profiles, Metacritic and OpenCritic scores, official websites, and even resellers' purchase pages. A Torii bar always shows which site you're on, with “Open in browser” one click away.
- **Steam and Epic are already signed in to your account there**: no need to sign in again to buy.
- **The sidebar stays visible** when you open a game's page, from your library or from the Store: the page opens to its right. The Play button moves level with the stats row.
- **Esc only closes what's on top**: it used to close the Store page and the game page under it at once. And a page or the settings you closed no longer reopen on the next back.

## 0.23.0
- **A completely redesigned page for each game in your library.** Under the title, how you play it: playtime, last session, disk space and achievement progress. Right below, the Steam and Metacritic scores and the age rating. Then come the friends who also own the game, real trailers with sound and every screenshot, the publisher's latest announcements, the additional content, the full description and an “At a glance” section (game modes, controller, your language).
- **Achievements that say more**: your rarest achievements, with the share of players who have them, the next ones to go for (the easiest among those you're missing, with your progress), and the full list sorted by rarity. Hidden achievements stay hidden.
- **Steam achievements show up again.** Steam rebuilt its achievements page and Torii could no longer read it: they had vanished from game pages.
- **The additional content you already own is marked** and moves to the top of the list; the rest shows its best price.
- **A game bought elsewhere also gets what Steam knows about it**, when Torii is sure it's the same game: Control on Epic gets scores, trailers, screenshots and announcements. Otherwise the page sticks to what the launcher and IGDB know, with no empty boxes.
- **Every piece of additional content**, on the Store page as on your library page, five per page. The Store stopped at the first twelve.
- **A more compact player**: the video no longer fills the screen, and the thumbnails sit beside it.
- **“View in store” opens the right game.** The button opened the first search result: Icarus gave Guns of Icarus Online. Torii now goes through the game's Steam ID, or its exact title.
- **More Instant Gaming prices.** When the price comparator names a game differently from Instant Gaming (Dying Light: The Beast, Crimson Desert…), Torii finds it under its Steam name.

## 0.22.0
- **A redesigned Store, Steam-style.** At the top, a featured carousel of big, well-reviewed games on sale. Then come the deals right now, charts (top sellers, popular new releases, most anticipated), games free to keep before the deadline, genre shelves and popular free-to-play games. The grid of all deals stays at the bottom, with a “Load more” button.
- **The charts are your country's**, and each game shows its best offer across every store, minus the sellers you've hidden.
- **The Store knows what you already have.** A game from your library gets an “In your library” badge (or “Family Sharing”) and is never featured. The genres you play most come first, and your wishlist games on sale show at the top of the page.
- **A much richer game page**: Steam, Metacritic and OpenCritic scores, age rating, every screenshot, the full description, an “At a glance” section (game modes, controller, your language with voice or subtitles, players, accessibility), additional content, system requirements and similar games.
- **Real trailers, with sound**, in a player that matches Torii. It works from the keyboard too: Space to play/pause, arrows to seek and set the volume, M for sound, F for full screen.
- **“Good time to buy?”** compares the best price with the lowest of the last 3 months, of the year and of all time. Each offer also says how it activates (“DRM-free”, “Activates on: GOG”…), how long it runs and whether it needs a promo code.
- **No more Baldur's Gate 3 page instead of the game you clicked.** When the price comparator didn't answer, Torii showed its demo data. It now says so, with a “Retry” button, and gives the comparator a minute to breathe instead of insisting. The wishlist no longer shows made-up games either.
- **Torii starts without asking the Store for anything**: the storefront only loads when you open the Store.

## 0.21.3
- **Your installed Epic games are back with Epic's new launcher.** Epic is previewing a new version of its launcher, which replaces the old one when you install it. Torii couldn't find the games it manages: they showed as not installed, or vanished if your Epic account wasn't connected. Torii now reads both versions of the launcher, and “Play”, “Install” and “Uninstall” work with the new one just as with the old one.
- **What the new launcher doesn't record, Torii finds.** Each game's size is measured on disk. Its name comes from your Epic account: without a connected account, a game installed with the new launcher shows its folder name.
- **A new logo for GOG**: a ring with a magenta-to-purple gradient.

## 0.21.2
- **Recent Steam games get their cover and banner back.** Steam now stores images for new games at an address Torii couldn't guess: Aniimo, for example, showed a plain gradient. Torii now asks Steam for the right address. And if an image fails to load, IGDB's takes over before the gradient.
- **Game pages now refresh.** A description fetched once was kept forever: a game opened on its release day kept an empty page, and text translated since stayed in English. Pages are now fetched again after a month, the next day when they're empty, and a game that couldn't be found is searched for again after a week.
- **A “Refresh details” button**, in the ⚙ menu of a game's page, fetches everything again right away. That menu now also shows for games that aren't installed.
- **More translated descriptions for games outside Steam and GOG.** Epic games are described by the Epic catalog when your Epic account is connected (Control, Fortnite, Disco Elysium…). Battle.net games also sold on Steam (Overwatch, Diablo IV, Sea of Thieves…) use their Steam page. A game you own on two launchers, like Rainbow Six Siege on Ubisoft and Steam, goes through its Steam copy. Valorant stays in English: no source describes it in French.
- **Empty pages for some big games fill in.** When Steam has merged a game's editions, it answers under a different number than the one requested, and Torii didn't recognise the answer. Overwatch, Diablo IV and Call of Duty were among them.

## 0.21.1
- **The language you pick sticks after a restart.** Switching to French or to “Follow Windows”, then clicking “Restart now”, could bring Torii back in English: on startup, it sometimes read a setting from before the change. Your choice is now kept somewhere that can't fall behind. If it happened to you, pick your language one last time: it will stay.
- **“Follow Windows” gives a French Windows euros.** When Windows reported the language without the country, Torii fell back to US prices. It now goes by the language's country.

## 0.21.0
- **Torii speaks English.** The whole interface is translated, down to error messages, the menu of the icon next to the clock and the banner telling you a friend is playing. Pick the language in Settings → General: Français, English, or follow Windows.
- **If you were already using Torii, nothing changes for you**: it stays in French, with French prices. Only new installations start in English — the language the most people can read.
- **Game descriptions and genres follow the language you pick.** Torii asks Steam and GOG for them again in that language, and keeps what it already got in the other one: switching back downloads nothing. Game pages already on screen change on restart, and a button offers to do it right away.
- **A region, separate from the language.** It decides the prices in the Store and your wishlist: you can read Torii in English with prices in euros. Sixty-one countries are available, with the amounts and currency the price comparison actually uses for each — Switzerland and Sweden are in euros, Mexico in dollars. An unknown country falls back to US prices.
- **Every price shows in its own currency, its own way**: “44,99 €”, “$44.99”, “¥8,499” — the yen has no cents.
- **Instant Gaming only shows up when the other prices are in euros.** This seller only sells in euros: next to prices in dollars or pounds, its row wouldn't compare to anything. The comparison says so, instead of suggesting an offer is missing.
- **Price alerts no longer go haywire when you change region.** Switching currencies would have compared euros to dollars and announced fake price drops: tracking starts over, silently.
- **Game pages that were missing may come back.** Descriptions are now requested from Steam's widest catalog, no longer your country's, where some games are hidden.

## 0.20.3
- **Overwatch 2 gets its page back: cover, description, screenshots and genre.** The previous two versions had each ruled out a wrong answer without managing to find the right one. The reason: the database only knows this game as “Overwatch”, and its search never brings up that entry when asked for “Overwatch 2” — it only returns add-ons. Torii now explicitly asks for a game's other names, instead of hoping to come across them. Games left without a page for this reason catch up on their own the next time Torii starts.

## 0.20.2
- **No more pattern over covers.** The previous version had toned these white lines back down to their original subtlety; they were still visible to anyone who had noticed them. They're simply gone: a cover is a finished image, it doesn't need retouching.
- **Game pages that showed a DLC are finally fixed.** 0.20.1 did fix the search, but the wrong answer stayed stored on your disk — so Overwatch 2 kept showing the description of a coin bundle. Pages guessed from the title are now fetched again; Steam and GOG ones, which can't pick the wrong game, are kept as they are.

## 0.20.1
- **Covers are sharp again.** A white diagonal pattern had settled over every thumbnail in the library — a texture effect meant to stay invisible that, after an optimization, had started to show. It's imperceptible again, without losing the smoothness gained.
- **The featured game finally has its banner.** A game you had never opened showed on a plain gradient, while its page did show its image. Both now fetch the same thing.
- **Games that couldn't be found under their commercial name are recognized.** Overwatch 2 is the example: the database only knows this game as “Overwatch”, with “Overwatch 2” as an alternative name — so it stayed without a cover or description, forever. Alternative names are now taken into account, and missing pages catch up on their own the next time Torii starts.
- **A game page can no longer show a DLC's content.** For games from a launcher without its own catalog, Torii guessed the page by searching the title on the Steam Store — and could land on a coin bundle or a battle pass, taking its description, image and year. Overwatch 2 was the example. Expansions, bundles and add-on content are now ruled out, and the search looks for the exact name everywhere before settling for a close one.
- **A detected game can no longer take a DLC's name.** Same kind of problem in the automatic recognition of games from no launcher: “Overwatch 2: Invasion Bundle” looked enough like “Overwatch 2” to win.
- **Accents no longer break recognition.** “Hadès” and “Hades” were two different games for Torii, one letter apart.
- **On cards, hide and favorite have swapped places.** The star moves to the right: since it's the only one of the two buttons that stays visible when you're not hovering the card, it finally sits in the corner of the cover instead of being pushed away by an invisible button.

## 0.20.0
- **Game pages lost to a network drop come back.** When the connection failed at the wrong moment, Torii remembered “this game doesn't exist” instead of “I couldn't ask” — and never reopened the question: the game stayed without a description, genre or cover, permanently. This has been fixed for new games for a while, but pages already lost stayed lost. They're now looked up again, once, the next time Torii starts. Pages you already have aren't downloaded again: only the missing ones are.
- **A “Report a problem” button**, in Settings → About & maintenance. It opens a report already filled in with your Torii version and reminds you where to find the log. Until now, running into a bug and knowing where to report it were two different things.

## 0.19.0
- **A game bought and then launched from its launcher no longer shows up twice.** You buy a game on Steam and launch it right away: Torii hadn't seen it come in yet and filed it under “No launcher”. The next scan added the real Steam game next to it — the same game, twice, permanently. Torii now checks whether it's a freshly installed game before concluding, and duplicates already there disappear on their own at the next scan.
- **“Manual” and “No launcher” are now a single category.** Two sidebar entries for the same idea — a game no launcher provides — and two different labels on neighboring cards. There's only one now.
- **“In common” has left “Discover” to join your library**, under “Family”. It isn't about buying anything: this view compares your games with your friends'.
- **The Wishlist and “In common” finally have a search that works.** The one in the top bar filtered your library: on these two screens, which show something else, typing in it did nothing. Each one now has its own.
- **A cross to clear the top bar search in one click**, instead of selecting everything by hand.
- **You can see and sign out the devices connected to your Torii account** (Settings → Torii network). An open session used to be invisible: no way to know an old PC was still signed in, so no way to sign it out. A session unused for six months now ends on its own.
- **Torii can finally be used with the keyboard and is read out properly.** The app declared itself as English, which made a screen reader read the whole French interface with an English voice. Windows keep focus instead of letting Tab wander through the page behind them, and give it back to the original button when closing. Confirmation messages are announced. Input fields show they have focus again.
- **Light gray text is readable.** Dates, counters and subtitles fell below the recommended contrast threshold, in both themes. ⚠️ In the light theme, the accent color is a little deeper: white on top of it wasn't readable enough on action buttons.
- **Your friends still see you start a game, but Torii talks a lot less.** It sent its status every 30 seconds all the time, including at night when nobody is online. It now adapts its pace: 30 seconds as soon as someone is playing, a minute and a half when friends are around, five minutes when you're alone. In practice nothing changes, except that the service can hold five times as many people.
- **A game no longer loses its description for good because the network hiccuped.** A drop at the wrong moment was remembered as “this game doesn't exist”, and the game stayed without a description, genre or cover forever. Only a confirmed absence is remembered now.
- **Display fixes**: in Settings, the spacing between a setting's title and its explanation differed from one section to another, to the point where some descriptions touched their title.
- Under the hood, this is mostly groundwork for a wider release: the service that provides covers and descriptions can no longer be used by just anyone, the Torii network API is protected against abuse, and the app window enforces a strict security policy.

## 0.18.0
- **Every friend has their own page in Torii.** Clicking someone used to open their Steam page in your browser — a page that only knows about Steam, says nothing about their GOG or Epic games, and obviously has no “view their library” button. Everything Torii knows about a person now lives in one place: their avatar, what they're playing, which channel they're connected through, the games you have in common and a preview of their library.
- **Even Steam friends have a page**, and it's deliberately almost empty: it explains what Torii can't know about them, and offers your friend code to copy right there to fix that.
- **The friends list is lighter**: the “library” and “remove” buttons are gone from each row. Everything about a person happens on their page; the list just leads to it. Removing a friend now lives behind the gear on their profile, with a real confirmation — it's the only action in the app that can't be undone.
- **The Steam profile opens in a Torii window**, no longer in your browser: going outside to look for information you came looking for inside meant losing the app along the way.
- **Steam Family Sharing games no longer count as owned games.** A game borrowed from family showed up in “In common” as if your friend owned it: no way to tell who owned what, or whether you could play it together. “In common” now means what it says — you both own it. These games stay visible in your friend's library, where they're tagged “Steam family”.
- **In a friend's library, clicking a game you don't have finally opens something**: its price comparison, on top of the page. Until now the click did nothing at all — even though browsing someone's library is precisely about finding what you don't have.
- **No more star or crossed-out eye on other people's games.** These buttons act on YOUR library; offering them on someone else's covers suggested otherwise. Same for the right-click menu, which offered “Uninstall” on a friend's game.
- **Text is in French.** Descriptions and genres of Steam and GOG games, categories, and Instant Gaming links point to the French site. Descriptions of games that aren't on Steam or GOG stay in English: the database that provides them only exists in that language.
- **Display fixes**: filter buttons showed as raw Windows buttons in a friend's library, in “In common” and in the Wishlist; covers there took the width of their text instead of a uniform size; and a library preview now follows the cover size chosen in settings.

## 0.17.0
- **Your friends finally see what you own, not just what you play.** Your library can be stored on your Torii account: your friends browse it from the Friends view, with your Steam, GOG, Epic, Ubisoft and manually added games together in a single list. A filter shows what you have that they don't, or what you both have.
- **Two settings, not one.** *Sync* stores your library so you get it back on your other devices; *share* also lets your friends see it. One works without the other, and both are **off by default**: after this update, nothing leaves your PC until you ask for it. Everything turns off in one click, and turning it off deletes what was sent.
- **Your hidden games stay hidden.** They and games marked “don't share” are never sent, even with sharing on.
- **“In common” is no longer limited to Steam.** The view now cross-checks both sources: a friend who isn't on Steam can show up there, and a GOG, Epic or manually installed game can finally be “in common”. Each friend is counted only once.
- **The Friends view shows how each person is connected**: Steam, Torii, or both. A dimmed badge flags a friend on that side who isn't connected there right now — useful to know when Torii can't see what they're playing.
- Under the hood, these libraries are what the mobile app will rely on to know yours.

## 0.16.1
- **Minecraft is finally detected.** It runs in a Java virtual machine, which Torii set aside out of caution: the file path only mentions the engine, never the game. Torii now asks Windows for its name, which Windows knows. Same for other games launched through a shared engine.
- **A brand-new game is seen from its very first session.** Windows only adds a game to its list when it notices it, sometimes a few seconds after launch — Torii concluded too quickly and waited for the next session. It now gives an unknown game two minutes.
- **No more double notifications for your friends.** A freshly detected game is only announced once its real title is known, instead of going out under its temporary name and then being corrected — which counted as two launches.

## 0.16.0
- **Your friends finally see games that come from no launcher.** Genshin Impact, Dofus, a Game Pass game, a manually installed game: until now Torii didn't see them, so nobody knew you were playing them. They're now spotted on their own, added to your library under “No launcher”, with their real title and cover — and they count in “Recently played” like the rest.
- Torii doesn't guess at random: it relies on the list of games **Windows already keeps** for its Game Bar. So a browser or a word processor won't be announced to your friends. If a title still comes out wrong, fix it from the game's page, and “Remove from library” sets it aside for good.
- **New startup screen**: the gate builds itself — the pillars rise, the crossbeams open, the lintel settles.
- **Couch mode has been removed.** Nobody used it, and it dragged its own navigation, screens and settings along. Torii now has a single interface, and the “Startup mode” setting is gone from Settings.

## 0.15.0
- **Account creation redesigned**: everything happens in a single window — email address, code received by email, then display name. The display name is no longer a suggestion you could skip: your account is created with the one you choose, not with a name derived from your email address.
- **Nothing is created until you're done.** If you close Torii in the middle of signing up, no account is saved and your address stays free.
- **Delete your Torii account**, from Settings → Torii network. Display name, friend code and connections are removed from the server; your library and settings stay on your computer. You have to type your display name to confirm — it's permanent.
- **Remove a friend**: a trash icon appears when hovering each Torii friend in the Friends view, with a confirmation right there. Removal applies on both sides. Steam friends are managed from Steam.
- **A Steam account can no longer be linked to two Torii accounts.** It created duplicates for your friends — one of them an inert row — and let someone use another person's Steam avatar.
- Scrollbars in the app's colors, in both light and dark themes.
- Friends view: button aligned at the bottom of cards, and “right now” for everyone.

## 0.14.0
- **A friend starts a game, you see it**: a banner shows for a few seconds at the top right of the screen, above other windows, without ever stealing your keyboard. Can be turned off in Settings → Torii network. A game in exclusive fullscreen may hide it.
- **Diagnostic log**: Torii now writes what happens to it in a file (Settings → About → “Open log”). If the app closes on its own or a screen stays blank, this file says why. Three crashes hit by players had left no trace until now.
- **Your Steam account and your Torii account find each other on their own**: as soon as both are connected, your Steam ID is added to your Torii account and your Steam friends already on Torii can find you. It only happens once: if you turn this visibility off, it stays off.
- Friends view: the “Play” button is aligned at the bottom of each card, and every friend in a game shows “right now” — the duration was only known for some of them, which looked like missing information.

## 0.13.0
- **Friends view redesigned**: people who are playing come first, on cards showing the game large and for how long. Offline friends are collapsed, available ones fit on a single line.
- **“You have it too”**: when a friend is playing a game you own, their card tells you and offers to launch it — even if you don't have it on the same launcher. That's something Torii does that nobody else does.
- **Choose what your friends see**: game visible, online only, or invisible. In “online” mode, nobody knows what you're playing, even mid-game.
- **A display name**: chosen when signing up and editable in settings. Before, your name was derived from your email address without you asking for it.
- The account button at the top right now opens your Torii account settings instead of your Steam profile in the browser.
- **“Don't share this game”** is now also in the gear menu on a game's page, not just in the right-click menu.
- Windows' context menu (“Inspect”, “Save as”…) no longer opens in the app. It's still available in input fields, so you can paste.

## 0.12.2
- **Fix**: the “Visible to my Steam friends” button stopped responding once turned off. It's reliable again, both ways.
- **Fix**: unlinking your Steam account from Torii didn't work — the ID stayed stored on the server while the app showed otherwise.
- The button becomes clickable as soon as you connect Steam, without restarting Torii.

## 0.12.1
- **Major fix**: Torii closed on its own right after signing in to Steam (or GOG / Epic). The sign-in window, when closing, was mistaken for the main window and made the app quit. It affected every new installation.
- **Finding your Steam friends** finally works: the search existed on the server but no screen called it. It's now in Settings → Torii network, and you can add the people found directly.
- The “visible to my Steam friends” option is disabled, with an explanation, as long as no Steam account is connected — it had no effect in that case.
- **Torii now stays running in the background** when you close the window, to keep detecting your sessions. This can be turned off in Settings, and “Quit” stays available by right-clicking the icon next to the clock.

## 0.12.0
- **Torii network**: create an account and see what your friends are playing **whatever their launcher** — Steam, Epic, GOG, Riot, a manually added game… Something neither Steam nor Discord can do.
- **Passwordless sign-in**: you enter your address, you get a 6-digit code, and that's it. Nothing to remember, nothing to lose.
- **Adding a friend** uses a short code you give them directly. Nobody can find you by guessing your email address.
- **Sharing is off by default.** Until you turn it on, absolutely nothing about what you play leaves your PC. A “Visible / Invisible” badge lets you disappear in one click, and right-clicking a game is enough to never share it.
- **A single friends list**, fed by Steam and by Torii: the same person only appears once, with their Steam avatar and the game seen by Torii. Neither source replaces the other — Steam knows who's online even when Torii is closed, Torii sees games from every launcher.
- **No history** is kept: your status expires after 90 seconds and is never archived.

## 0.11.0
- **“Recently played” is finally right**: Torii spots sessions launched **from anywhere** — Steam, the desktop, a shortcut — not just those started from Torii. A game moves to the top of the list within seconds, dated from the actual time it started (not the moment Torii noticed it).
- **Lighter while you play**: session tracking now uses about 140 times less than before. In practice, it's invisible to in-game performance.
- A game already running when Torii starts is dated correctly, instead of jumping to the top every time the app opens.

## 0.10.0
- **Adding to the Steam wishlist fixed**: adding a game from the Store finally pushes it to your real Steam wishlist. The API Torii used had been retired by Valve and silently refused every addition; the confirmation message now says whether Steam followed.
- **Missing covers in the wishlist**: more than half of the games (new releases, unreleased games) have no cover on the Steam CDN and showed as a gradient. Torii now falls back to a backup cover.
- **Consistent display**: wishlist games use the same card as the library and the Store (same size, same overlaid title, same hover).
- **Hidden sellers respected everywhere**: a hidden seller was only left out on a game's page — it came back as the best price in the storefront, the search and the wishlist. Fixed.
- **Instant startup**: your library shows immediately at launch, without waiting for accounts to sync, then updates on its own.
- **Protected credentials**: sign-in tokens for your accounts (Steam, GOG, Epic) are now encrypted on disk by Windows. The conversion is automatic on first launch, and your accounts stay connected.
- **Add a game by hand, without typing a path**: “Browse…” opens Windows Explorer to pick the executable, the folder and the cover (an image from your disk works). The title and folder are guessed from the chosen file.
- **Edit a manually added game**: title, executable, folder and cover can be fixed afterwards, from its page or by right-clicking. Favorite and hidden status are kept.
- **Fix**: on a manually added game's page, the “Uninstall” button did nothing. It becomes “Remove from library” and works.
- **Back from the price comparison**: checking a library game's prices and then going back takes you to the game's page, instead of leaving you on the Store's storefront.
- **Display fix**: the library scrollbar stayed visible — and usable — behind a game's page or Settings.
- **Price alerts**: fixed tracking that could mix up several games added from the Store.

## 0.9.9
- **Universal wishlist**: add any game to your wishlist from the Store (♥ button on the page and on cards). If the game exists on Steam, it's also added to your Steam wishlist. A short message confirms it.
- **Price alerts**: they now track your whole wishlist (Steam + games added in Torii).
- **Instant Gaming**: out-of-stock offers are flagged (“Out of stock”) and are no longer offered as the best price.
- **Startup screen** while the library loads.
- **Notification area fixes**: no more “ghost” instance stuck in the tray, relaunching properly reopens the existing window, and startup no longer makes the window flicker.
- Removed the “Recent” category and the grid/list button (the default layout is set in Settings).

## 0.9.8
- **Fix**: when Torii keeps running in the background (“close to the notification area” option), relaunching it now brings the existing window to the front instead of opening a second instance that prevented it from opening.

## 0.9.7
- **Settings redesigned**: a real settings window with navigation by category (General, Hidden games, Hidden sellers, Accounts & launchers, About). Launcher connection management is built in.
- **Launch Torii when Windows starts** (option).
- **Notification area**: Torii can start minimized and/or minimize to the notification area when closed instead of quitting.
- **Come back when a game closes** (option): Torii minimizes during the session and reopens the game's page when you close it.
- **New settings**: startup mode (Desktop/Couch), default filter/sort/layout, library density, theme (light/dark/system), reduce motion.
- **About & maintenance**: version number, manual update check, button to clear the cache.
- **Store**: you can hide the sellers of your choice from the price comparison (list managed from Settings), and scroll arrows on the screenshot gallery.
- **Navigation**: the mouse “back” button goes back in the app.
- **Battle.net**: “Uninstall” now opens the client on the game's page instead of File Explorer.
- Removed the “Recent” category from the sidebar.

## 0.9.6
- **Battle.net**: “Play” and “Install” now work even when the Battle.net client is already open (before, nothing happened). “Play” launches the game directly.

## 0.9.5
- **Install a game from Torii**: for a game you own but haven't installed, the button becomes “Install” and starts the installation through the launcher (without counting it as a session played).
- **Fixed Epic launching/installing** of games that aren't installed (e.g. Just Cause 4).
- **Detection of installed EA games** (the EA app), for real “Play / Install” like other launchers.
- **Store**: a “Surprise me” button to show a random selection of games.
- **Game page**: arrows to scroll through the screenshot gallery.

## 0.9.4
- **Steam achievements on a game's page**: your real achievements (icon, description, unlock date) with actual progress and a collapsible preview.
- **Playing now**: the live number of players on Steam games, in the page's stats.
- **Real launcher logos**: Epic, Ubisoft, Battle.net and Riot now show their official logo.
- **Game page**: options button back to the right size, new “Open file location” shortcut, and the Play / Options menus no longer stay open at the same time.
- **Store**: a “Surprise me” button to pick a selection of games to discover.

## 0.9.3
- **Sidebar redesigned**: cleaner navigation, official launcher icons, and a much more readable selected item.
- **Friends** moved to the top bar, with a badge showing how many friends are online.
- New right-click **“Open file location”** on an installed game, to open its folder in File Explorer.
- Fix: some **uninstalled Epic games still showed as installed** (e.g. Palia) — they're now detected correctly.
- The **profile icon** at the top now shows your real Steam identity (name and avatar).
- Interface cleanup: the fake storage bar is gone; the button at the bottom of the sidebar now says **“Connect a launcher”** or **“Manage connections”** depending on your accounts.
- Fewer **antivirus false positives** (Windows Defender).

## 0.9.2
- New **Wishlist** section: your Steam wishlist with, for each game, the current best price, the discount and the all-time low — to spot at a glance what's on sale.
- Fixed the **Steam friends list** staying empty for accounts with a custom URL.
- Store: **navigation arrows** (and keyboard) in the screenshot viewer.
- New **“View in store”** button on a game's page, to compare its prices in one click.

## 0.9.1
- Fixed the **empty Steam friends list** for some users: the community session is now regenerated automatically (like the library), and signing in to Steam generates a clean cookie even when an old session from a previous version is present. If your friends list wasn't showing, reconnect your Steam account once.

## 0.9.0
- New **In common** section: find all the games you share with your Steam friends, with a multi-friend filter to see what you all own and play together.
- On every game page: **friends who also own the game** (clickable to their Steam profile) and, for Family Sharing games, the **number of copies available in the family**.
- Fixed **uninstalling Epic games**: Epic now opens directly on the right game.
- New, more recognizable icons for Riot, Ubisoft Connect and Battle.net.

## 0.8.0
- New **Store**: discover games to buy and compare prices across every PC store (Steam, GOG, Epic, Humble, Fanatical…) in euros, with the all-time low and a direct buy link. Search with instant suggestions. Instant Gaming prices are also shown on the product page.
- New **Friends** panel: find your Steam friends in one place, see who's online and what they're playing, with live refresh.

## 0.7.0
- Last session recorded when launching from Torii: games without stats (Riot, EA, Battle.net…) now show their last played date and move up in “Recently played”.

## 0.6.1
- Game page: fixed the stats panel going off-screen when there were screenshots, and a wider “About” area.

## 0.6.0
- Metadata enriched through IGDB for every game: description, screenshots, studio, year and backup cover — including games outside Steam (Fortnite, Valorant, Battle.net…) that had nothing until now.

## 0.5.0
- Genres through IGDB: the category filter now works for the whole library, including games outside Steam (Fortnite, Valorant, WoW…).

## 0.4.0
- Update banner redesigned (display fixed: full-width buttons, readable notes).
- Richer release notes (a real changelog per version).

## 0.3.0
- Category filter: filter games by genre, combinable with platforms and search.

## 0.2.0
- Context menu (right-click) on games: play, favorite, hide, uninstall.
- Add a game manually (title, executable, cover).
- Automatic app updates.
