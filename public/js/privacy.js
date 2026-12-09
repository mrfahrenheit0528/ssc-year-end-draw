// The privacy page: static text, with the usual brand, snow, close button and music.
import { $, startSnow, icon, brand } from './ui.js';
import { startMusic } from './music.js';

startSnow();
$('#brand').replaceWith(brand());
$('#close').append(icon('close'));
startMusic(null, { mount: $('#tools') });
