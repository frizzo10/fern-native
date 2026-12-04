// Background-music stations for Cook Mode and Shop with Fern.
// Each id is a 64 s original loop at https://app.clickpickandcook.com/assets/music/<id>.mp3
// (web repo assets/music, made by scripts/make-music.py). Labels: translation key `cook_music_<id>`.
export const MUSIC_BASE = 'https://app.clickpickandcook.com/assets/music/';

export const MUSIC_STATIONS = [
  { id: 'jazz', emoji: '🎷' },
  { id: 'bossa', emoji: '🌴' },
  { id: 'acoustic', emoji: '🎸' },
  { id: 'piano', emoji: '🎹' },
  { id: 'lofi', emoji: '🎧' },
  { id: 'island', emoji: '🥁' },
  { id: 'country', emoji: '🤠' },
  { id: 'spa', emoji: '🌿' },
];

export const MUSIC_IDS = [...MUSIC_STATIONS.map((s) => s.id), 'off'];

export const stationEmoji = (id) => (MUSIC_STATIONS.find((s) => s.id === id) || {}).emoji || '🎵';
