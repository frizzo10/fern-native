// The chef's clean one-liners (keys chef_joke_1..N in translations). Told now and then to keep cooking light.
// The same joke is not told again until most of the others have been used (kept for this app run only).
export const CHEF_JOKE_COUNT = 12;
const recent = [];

export function chefJoke(t) {
  const pool = [];
  for (let i = 1; i <= CHEF_JOKE_COUNT; i += 1) if (!recent.includes(i)) pool.push(i);
  const n = pool[Math.floor(Math.random() * pool.length)] || 1;
  recent.push(n);
  while (recent.length > CHEF_JOKE_COUNT - 3) recent.shift();
  return t(`chef_joke_${n}`);
}

// "Every once in a while": true about `chance` of the time.
export function jokeTime(chance) {
  return Math.random() < chance;
}

// The puppet's own goofy holler before every joke (original, not any cartoon character's yell).
const HOLLERS = 5;
export function puppetHoller(t) {
  return t(`puppet_holler_${1 + Math.floor(Math.random() * HOLLERS)}`);
}
