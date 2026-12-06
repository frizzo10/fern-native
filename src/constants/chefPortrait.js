// The chef's picture shown wherever the chef voice speaks (Cook Mode chef badge, plating coach).
// Made from a clay-figure picture modelled on chef David Burke, with the name removed from the apron
// (2026-12-06, Frank's call). The face is still his likeness. The picture only shows when the chef voice is used
// (English); in Spanish Fern reads the chef lines in her own voice.
import { chefVoiceFor } from '../services/cookChefService';

export const SHOW_CHEF_PORTRAIT = true;
export const CHEF_BUST = require('../../assets/chef/chef-bust.png');
// Mouth shapes used by ChefFace while he talks (2026-12-06; waist-up picture holding a whisk and a plate since 12-06 i).
export const CHEF_BUST_FRAMES = [
  CHEF_BUST,
  require('../../assets/chef/chef-bust-mid.png'),
  require('../../assets/chef/chef-bust-open.png'),
  require('../../assets/chef/chef-bust-oo.png'),
];
// Waving pictures (same pose with one hand raised, 2026-12-06): the hand leaning left, upright, leaning right.
// He waves with these when he first pops up, then switches to the talking pictures above (same framing).
export const CHEF_WAVE_FRAMES = [
  require('../../assets/chef/chef-wave-l.png'),
  require('../../assets/chef/chef-wave.png'),
  require('../../assets/chef/chef-wave-r.png'),
];
export const CHEF_FULL = require('../../assets/chef/chef-full.png');
export const showChefFor = (locale) => SHOW_CHEF_PORTRAIT && !!chefVoiceFor(locale);
