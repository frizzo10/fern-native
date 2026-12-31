// Opens a YouTube search in a sheet over Fern (Done comes straight back). Falls back to the phone's browser.
// The module is loaded here, once, so a build without it cannot raise an error later.
import { AppState, Linking, Platform } from 'react-native';

let WebBrowser = null;
try { WebBrowser = require('expo-web-browser'); } catch (e) { WebBrowser = null; }

const urlFor = (query) => `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

// Android reports "opened" at once, so wait there until Fern is in front again.
const backInFern = () => new Promise((resolve) => {
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { sub.remove(); resolve(); } });
});

export async function openVideo(query) {
  const url = urlFor(query);
  try {
    if (!WebBrowser) throw new Error('no in-app browser');
    await WebBrowser.openBrowserAsync(url);
    if (Platform.OS === 'android') await backInFern();
  } catch (e) {
    try {
      const back = backInFern();
      await Linking.openURL(url);
      await back;
    } catch (err) { /* nothing to open it with */ }
  }
}
