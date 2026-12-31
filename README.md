# Word Jar

Note a new word, learn it, use it three times in real life.

Every word is a card. Type the word, tap the meaning that fits, then tap
"I used it" each time you use it in real life. Each use fills a third of the card.
On the third you write down what you said, and the card joins your collection.
Full cards fade after 7, 30 and 90 days until you pick their meaning from three choices.
Today shows the words you added or used today. Every other word is in Collection.
A word counts once a day. Two in one adds one more: say any two of your words in
one sentence, pick them from Today or Collection, and both fill.
The search row at the top looks through Today, your whole collection, or the words you can pair,
depending on the screen you are on.
The **?** at the top explains each feature and when it will show up for your words.
Every full card is also a ball in your jar, and can be shared as a picture.

Plain HTML, CSS and JavaScript. No account, no server, no build step, no paid service.

## Try it

Use it online: https://sai-snehith2002.github.io/word-jar/

Or open `index.html` in a browser. Everything works except installing it, offline
mode and sharing to it from other apps, which need the app to be on a web address.

## Hosting

The site is this repository, served free by GitHub Pages from the `main` branch,
`/ (root)` folder. Every push to `main` updates it. When a file changes, raise the number
in `CACHE` in `sw.js` too, so browsers that saved an older copy fetch the new one.

Your words are never uploaded. They stay in the browser you typed them in, so
the laptop and the phone each have their own copy. To move them, use
Download backup and Restore backup in Settings (the icon at the top right).

## Install it on your phone

Open the address in Chrome on Android, then menu, "Add to Home screen", Install.
After that, select a word in Chrome, tap Share and choose Word Jar. The word is caught straight away.

## Files

| File | What it does |
|---|---|
| `core.js` | The rules: counting uses, fading, what Today shows, choosing meanings, backup |
| `core.test.js` | Tests for the rules. Run `node --test` |
| `app.js` | The screens |
| `jar.js` | The jar and how the balls move |
| `picture.js` | Turns a full card into a picture to share |
| `phone.js` | What only the Android app can do: notifications, sharing |
| `mobile/` | The Android app |
| `styles.css` | The look |
| `sw.js` | Offline support |
| `manifest.webmanifest` | Name, icon and "share to Word Jar" |

## Android app

The `mobile` folder wraps this same code as an Android app, using
[Capacitor](https://capacitorjs.com). It adds daily notifications that name one of your
words, and "Add to Word Jar" when you select text in other apps.
It runs on Android 9 and above.

To build it you need Node.js and Android Studio. In the `mobile` folder:

    npm install
    npm run apk

The app is then at `mobile/android/app/build/outputs/apk/release/app-release.apk`. To open the
project in Android Studio, choose the `mobile/android` folder.

The app keeps its own words. To bring them over from the browser, use Download backup
there, send the file to your phone, then use Restore backup in the app.

## Credits

Meanings: Wiktionary and Wikipedia, CC BY-SA. Pronunciation: Wiktionary, via dictionaryapi.dev.
Fonts: Andika and Kalam, SIL Open Font License.
