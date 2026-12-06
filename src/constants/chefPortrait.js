// The chef's picture shown wherever the chef voice speaks (Cook Mode chef badge, plating coach).
// It is a likeness of a real person (chef David Burke): keep SHOW_CHEF_PORTRAIT false for public
// builds until he has agreed in writing. The picture only shows when the chef voice is used
// (English); in Spanish Fern reads the chef lines in her own voice.
import { chefVoiceFor } from '../services/cookChefService';

export const SHOW_CHEF_PORTRAIT = true;
export const CHEF_BUST = require('../../assets/chef/chef-bust.png');
export const CHEF_FULL = require('../../assets/chef/chef-full.png');
export const showChefFor = (locale) => SHOW_CHEF_PORTRAIT && !!chefVoiceFor(locale);
