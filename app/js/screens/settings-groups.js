// Which settings row belongs to which category. Pure data: the screen renders
// it, and the test imports it without a DOM. Empty categories are left out
// (kids mode only has Account). An unknown label stays on screen under Other.

const GROUPS = [
  ['account', 'Account', ['Kids mode', 'Media server', 'Profile', 'User', "Who's watching at start", 'Sign out']],
  ['playback', 'Playback', ['Default quality', 'Audio formats', 'Force direct play', 'Audio language', 'OK on Continue Watching']],
  ['subtitles', 'Subtitles', ['Subtitle language', 'Subtitle size', 'Subtitle colour', 'Subtitle background']],
  ['home', 'Home & recommendations', ['Discover rows on Home', 'Theme music', 'AI discovery', 'AI mood', 'AI quality report', 'AI profile ID', 'AI recommendations', 'Auto-fetch movies', 'Reset taste profile']],
  ['appearance', 'Appearance', ['Animations', 'Seasonal theme']],
  ['downloads', 'Downloads & updates', ['Updates', 'Download service', 'Server monitor']],
  ['advanced', 'Advanced', ['Performance overlay', 'About', 'Demo: original slow renderer']],
];

export function groupSettings(items) {
  const pools = new Map();
  for (const item of items) {
    const list = pools.get(item.label);
    if (list) list.push(item);
    else pools.set(item.label, [item]);
  }
  const groups = [];
  for (const [id, title, labels] of GROUPS) {
    const rows = [];
    for (const label of labels) {
      const found = pools.get(label);
      if (found && found.length) rows.push(found.shift());
    }
    if (rows.length) groups.push({ id, title, items: rows });
  }
  const rest = [];
  for (const list of pools.values()) for (const item of list) rest.push(item);
  if (rest.length) groups.push({ id: 'other', title: 'Other', items: rest });
  return groups;
}
