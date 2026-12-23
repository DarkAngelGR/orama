import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import * as icons from '../ui/icons.js';
import { offsetLabel } from './subprefs.js';
import { openSubtitleSearch, cancelSubtitleSearch } from '../ui/subsearch.js';

const SUB_OFFSET_STEP = 250;
const SUB_OFFSET_MAX = 10000;
const OPTION_ROW_H = 58;
const OPTION_DETAIL_ROW_H = 74;
const OPTION_ROW_GAP = 4;
const OPTION_LIST_MAX_H = 6 * (OPTION_ROW_H + OPTION_ROW_GAP) - OPTION_ROW_GAP;

const CATEGORY_ICON = {
  audio: icons.audio, subtitles: icons.subtitles, quality: icons.quality,
  chapters: icons.bookmark, episodes: icons.film, sleep: icons.sleep,
};

export function createOptionsPanel(el, { onOpen, onClose, onChoose, onStop, subtitleSearch, setTiming }) {
  const panel = h('div', 'options-menu', el);
  panel.setAttribute('aria-hidden', 'true');
  const panelHeader = h('div', 'opts-header', panel);
  const panelIcon = h('span', 'opts-icon', panelHeader);
  panelIcon.setAttribute('aria-hidden', 'true');
  const panelHead = h('h2', 'opts-heading', panelHeader);
  const panelCount = h('span', 'opts-count', panelHeader);
  const panelClip = h('div', 'opts-list', panel);
  const panelRows = [];
  for (let i = 0; i < 7; i++) { // six rows plus a partially visible row
    const row = h('div', 'opts-row hidden', panelClip);
    const content = h('div', 'opts-content', row);
    const mark = h('div', 'opts-mark', row);
    mark.setAttribute('aria-hidden', 'true');
    h('span', 'opts-check', mark).innerHTML = icons.check;
    panelRows.push({ el: row, label: h('div', 'opts-label', content), detail: h('div', 'opts-detail', content) });
  }

  let panelPage = null; // 'categories', 'direct' from a pill, or 'choices' from the category list
  let panelOpener = -1;
  let categoryIndex = 0;
  let panelCats = [];
  let visibleList = null;
  let rowOffsets = [];
  let listHeight = 0;
  let listShift = 0;
  let headingIcon = '';
  let adjusting = false;
  let subSearch = null;

  // Present the subtitle search steps in the same list as playback choices.
  const subPicker = {
    get isOpen() { return !!subSearch; },
    onClose: null,
    open(title, rows, onPick, onClose) {
      subSearch = { title, rows, onPick, index: Math.max(0, rows.findIndex(r => r.focus || r.on)) };
      this.onClose = onClose;
      renderPanel();
    },
    close() { subSearch = null; renderPanel(); },
  };

  function open(categories, category, opener) {
    panelCats = categories.filter(entry => entry.rows.length).map(({ id, label, rows, detail }) => {
      const onAt = rows.findIndex(row => row.on);
      const focusAt = rows.findIndex(row => row.focus);
      const searchAt = rows.findIndex(row => row.search);
      // Focus Search even when the playing track sits deep in the list.
      const index = focusAt >= 0 ? focusAt : searchAt >= 0 ? searchAt : Math.max(0, onAt);
      return { id, label, rows, index, detail: detail == null && onAt >= 0 ? rows[onAt].label : detail };
    });
    const direct = panelCats.findIndex(row => row.id === category);
    categoryIndex = Math.max(0, direct);
    // A refreshed track list stays at the same depth and keeps its opener.
    if (!panelPage) {
      panelOpener = opener;
      panelPage = direct >= 0 ? 'direct' : 'categories';
    }
    adjusting = false;
    toggleClass(el, 'options-open', true);
    panel.setAttribute('aria-hidden', 'false');
    onOpen();
    renderPanel();
  }

  function close(restore = true) {
    if (!panelPage) return;
    panelPage = null;
    visibleList = null;
    if (subPicker.isOpen) cancelSubtitleSearch('hide');
    adjusting = false;
    toggleClass(el, 'options-open', false);
    panel.setAttribute('aria-hidden', 'true');
    if (restore) onClose(panelOpener);
  }

  function renderPanel() {
    if (!panelPage) return;
    const categories = panelPage === 'categories';
    const category = panelCats[categoryIndex];
    const list = categories ? panelCats : subSearch ? subSearch.rows : category.rows;
    const index = categories ? categoryIndex : subSearch ? subSearch.index : category.index;
    const icon = categories ? icons.quality : CATEGORY_ICON[category.id];
    if (headingIcon !== icon) {
      panelIcon.innerHTML = icon;
      headingIcon = icon;
    }
    setText(panelHead, categories ? 'Options' : subSearch ? subSearch.title : category.label);
    toggleClass(panel, 'opts-categories', categories);

    // Measure the list once per view. Recycle the visible rows as focus moves.
    if (list !== visibleList) {
      visibleList = list;
      rowOffsets = [0];
      list.forEach(opt => {
        const height = !categories && opt.detail ? OPTION_DETAIL_ROW_H : OPTION_ROW_H;
        rowOffsets.push(rowOffsets[rowOffsets.length - 1] + height + OPTION_ROW_GAP);
      });
      // End on a row edge so no row is ever cut through.
      listHeight = rowOffsets.filter(o => o && o - OPTION_ROW_GAP <= OPTION_LIST_MAX_H).pop() - OPTION_ROW_GAP;
      panelClip.style.height = listHeight + 'px';
      listShift = 0;
    }
    const end = rowOffsets[index + 1] - OPTION_ROW_GAP;
    listShift = Math.min(rowOffsets[index], Math.max(listShift, end - listHeight));
    listShift = rowOffsets.find(o => o >= listShift);
    setText(panelCount, rowOffsets[list.length] - OPTION_ROW_GAP > listHeight ? (index + 1) + ' / ' + list.length : '');
    let first = index;
    while (first > 0 && rowOffsets[first] > listShift) first--;
    panelRows.forEach((row, i) => {
      const at = first + i;
      const opt = list[at];
      const visible = opt && rowOffsets[at] >= listShift &&
        rowOffsets[at + 1] - OPTION_ROW_GAP <= listShift + listHeight;
      toggleClass(row.el, 'hidden', !visible);
      toggleClass(row.el, 'focus', visible && at === index);
      if (!visible) return;
      setTransform(row.el, 'translateY(' + (rowOffsets[at] - listShift) + 'px)');
      setText(row.label, opt.offset != null ? 'Timing · ' + offsetLabel(opt.offset) : opt.label);
      setText(row.detail, opt.detail || '');
      toggleClass(row.el, 'two-line', !categories && !!opt.detail);
      toggleClass(row.el, 'on', !!opt.on);
      toggleClass(row.el, 'adjusting', adjusting && at === index);
    });
  }

  function panelKey(action) {
    if (action === 'stop') { onStop(); return true; }
    if (subSearch) {
      if (action === 'back' || action === 'left') {
        const cancel = subPicker.onClose;
        if (cancel) cancel();
      } else if (action === 'enter') {
        const opt = subSearch.rows[subSearch.index];
        if (opt) subSearch.onPick(opt.value);
      } else {
        const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
        subSearch.index = Math.max(0, Math.min(subSearch.rows.length - 1, subSearch.index + dir));
        renderPanel();
      }
      return true;
    }
    const category = panelCats[categoryIndex];
    if (adjusting) {
      if (action === 'back' || action === 'enter') adjusting = false;
      if (action === 'left' || action === 'right') {
        const step = action === 'right' ? SUB_OFFSET_STEP : -SUB_OFFSET_STEP;
        const opt = category.rows[category.index];
        opt.offset = Math.max(-SUB_OFFSET_MAX, Math.min(SUB_OFFSET_MAX, opt.offset + step));
        setTiming(opt.streamId, opt.offset);
      }
    } else if (panelPage === 'categories') {
      if (action === 'back') { close(); return true; }
      const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
      categoryIndex = Math.max(0, Math.min(panelCats.length - 1, categoryIndex + dir));
      if (action === 'right' || action === 'enter') panelPage = 'choices';
    } else if (action === 'back') {
      if (panelPage === 'direct') { close(); return true; }
      panelPage = 'categories';
    } else if (action === 'left') {
      panelPage = 'categories';
    } else if (action === 'enter') {
      const opt = category.rows[category.index];
      if (opt.offset != null) adjusting = true;
      else if (opt.search) {
        openSubtitleSearch({ ...subtitleSearch(), picker: subPicker, onCancel: renderPanel });
        return true;
      } else {
        onChoose(category.id, opt);
        return true;
      }
    } else {
      const dir = action === 'down' ? 1 : action === 'up' ? -1 : 0;
      category.index = Math.max(0, Math.min(category.rows.length - 1, category.index + dir));
    }
    renderPanel();
    return true;
  }

  return { open, close, onKey: panelKey, get isOpen() { return !!panelPage; } };
}
