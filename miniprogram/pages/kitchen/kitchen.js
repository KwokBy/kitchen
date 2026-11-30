const { followLive } = require('../../services/live');
const SEGMENT_KEY = 'kitchen-segment';
const SEGMENTS = ['today', 'menu', 'fridge'];

Page({
  onHide() { if (this.unfollowLive) this.unfollowLive(); },
  onUnload() { if (this.unfollowLive) this.unfollowLive(); },
  data: { segment: 'today' },
  onLoad() {
    const saved = wx.getStorageSync(SEGMENT_KEY);
    this.setData({ segment: SEGMENTS.includes(saved) ? saved : 'today' });
  },
  onShow() {
    followLive(this, () => this.refreshSharedData());
    if (this.getTabBar && this.getTabBar()) this.getTabBar().setData({ selected: 1, hidden: false });
  },
  refreshSharedData() {
    ['today-panel', 'menu-panel', 'fridge-panel'].forEach(id => {
      const panel = this.selectComponent(`#${id}`);
      if (panel && panel.refreshOnActive) panel.refreshOnActive();
    });
  },
  selectSegment(event) {
    this.setSegment(event.currentTarget.dataset.segment);
  },
  setSegment(segment, callback) {
    if (!SEGMENTS.includes(segment) || segment === this.data.segment) {
      if (typeof callback === 'function') callback();
      return;
    }
    wx.setStorageSync(SEGMENT_KEY, segment);
    this.setData({ segment }, callback);
  },
  onSegment(event) {
    const detail = event.detail || {};
    if (detail.wishPicker) getApp().globalData.openWishPicker = true;
    if (detail.addChoiceDate) getApp().globalData.openAddChoiceDate = detail.addChoiceDate;
    this.setSegment(detail.segment || 'menu', () => {
      if (detail.wishPicker || detail.addChoiceDate) {
        const panel = this.selectComponent('#menu-panel');
        if (panel) panel.refreshOnShow();
      }
    });
  }
});
