// app.json holds the real settings. This file only adds the Meta glasses module for the special test build
// (eas.json profile "glasses", which sets FERN_GLASSES=1). Normal builds and OTA updates are unchanged.
// The glasses package is installed on the build server only (scripts/eas-pre-install.js), so on any other machine
// it cannot be found and is simply left out.
module.exports = ({ config }) => {
  if (process.env.FERN_GLASSES !== '1') return config;
  let found = false;
  try { require.resolve('@chrisgocode/expo-meta-wearables-dat/app.plugin.js'); found = true; } catch (e) { found = false; }
  if (!found) return config;
  return {
    ...config,
    plugins: [
      ...(config.plugins || []),
      ['@chrisgocode/expo-meta-wearables-dat', {
        urlScheme: 'fern',
        bluetoothUsageDescription: 'Fern connects to your Meta glasses over Bluetooth so it can see what you are holding while you shop.',
        crashReportingOptOut: true,
      }],
    ],
  };
};
